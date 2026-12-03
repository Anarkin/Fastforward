import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import type { ToHost, ToWebviewOf } from '../../../../shell/shared/protocol';
import type { PathFacts } from '../../../../lib/shared/pathFacts';
import { OpenWithPopup } from '../../../../shell/page/openWithPopup';
import { pathMenuItems } from '../../../../shell/page/pathMenu';
import { strings } from '../../../../lib/shared/strings';
import { createShellStore, ShellStore } from '../../../../shell/page/store';
import { renderIn } from '../../../helpers/componentFixtures';
import { withStillMediaQueries } from '../../../helpers/mediaQueries';

const noop = () => undefined;

const shown = (
  path: string,
  kind: PathFacts['kind'],
  inRepository = false,
): ToWebviewOf<'openWith'> => ({
  type: 'openWith',
  path,
  facts: { kind, inRepository, gitMissing: false },
});

async function popupFor(
  first: ToWebviewOf<'openWith'>,
  check: (
    main: HTMLElement,
    window: JSDOM['window'],
    store: ReturnType<typeof createShellStore>,
    posted: readonly ToHost[],
  ) => Promise<void>,
) {
  const dom = new JSDOM('<!doctype html><main></main>');
  withStillMediaQueries(dom.window);
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    Element: dom.window.Element,
    Node: dom.window.Node,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    MutationObserver: dom.window.MutationObserver,
    ResizeObserver: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const posted: ToHost[] = [];
    const store = createShellStore((message) => posted.push(message), {
      choosing: first,
      popups: ['openWith'],
    });
    await act(async () => {
      renderIn(
        root,
        <ShellStore value={store}>
          <OpenWithPopup />
        </ShellStore>,
      );
    });
    await check(main, dom.window, store, posted);
    await act(async () => root.unmount());
  } finally {
    Object.assign(globalThis, saved);
  }
}

const itemsIn = (main: HTMLElement) =>
  [
    ...main.querySelectorAll<HTMLButtonElement>('.open-with-menu .menu-item'),
  ].map((item) => [item.textContent, item.disabled]);

suite('Open With popup', () => {
  test('names the path it asks about and lists what the menu of that path lists, in its order and enabled alike, so the two never tell apart what a path opens with', async () => {
    const folder = shown('C:\\Code\\work', 'folder', true);
    await popupFor(folder, async (main) => {
      assert.match(
        main.querySelector('.open-with-path')?.textContent ?? '',
        /C:\\Code\\work/,
      );
      const menu = pathMenuItems(
        { path: folder.path, file: false, at: { x: 0, y: 0 }, extended: false },
        folder.facts,
        undefined,
        { command: noop, copy: noop },
      ).flatMap((item) =>
        'separator' in item ? [] : [[item.label, item.disabled === true]],
      );
      assert.deepStrictEqual(itemsIn(main), menu);
    });
  });

  test('divides the path from what it opens with by the divider of a menu, as the menu divides its groups, so the window reads as one menu', async () => {
    await popupFor(shown('C:\\Code\\work', 'folder', true), async (main) => {
      const [first, second] =
        main.querySelector('.open-with-menu')?.children ?? [];
      assert.deepStrictEqual(
        [first?.className, second?.className],
        ['menu-separator', 'menu-entry'],
      );
    });
  });

  test('focuses what the path most likely opens with, so Enter does it, and again once the next path is asked about while it is open', async () => {
    await popupFor(
      shown('C:\\Code\\work', 'folder', true),
      async (main, window, store) => {
        assert.strictEqual(
          main.ownerDocument.activeElement?.textContent,
          strings.commander.openWithGit,
        );
        await act(async () => {
          store.setState({ choosing: shown('C:\\Code\\notes.txt', 'file') });
        });
        assert.strictEqual(
          main.ownerDocument.activeElement?.textContent,
          strings.commander.openWithViewer,
        );
        assert.ok(window);
      },
    );
  });

  test('moves between what can be picked by the arrows, as a menu does, passing what cannot', async () => {
    await popupFor(shown('C:\\Code\\work', 'folder'), async (main, window) => {
      const before = main.ownerDocument.activeElement;
      assert.strictEqual(
        before?.textContent,
        strings.commander.openWithCommander,
      );
      await act(async () => {
        before?.dispatchEvent(
          new window.KeyboardEvent('keydown', {
            key: 'ArrowDown',
            bubbles: true,
          }),
        );
      });
      const after = main.ownerDocument.activeElement;
      assert.notStrictEqual(after, before);
      assert.ok(after instanceof window.HTMLButtonElement && !after.disabled);
    });
  });

  test('closes as a menu does on a pick, asking for the next path as Escape does, and runs what is picked as the menu of the path runs it', async () => {
    await popupFor(
      shown('C:\\Code\\work', 'folder'),
      async (main, window, store, posted) => {
        const copy = [
          ...main.querySelectorAll<HTMLButtonElement>(
            '.open-with-menu .menu-item',
          ),
        ].find((item) => item.textContent === strings.commander.copyPath);
        assert.ok(copy);
        await act(async () => copy.click());
        assert.deepStrictEqual(posted, [
          { type: 'openWith' },
          { type: 'copyText', text: 'C:\\Code\\work' },
        ]);
        assert.strictEqual(store.getState().choosing, undefined);
        assert.ok(window);
      },
    );
  });
});
