import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { TabOpener } from '../../../../../lib/main/tabOpener';
import {
  unattachedShell,
  type Page,
  type Tab,
} from '../../../../../shell/main/toolContract';
import { formatPrettyBytes } from '../../../../../tools/http/main/formatting';
import {
  draftExceedsBudget,
  encodingFromContentType,
} from '../../../../../tools/http/main/sessionDrafts';
import { HttpTool } from '../../../../../tools/http/main/tool';
import { createHttpStore } from '../../../../../tools/http/page/store';
import { defaultUiView } from '../../../../../tools/http/page/tabView';
import { emptyRequestDraft } from '../../../../../tools/http/shared/model';
import type { HttpToWebview } from '../../../../../tools/http/shared/protocol';

suite('HTTP hardening regressions', () => {
  test('binds openFromEditor strictly to the newly created tab on the requesting page', async () => {
    const pageA: Page = { disposed: false, post: () => undefined };
    const pageB: Page = { disposed: false, post: () => undefined };
    const postedA: HttpToWebview[] = [];
    const postedB: HttpToWebview[] = [];
    const existingTab: Tab = { id: 'existing', tool: 'http' };
    const tabsByPage = new Map<Page, Tab[]>([
      [pageA, [existingTab]],
      [pageB, []],
    ]);
    let nextId = 1;
    let releaseOpenA: (() => void) | undefined;
    const openStarted = Promise.withResolvers<void>();

    const tool = new HttpTool({
      send: () => Promise.reject(new Error('not used')),
      copy: () => undefined,
      post: (page, message) => {
        (page === pageA ? postedA : postedB).push(message);
      },
    });
    tool.attach({
      ...unattachedShell,
      page: () => pageA,
      pages: () => [pageA, pageB],
      tabs: () => [
        ...(tabsByPage.get(pageA) ?? []),
        ...(tabsByPage.get(pageB) ?? []),
      ],
      tabsOf: (page) => tabsByPage.get(page) ?? [],
      holds: (page, tabId) =>
        (tabsByPage.get(page) ?? []).some((each) => each.id === tabId),
      open: async (on, openedTool, roots) => {
        for (const root of roots) {
          if (on === pageA) {
            openStarted.resolve();
            await new Promise<void>((resolve) => {
              releaseOpenA = resolve;
            });
          }
          const created: Tab = {
            id: `h${nextId++}`,
            tool: openedTool,
            ...(root !== undefined && { root }),
          };
          tabsByPage.set(on, [...(tabsByPage.get(on) ?? []), created]);
          await tool.show(on, created);
        }
      },
    });

    const opening = tool.openFromEditor(
      pageA,
      '/work/api.http',
      'GET https://example.com/seeded\n',
      0,
    );
    await openStarted.promise;

    await tool.preload(pageA, existingTab);
    const otherTab: Tab = { id: 'other-b', tool: 'http' };
    tabsByPage.set(pageB, [otherTab]);
    await tool.show(pageB, otherTab);

    releaseOpenA?.();
    await opening;

    const shownOnB = postedB.find((each) => each.type === 'show');
    assert.ok(shownOnB !== undefined && shownOnB.type === 'show');
    assert.strictEqual(shownOnB.session.draft.url, '');

    const createdOnA = (tabsByPage.get(pageA) ?? []).find(
      (each) => each.id !== 'existing',
    );
    assert.strictEqual(createdOnA?.root, '/work/api.http');

    const shownOnA = postedA.find(
      (each) => each.type === 'show' && each.tab !== 'existing',
    );
    assert.ok(shownOnA !== undefined && shownOnA.type === 'show');
    assert.strictEqual(
      shownOnA.session.draft.url,
      'https://example.com/seeded',
    );
  });

  test('cancels queued TabOpener opens and suppresses after callbacks when clear() is called', async () => {
    const page: Page = { disposed: false, post: () => undefined };
    const openedRoots: (string | undefined)[] = [];
    const bound: string[] = [];
    let afterCalls = 0;
    let releaseFirst: (() => void) | undefined;
    const firstStarted = Promise.withResolvers<void>();
    const opener = new TabOpener<Page, 'http', string>(
      'http',
      () => ({
        tabs: () => [],
        current: () => page,
        holds: () => true,
        open: async (_on, _tool, roots) => {
          openedRoots.push(roots[0]);
          if (openedRoots.length === 1) {
            firstStarted.resolve();
            await new Promise<void>((resolve) => {
              releaseFirst = resolve;
            });
          }
        },
      }),
      () => false,
      (tabId) => bound.push(tabId),
    );

    const first = opener.open(page, '/first.http', 'one', () => {
      afterCalls += 1;
    });
    const second = opener.open(page, '/second.http', 'two', () => {
      afterCalls += 1;
    });
    await firstStarted.promise;
    opener.clear();
    releaseFirst?.();
    await Promise.all([first, second]);

    assert.deepStrictEqual(openedRoots, ['/first.http']);
    assert.deepStrictEqual(bound, []);
    assert.strictEqual(afterCalls, 0);
  });

  test('broadcasts closeBrackets setting on ready and reloadSettings and applies it in HTTP store', () => {
    const page: Page = { disposed: false, post: () => undefined };
    const posted: HttpToWebview[] = [];
    let closeBrackets = false;
    const tool = new HttpTool({
      send: () => Promise.reject(new Error('not used')),
      copy: () => undefined,
      closeBrackets: () => closeBrackets,
      post: (_page, message) => posted.push(message),
    });
    tool.attach({
      ...unattachedShell,
      page: () => page,
      pages: () => [page],
    });

    tool.ready(page);
    assert.deepStrictEqual(posted.at(-1), {
      type: 'settings',
      closeBrackets: false,
    });

    closeBrackets = true;
    tool.reloadSettings();
    assert.deepStrictEqual(posted.at(-1), {
      type: 'settings',
      closeBrackets: true,
    });

    const store = createHttpStore(() => undefined);
    assert.strictEqual(store.getState().closeBrackets, true);
    store.getState().receive({ type: 'settings', closeBrackets: false });
    assert.strictEqual(store.getState().closeBrackets, false);
  });

  test('pretty-formats XML tags whose quoted attributes contain > and defaults leftShare to 0.5', () => {
    const formatted = formatPrettyBytes(
      Buffer.from(
        '<root><item expr="a > b" note=\'c > d\'>ok</item></root>',
        'utf8',
      ),
      'application/xml',
    );
    assert.strictEqual(
      formatted?.toString('utf8'),
      '<root>\n  <item expr="a > b" note=\'c > d\'>ok</item>\n</root>',
    );
    assert.strictEqual(defaultUiView.leftShare, 0.5);
  });

  test('ignores Object.prototype keys in encodingFromContentType and aligns draftExceedsBudget with decodeRequestDraft', () => {
    assert.strictEqual(
      encodingFromContentType('text/plain; charset=constructor'),
      undefined,
    );
    assert.strictEqual(
      encodingFromContentType('text/plain; charset=__proto__'),
      undefined,
    );
    assert.strictEqual(
      encodingFromContentType('text/plain; charset=latin1'),
      'windows-1252',
    );

    const tooManyRows = {
      ...emptyRequestDraft(),
      params: Array.from({ length: 1001 }, (_, i) => ({
        id: String(i),
        enabled: true,
        name: `k${i}`,
        value: 'v',
      })),
    };
    assert.strictEqual(draftExceedsBudget(tooManyRows), true);

    const tooLongTitle = {
      ...emptyRequestDraft(),
      title: 't'.repeat(2049),
    };
    assert.strictEqual(draftExceedsBudget(tooLongTitle), true);
    assert.strictEqual(draftExceedsBudget(emptyRequestDraft()), false);
  });
});
