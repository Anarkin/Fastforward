import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { ContextMenu } from '../../../../shell/page/contextMenu';
import type {
  ContextMenuItem,
  OpenMenu,
} from '../../../../lib/page/contextMenuItem';
import { withStores } from '../../../helpers/componentFixtures';
import { noop } from '../../../helpers/fixtures';
import { strings } from '../../../../lib/shared/strings';

async function opened(
  menu: OpenMenu,
  check: (main: HTMLElement, window: JSDOM['window']) => Promise<void>,
  height = 0,
) {
  const dom = new JSDOM('<!doctype html><main></main>');
  Object.defineProperty(dom.window, 'innerHeight', { value: 600 });
  Object.defineProperty(dom.window, 'innerWidth', { value: 1000 });
  dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
    return dom.window.DOMRect.fromRect({
      width: this.classList.contains('menu') ? 200 : 0,
      height: this.classList.contains('menu') ? height : 0,
    });
  };
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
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
    await act(async () => {
      root.render(withStores(<ContextMenu menu={menu} onClose={noop} />));
    });
    await check(main, dom.window);
    await act(async () => root.unmount());
  } finally {
    Object.assign(globalThis, saved);
  }
}

const leaf = (label: string, keywords = label): ContextMenuItem => ({
  label,
  keywords,
  onClick: noop,
});

const places: readonly ContextMenuItem[] = [
  leaf('main'),
  { separator: true },
  {
    label: 'Local branches',
    filtered: true,
    submenu: [
      leaf('release'),
      { label: 'feature', submenu: [leaf('menus', 'feature/menus')] },
    ],
  },
  {
    label: 'Remote branches',
    filtered: true,
    submenu: [
      { label: 'origin', submenu: [leaf('release', 'origin/release')] },
    ],
  },
];

const labelsIn = (main: HTMLElement) =>
  [...main.querySelectorAll('.context-menu > .menu-entry > .menu-item')].map(
    (item) => item.textContent,
  );

suite('Context menu', () => {
  test('opens a menu searched as a whole with the focus in its search, so its key opens it and what is typed next searches it at once, every item of every submenu listed by its full name as it is typed', async () => {
    await opened(
      { x: 0, y: 0, items: places, filtered: true },
      async (main, window) => {
        const input = main.querySelector('input');
        assert.ok(input);
        assert.strictEqual(main.ownerDocument.activeElement, input);
        await act(async () => {
          Reflect.set(window.HTMLInputElement.prototype, 'value', 'rel', input);
          input.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        assert.deepStrictEqual(labelsIn(main), ['release', 'origin/release']);
      },
    );
  });

  test('lists no more than the first 100 matches of a search and then how many more match, unchosen, counting them all in its search, as a letter matching 5,000 branches took a second and a half to list them', async () => {
    const many: readonly ContextMenuItem[] = [
      {
        label: 'Remote branches',
        filtered: true,
        submenu: Array.from({ length: 150 }, (_, at) =>
          leaf(`release-${String(at)}`),
        ),
      },
    ];
    await opened(
      { x: 0, y: 0, items: many, filtered: true },
      async (main, window) => {
        const input = main.querySelector('input');
        assert.ok(input);
        await act(async () => {
          Reflect.set(window.HTMLInputElement.prototype, 'value', 'rel', input);
          input.dispatchEvent(new window.Event('input', { bubbles: true }));
        });
        const labels = labelsIn(main);
        assert.strictEqual(labels.length, 101);
        assert.deepStrictEqual(labels.slice(0, 2), ['release-0', 'release-1']);
        assert.strictEqual(labels.at(-1), strings.search.moreMatches(50));
        assert.ok(
          main.querySelector<HTMLButtonElement>(
            '.context-menu > .menu-entry:last-child > .menu-item',
          )?.disabled,
        );
        assert.match(
          main.querySelector('.search-count')?.textContent ?? '',
          /150/,
        );
      },
    );
  });

  test('takes a letter typed in a menu searched as a whole into its search, as a submenu searched does', async () => {
    await opened(
      { x: 0, y: 0, items: places, filtered: true },
      async (main, window) => {
        const first = main.querySelector<HTMLButtonElement>('.menu-item');
        const input = main.querySelector('input');
        assert.ok(first && input);
        await act(async () => first.focus());
        await act(async () => {
          first.dispatchEvent(
            new window.KeyboardEvent('keydown', { key: 'm', bubbles: true }),
          );
        });
        assert.strictEqual(main.ownerDocument.activeElement, input);
      },
    );
  });

  test('opens a menu with no search as it was, its items alone', async () => {
    await opened({ x: 0, y: 0, items: places }, async (main) => {
      assert.strictEqual(main.querySelector('input'), null);
      assert.deepStrictEqual(labelsIn(main), [
        'main',
        'Local branches',
        'Remote branches',
      ]);
    });
  });

  test('holds a menu that opens upward by its bottom edge at the point it opened from, so it stays at its button as its search narrows it, its top let go so the top every menu has below its button does not drop it out of the window', async () => {
    await opened(
      { x: 0, y: 500, items: places, filtered: true },
      async (main) => {
        const menu = main.querySelector<HTMLElement>('.context-menu');
        assert.deepStrictEqual(
          { top: menu?.style.top, bottom: menu?.style.bottom },
          { top: 'auto', bottom: '100px' },
        );
      },
      300,
    );
  });

  test('enables whole-row scrolling on context menus with submenus, adding scrolls only when not filtered so filtered-menu keeps its own max-height', async () => {
    await opened({ x: 0, y: 0, items: places }, async (main) => {
      const menu = main.querySelector<HTMLElement>('.context-menu');
      assert.ok(menu?.classList.contains('scrolls'));
      assert.ok(!menu?.classList.contains('filtered-menu'));
    });
    await opened(
      { x: 0, y: 0, items: places, filtered: true },
      async (main) => {
        const menu = main.querySelector<HTMLElement>('.context-menu');
        assert.ok(menu?.classList.contains('filtered-menu'));
        assert.ok(!menu?.classList.contains('scrolls'));
      },
    );
  });
});
