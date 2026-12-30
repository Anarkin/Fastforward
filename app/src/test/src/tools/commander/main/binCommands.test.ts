import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Notice, Tab } from '../../../../../shell/main/toolContract';
import type { BinSummary } from '../../../../../tools/commander/shared/bin';
import type {
  BinAccess,
  BinEmptyResult,
} from '../../../../../tools/commander/main/binAccess';
import { BinCommands } from '../../../../../tools/commander/main/binCommands';
import { Sides } from '../../../../../tools/commander/main/sides';
import { commander, tab } from './commanderFixtures';
import { root } from './entryFixtures';
import { CommanderPage } from './fakePage';
import { fakeShell } from './fakeShell';

function setup({
  platform = 'win32',
  bin,
}: {
  readonly platform?: NodeJS.Platform;
  readonly bin?: BinAccess;
}) {
  const sides = new Sides();
  const page = new CommanderPage();
  const { shell, notices } = fakeShell(page);
  sides.shown.set(page, { tab: 'c1', watching: new Map() });
  let freeSpaceRefreshes = 0;
  const commands = new BinCommands({ bin, platform }, sides, {
    shell: () => shell,
    refreshFreeSpace: () => {
      freeSpaceRefreshes += 1;
    },
  });
  return {
    sides,
    page,
    notices,
    commands,
    freeSpaceRefreshes: () => freeSpaceRefreshes,
  };
}

suite('Commander bin commands', () => {
  test('shows an info notice and opens no dialog when the bin is already empty', async () => {
    const { page, notices, commands } = setup({
      platform: 'win32',
      bin: {
        query: () => Promise.resolve({ items: 0, bytes: 0, volumes: [] }),
        empty: () =>
          Promise.resolve({ remaining: { items: 0, bytes: 0, volumes: [] } }),
      },
    });
    await commands.askEmpty(page, 'c1');
    assert.deepStrictEqual(page.of('askEmptyBin'), []);
    assert.deepStrictEqual(notices, [
      { level: 'info', message: 'The Recycle Bin is already empty.' },
    ] satisfies Notice[]);
  });

  test('asks for confirmation, empties on confirm, refreshes free space, and reports freed size', async () => {
    const summary: BinSummary = {
      items: 12,
      bytes: 2 * 1024 * 1024,
      volumes: [{ location: 'C:\\', items: 12, bytes: 2 * 1024 * 1024 }],
    };
    let emptied = 0;
    const { page, notices, commands, freeSpaceRefreshes } = setup({
      platform: 'win32',
      bin: {
        query: () => Promise.resolve(summary),
        empty: () => {
          emptied += 1;
          return Promise.resolve({
            remaining: { items: 0, bytes: 0, volumes: [] },
          });
        },
      },
    });
    await commands.askEmpty(page, 'c1');
    const asked = page.of('askEmptyBin');
    assert.deepStrictEqual(asked, [{ type: 'askEmptyBin', ask: 1, summary }]);

    await commands.answerEmpty(page, 1, true);
    assert.strictEqual(emptied, 1);
    assert.strictEqual(freeSpaceRefreshes(), 1);
    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: 'Emptied the Recycle Bin (12 items, 2.0 MB).',
      },
    ]);
  });

  test('does not empty when cancelled and ignores stale answers', async () => {
    const summary: BinSummary = {
      items: 2,
      bytes: 512,
      volumes: [{ location: '/', items: 2, bytes: 512 }],
    };
    let emptied = 0;
    const { page, notices, commands, freeSpaceRefreshes } = setup({
      platform: 'linux',
      bin: {
        query: () => Promise.resolve(summary),
        empty: () => {
          emptied += 1;
          return Promise.resolve({
            remaining: { items: 0, bytes: 0, volumes: [] },
          });
        },
      },
    });
    await commands.askEmpty(page, 'c1');
    await commands.answerEmpty(page, 999, true);
    await commands.answerEmpty(page, 1, false);
    await commands.answerEmpty(page, 1, true);
    assert.strictEqual(emptied, 0);
    assert.strictEqual(freeSpaceRefreshes(), 0);
    assert.deepStrictEqual(notices, []);
  });

  test('reports partial deletion, unknown-remaining failure, and thrown empty failures clearly', async () => {
    const summary: BinSummary = {
      items: 5,
      bytes: 5_000,
      volumes: [{ location: 'C:\\', items: 5, bytes: 5_000 }],
    };
    let outcome: BinEmptyResult | Error = {
      remaining: {
        items: 2,
        bytes: 2048,
        volumes: [{ location: 'C:\\', items: 2, bytes: 2048 }],
      },
      failedReason: 'In use',
    };
    const { page, notices, commands, freeSpaceRefreshes } = setup({
      platform: 'win32',
      bin: {
        query: () => Promise.resolve(summary),
        empty: () =>
          outcome instanceof Error
            ? Promise.reject(outcome)
            : Promise.resolve(outcome),
      },
    });
    await commands.askEmpty(page, 'c1');
    await commands.answerEmpty(page, 1, true);
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message:
          'Emptied the Recycle Bin, leaving 2 items (2.0 KB) that could not be deleted: In use',
      },
    ]);

    notices.length = 0;
    outcome = {
      remaining: undefined,
      failedReason: 'Access denied',
    };
    await commands.askEmpty(page, 'c1');
    await commands.answerEmpty(page, 2, true);
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: 'Could not empty the Recycle Bin: Access denied',
      },
    ]);

    notices.length = 0;
    const refreshesBefore = freeSpaceRefreshes();
    outcome = new Error('Worker crashed');
    await commands.askEmpty(page, 'c1');
    await commands.answerEmpty(page, 3, true);
    assert.strictEqual(freeSpaceRefreshes(), refreshesBefore + 1);
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: 'Could not empty the Recycle Bin: Worker crashed',
      },
    ]);
  });

  test('reports read errors instead of claiming the bin is empty', async () => {
    const { page, notices, commands } = setup({
      platform: 'darwin',
      bin: {
        query: () =>
          Promise.reject(
            new Error('Not authorized to send Apple events to Finder.'),
          ),
        empty: () =>
          Promise.resolve({ remaining: { items: 0, bytes: 0, volumes: [] } }),
      },
    });
    await commands.askEmpty(page, 'c1');
    assert.deepStrictEqual(page.of('askEmptyBin'), []);
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message:
          'Could not read the Trash: Not authorized to send Apple events to Finder.',
      },
    ]);
  });

  test('cancels in-flight queries and pending confirmations on page hide, tab close, or handoff to another window, and notifies if triggered while emptying', async () => {
    let resolveQuery: ((summary: BinSummary) => void) | undefined;
    let resolveEmpty: ((result: BinEmptyResult) => void) | undefined;
    const summary: BinSummary = {
      items: 1,
      bytes: 100,
      volumes: [{ location: '/', items: 1, bytes: 100 }],
    };
    const { sides, page, notices, commands } = setup({
      platform: 'linux',
      bin: {
        query: () =>
          new Promise<BinSummary>((resolve) => {
            resolveQuery = resolve;
          }),
        empty: () =>
          new Promise<BinEmptyResult>((resolve) => {
            resolveEmpty = resolve;
          }),
      },
    });

    const firstQuery = commands.askEmpty(page, 'c1');
    commands.cancelPage(page);
    resolveQuery?.(summary);
    await firstQuery;
    assert.deepStrictEqual(page.of('askEmptyBin'), []);

    const secondQuery = commands.askEmpty(page, 'c1');
    resolveQuery?.(summary);
    await secondQuery;
    assert.strictEqual(page.of('askEmptyBin').length, 1);

    const otherPage = new CommanderPage();
    sides.shown.set(otherPage, { tab: 'c2', watching: new Map() });
    const handoffQuery = commands.askEmpty(otherPage, 'c2');
    assert.deepStrictEqual(page.of('cancelEmptyBin'), [
      { type: 'cancelEmptyBin', ask: 2 },
    ]);
    resolveQuery?.(summary);
    await handoffQuery;
    assert.strictEqual(otherPage.of('askEmptyBin').length, 1);

    commands.cancelTab('c2');
    assert.deepStrictEqual(otherPage.of('cancelEmptyBin'), [
      { type: 'cancelEmptyBin', ask: 3 },
    ]);

    const thirdQuery = commands.askEmpty(page, 'c1');
    resolveQuery?.(summary);
    await thirdQuery;
    const emptying = commands.answerEmpty(page, 4, true);
    await commands.askEmpty(page, 'c1');
    assert.deepStrictEqual(notices, [
      { level: 'info', message: 'The Trash is already being emptied.' },
    ]);
    resolveEmpty?.({ remaining: { items: 0, bytes: 0, volumes: [] } });
    await emptying;
    assert.strictEqual(notices.length, 2);
    assert.strictEqual(
      notices[1]?.message,
      'Emptied the Trash (1 item, 100 B).',
    );
  });

  test('does not deadlock querying on Commander-to-Commander tab switch and cancels pending asks on tab switch and cross-window pull', async () => {
    const tabTwo: Tab = { id: '2', tool: 'commander' };
    const app = commander({ [root]: [] }, [], undefined, undefined, 'win32');
    const summary: BinSummary = {
      items: 4,
      bytes: 5_000,
      volumes: [{ location: 'C:\\', items: 4, bytes: 5_000 }],
    };
    let resolveQuery: ((value: BinSummary) => void) | undefined;
    let queryCalls = 0;
    app.binControl.access = {
      query: () => {
        queryCalls += 1;
        return new Promise<BinSummary>((resolve) => {
          resolveQuery = resolve;
        });
      },
      empty: () =>
        Promise.resolve({ remaining: { items: 0, bytes: 0, volumes: [] } }),
    };

    await app.tool.show(app.page, tab);
    const inFlight = app.send({ type: 'askEmptyBin', tab: tab.id });
    await app.tool.show(app.page, tabTwo);
    resolveQuery?.(summary);
    await inFlight;
    assert.strictEqual(app.page.of('askEmptyBin').length, 0);

    const onSecondTab = app.send({ type: 'askEmptyBin', tab: tabTwo.id });
    resolveQuery?.(summary);
    await onSecondTab;
    assert.strictEqual(queryCalls, 2);
    assert.strictEqual(app.page.of('askEmptyBin').length, 1);

    await app.tool.show(app.page, tab);
    assert.strictEqual(app.page.of('cancelEmptyBin').length, 1);

    const beforePull = app.send({ type: 'askEmptyBin', tab: tab.id });
    resolveQuery?.(summary);
    await beforePull;
    const secondPage = new CommanderPage();
    await app.tool.show(secondPage, tab);
    assert.strictEqual(app.page.of('cancelEmptyBin').length, 2);
  });

  test('refreshes freeSpace on shown Commander panes after emptying and cancels pending asks on hide', async () => {
    const app = commander({ [root]: [] }, [], undefined, undefined, 'win32');
    app.spaces.set(root, { free: 10_000, total: 100_000 });
    app.binControl.access = {
      query: () =>
        Promise.resolve({
          items: 4,
          bytes: 5_000,
          volumes: [{ location: 'C:\\', items: 4, bytes: 5_000 }],
        }),
      empty: () => {
        app.spaces.set(root, { free: 15_000, total: 100_000 });
        return Promise.resolve({
          remaining: { items: 0, bytes: 0, volumes: [] },
        });
      },
    };
    await app.tool.show(app.page, tab);
    const spaceBefore = app.page.of('freeSpace').length;

    await app.send({ type: 'askEmptyBin', tab: tab.id });
    const asked = app.page.of('askEmptyBin');
    assert.strictEqual(asked.length, 1);

    app.tool.hide(app.page);
    assert.strictEqual(app.page.of('cancelEmptyBin').length, 1);

    await app.tool.show(app.page, tab);
    const spaceAfterShow = app.page.of('freeSpace').length;
    await app.send({ type: 'askEmptyBin', tab: tab.id });
    const secondAsk = app.page.of('askEmptyBin').at(-1);
    assert.ok(secondAsk !== undefined);
    await app.send({ type: 'emptyBin', ask: secondAsk.ask, confirm: true });
    await new Promise((resolve) => setTimeout(resolve, 0));

    const latestSpaces = app.page.of('freeSpace').slice(spaceAfterShow);
    assert.ok(spaceAfterShow >= spaceBefore);
    assert.strictEqual(latestSpaces.length, 2);
    assert.ok(latestSpaces.every((message) => message.space?.free === 15_000));
  });
});
