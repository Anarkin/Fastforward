import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { Pane } from '../../../../../tools/commander/page/pane';
import { rowsOf } from '../../../../../tools/commander/page/listing';
import { emptyView } from '../../../../../tools/commander/page/view';
import type { PaneView } from '../../../../../tools/commander/page/paneView';
import {
  CommanderStore,
  createCommanderStore,
} from '../../../../../tools/commander/page/store';
import { renderIn } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';
import {
  tileColumns,
  tileWidthOf,
} from '../../../../../tools/commander/page/tiles';

const filled = vi.hoisted((): unknown[] => []);
const starts = vi.hoisted((): (number | false)[] => []);

vi.mock(
  '../../../../../tools/commander/page/thumbnailFills',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('../../../../../tools/commander/page/thumbnailFills')
    >()),
    useThumbnailFill: (
      items: unknown,
      start: number,
      _size: number,
      on: boolean,
    ) => {
      filled.push(items);
      starts.push(on && start);
    },
  }),
);

const sort = {
  column: 'name',
  descending: false,
  groupByColor: false,
} as const;

function imagesPane(
  names: readonly string[] = ['a.png', 'b.png', 'c.png'],
): PaneView {
  const entries = names.map((name) => ({
    name,
    folder: false,
    link: false,
    hidden: false,
    size: 10,
    modified: 0,
  }));
  return {
    folder: '/pictures',
    hidden: [],
    entries,
    parent: true,
    back: false,
    forward: false,
    elevated: false,
    sort,
    rows: rowsOf(entries, false, true, sort),
    selected: 'a.png',
    marked: new Set(),
    repositories: new Set(),
    counting: 0,
  };
}

suite('Commander thumbnails', () => {
  test('goes on filling the thumbnails of a side where it was as the cursor moves, rather than starting over at every row', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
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
      const store = createCommanderStore(noop, {
        view: {
          ...emptyView,
          tab: '1',
          active: 'left',
          layouts: { left: 'thumbnails', right: 'details' },
          panes: { left: imagesPane(), right: undefined },
        },
      });
      await act(async () => {
        renderIn(
          root,
          <CommanderStore value={store}>
            <Pane
              side="left"
              driveTrigger={null}
              bookmarkTrigger={null}
              resizer={null}
            />
          </CommanderStore>,
        );
      });
      const before = filled.length;
      const first = filled.at(-1);
      await act(async () => store.getState().select('left', 'b.png'));
      assert.ok(filled.length > before);
      assert.strictEqual(filled.at(-1), first);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('fills the thumbnails of each tab from where its tiles were scrolled to once it is shown again, rather than from where another tab was', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 2000,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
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
      const names = Array.from(
        { length: 300 },
        (_, index) => `${1000 + index}.png`,
      );
      const store = createCommanderStore(noop, {
        view: {
          ...emptyView,
          tab: '1',
          active: 'left',
          layouts: { left: 'thumbnails', right: 'details' },
          panes: { left: imagesPane(names), right: undefined },
        },
      });
      store.getState().keepScroll('1 left /pictures thumbnails', 1000);
      await act(async () => {
        renderIn(
          root,
          <CommanderStore value={store}>
            <Pane
              side="left"
              driveTrigger={null}
              bookmarkTrigger={null}
              resizer={null}
            />
          </CommanderStore>,
        );
      });
      assert.ok(
        !starts.includes(0),
        'no fill from the top of a tab scrolled down',
      );
      starts.length = 0;
      await act(async () => {
        store.getState().receive({ type: 'show', tab: '2' });
        store.getState().receive({
          type: 'listing',
          tab: '2',
          side: 'left',
          folder: '/pictures',
          hidden: [],
          entries: imagesPane(names).entries,
          parent: true,
          back: false,
          forward: false,
          elevated: false,
          selected: undefined,
        });
        store.getState().chooseLayout('left', 'thumbnails');
      });
      assert.strictEqual(
        starts.filter((start) => start !== false).at(-1),
        0,
        'the tab never scrolled filled from its top',
      );
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('fills the thumbnails of a tab scrolled down from the row of tiles it shows, as tall as a tile is laid out', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get: () => 2000,
    });
    dom.window.matchMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: noop,
        removeListener: noop,
      });
    const tileHeight = 250;
    dom.window.HTMLElement.prototype.getBoundingClientRect = function (
      this: HTMLElement,
    ) {
      return this.classList.contains('commander-ruler')
        ? new dom.window.DOMRect(0, 0, 200, tileHeight)
        : new dom.window.DOMRect(0, 0, 0, 0);
    };
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      Node: dom.window.Node,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
      matchMedia: dom.window.matchMedia,
      requestAnimationFrame: (step: (time: number) => void) =>
        setTimeout(() => step(performance.now()), 0),
      cancelAnimationFrame: (frame: ReturnType<typeof setTimeout>) =>
        clearTimeout(frame),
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
      const names = Array.from(
        { length: 300 },
        (_, index) => `${1000 + index}.png`,
      );
      const store = createCommanderStore(noop, {
        view: {
          ...emptyView,
          tab: '1',
          active: 'left',
          layouts: { left: 'thumbnails', right: 'details' },
          panes: { left: imagesPane(names), right: undefined },
        },
      });
      store.getState().keepScroll('1 left /pictures thumbnails', 1000);
      starts.length = 0;
      await act(async () => {
        renderIn(
          root,
          <CommanderStore value={store}>
            <Pane
              side="left"
              driveTrigger={null}
              bookmarkTrigger={null}
              resizer={null}
            />
          </CommanderStore>,
        );
      });
      const across = tileColumns(
        2000,
        tileWidthOf(store.getState().view.thumbnailSize),
      );
      assert.strictEqual(
        starts.filter((start) => start !== false).at(-1),
        Math.floor(1000 / tileHeight) * across,
      );
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('wires thumbnailSourceOf in Pane for online-only and archive images while keeping iconSourceOf undefined', async () => {
    const { iconSourceOf, thumbnailSourceOf } =
      await import('../../../../../tools/commander/page/paneItem');
    const onlineEntry = {
      name: 'cloud.png',
      folder: false,
      link: false,
      hidden: false,
      online: true as const,
      size: 100,
      modified: 0,
    };
    const onlineRow = {
      key: 'cloud.png',
      base: 'cloud',
      extension: 'png',
      repository: false,
      entry: onlineEntry,
    };
    const localLook = { tab: '1', folder: '/cloud', archive: undefined };
    assert.strictEqual(iconSourceOf('left', onlineRow, localLook), undefined);
    assert.deepStrictEqual(thumbnailSourceOf('left', onlineRow, localLook), {
      tab: '1',
      side: 'left',
      folder: '/cloud',
      name: 'cloud.png',
    });

    const archiveEntry = {
      name: 'pic.jpg',
      folder: false,
      link: false,
      hidden: false,
      size: 100,
      modified: 0,
    };
    const archiveRow = {
      key: 'pic.jpg',
      base: 'pic',
      extension: 'jpg',
      repository: false,
      entry: archiveEntry,
    };
    const archiveLook = {
      tab: '1',
      folder: '/a.zip',
      archive: '/a.zip',
    };
    assert.strictEqual(
      iconSourceOf('left', archiveRow, archiveLook),
      undefined,
    );
    assert.deepStrictEqual(thumbnailSourceOf('left', archiveRow, archiveLook), {
      tab: '1',
      side: 'left',
      folder: '/a.zip',
      name: 'pic.jpg',
    });

    const dom = new JSDOM('<!doctype html><main></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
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
      const archivePane: PaneView = {
        folder: '/a.zip',
        archive: '/a.zip',
        hidden: [],
        entries: [archiveEntry],
        parent: true,
        back: false,
        forward: false,
        elevated: false,
        sort,
        rows: rowsOf([archiveEntry], false, true, sort),
        selected: 'pic.jpg',
        marked: new Set(),
        repositories: new Set(),
        counting: 0,
      };
      const store = createCommanderStore(noop, {
        view: {
          ...emptyView,
          tab: '1',
          active: 'left',
          layouts: { left: 'thumbnails', right: 'details' },
          panes: { left: archivePane, right: undefined },
        },
      });
      filled.length = 0;
      await act(async () => {
        renderIn(
          root,
          <CommanderStore value={store}>
            <Pane
              side="left"
              driveTrigger={null}
              bookmarkTrigger={null}
              resizer={null}
            />
          </CommanderStore>,
        );
      });
      const latest = filled.at(-1);
      assert.ok(Array.isArray(latest) && latest.length === 1);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('computes thumbnail columns from the scrollbar-inset list viewport width instead of raw column-body width', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.classList.contains('virtual-rows')) {
          return 468;
        }
        return 484;
      },
    });
    dom.window.matchMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: noop,
        removeListener: noop,
      });
    const tileHeight = 250;
    dom.window.HTMLElement.prototype.getBoundingClientRect = function (
      this: HTMLElement,
    ) {
      return this.classList.contains('commander-ruler')
        ? new dom.window.DOMRect(0, 0, 200, tileHeight)
        : new dom.window.DOMRect(0, 0, 0, 0);
    };
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      Node: dom.window.Node,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
      matchMedia: dom.window.matchMedia,
      requestAnimationFrame: (step: (time: number) => void) =>
        setTimeout(() => step(performance.now()), 0),
      cancelAnimationFrame: (frame: ReturnType<typeof setTimeout>) =>
        clearTimeout(frame),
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
      const names = Array.from(
        { length: 300 },
        (_, index) => `${1000 + index}.png`,
      );
      const store = createCommanderStore(noop, {
        view: {
          ...emptyView,
          tab: '1',
          active: 'left',
          layouts: { left: 'thumbnails', right: 'details' },
          panes: { left: imagesPane(names), right: undefined },
        },
      });
      store.getState().keepScroll('1 left /pictures thumbnails', 500);
      starts.length = 0;
      await act(async () => {
        renderIn(
          root,
          <CommanderStore value={store}>
            <Pane
              side="left"
              driveTrigger={null}
              bookmarkTrigger={null}
              resizer={null}
            />
          </CommanderStore>,
        );
      });
      const tileWidth = tileWidthOf(store.getState().view.thumbnailSize);
      const expectedAcross = tileColumns(468, tileWidth);
      assert.strictEqual(expectedAcross, 2);
      assert.strictEqual(
        starts.filter((start) => start !== false).at(-1),
        Math.floor(500 / tileHeight) * expectedAcross,
      );
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('re-attaches ResizeObserver to the new .virtual-rows element after switching between thumbnail tabs', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    let listWidth = 700;
    Object.defineProperty(dom.window.HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.classList.contains('virtual-rows')) {
          return listWidth;
        }
        return 700;
      },
    });
    dom.window.matchMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: noop,
        removeListener: noop,
      });
    const tileHeight = 250;
    dom.window.HTMLElement.prototype.getBoundingClientRect = function (
      this: HTMLElement,
    ) {
      return this.classList.contains('commander-ruler')
        ? new dom.window.DOMRect(0, 0, 200, tileHeight)
        : new dom.window.DOMRect(0, 0, 0, 0);
    };
    const observers: {
      readonly observer: ResizeObserver;
      readonly callback: ResizeObserverCallback;
      readonly targets: Set<Element>;
    }[] = [];
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      Node: dom.window.Node,
      ResizeObserver: class {
        private readonly entry: {
          readonly observer: ResizeObserver;
          readonly callback: ResizeObserverCallback;
          readonly targets: Set<Element>;
        };
        constructor(callback: ResizeObserverCallback) {
          this.entry = { observer: this, callback, targets: new Set() };
          observers.push(this.entry);
        }
        observe(target: Element): void {
          this.entry.targets.add(target);
        }
        unobserve(target: Element): void {
          this.entry.targets.delete(target);
        }
        disconnect(): void {
          this.entry.targets.clear();
        }
      },
      matchMedia: dom.window.matchMedia,
      requestAnimationFrame: (step: (time: number) => void) =>
        setTimeout(() => step(performance.now()), 0),
      cancelAnimationFrame: (frame: ReturnType<typeof setTimeout>) =>
        clearTimeout(frame),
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
      const names = Array.from(
        { length: 300 },
        (_, index) => `${1000 + index}.png`,
      );
      const store = createCommanderStore(noop, {
        view: {
          ...emptyView,
          tab: '1',
          active: 'left',
          layouts: { left: 'thumbnails', right: 'details' },
          panes: { left: imagesPane(names), right: undefined },
        },
      });
      await act(async () => {
        renderIn(
          root,
          <CommanderStore value={store}>
            <Pane
              side="left"
              driveTrigger={null}
              bookmarkTrigger={null}
              resizer={null}
            />
          </CommanderStore>,
        );
      });
      const firstList = main.querySelector('.virtual-rows');
      assert.ok(firstList !== null);

      store.getState().keepScroll('2 left /pictures thumbnails', 500);
      await act(async () => {
        store.getState().receive({ type: 'show', tab: '2' });
        store.getState().receive({
          type: 'listing',
          tab: '2',
          side: 'left',
          folder: '/pictures',
          hidden: [],
          entries: imagesPane(names).entries,
          parent: false,
          back: false,
          forward: false,
          elevated: false,
          selected: undefined,
        });
        store.getState().chooseLayout('left', 'thumbnails');
      });
      const secondList = main.querySelector('.virtual-rows');
      assert.ok(secondList !== null && secondList !== firstList);
      const observingSecond = observers.filter((entry) =>
        entry.targets.has(secondList),
      );
      assert.ok(observingSecond.length > 0);

      starts.length = 0;
      listWidth = 468;
      await act(async () => {
        for (const entry of observingSecond) {
          entry.callback([], entry.observer);
        }
      });
      const tileWidth = tileWidthOf(store.getState().view.thumbnailSize);
      assert.strictEqual(
        starts.filter((start) => start !== false).at(-1),
        Math.floor(500 / tileHeight) * tileColumns(468, tileWidth),
      );
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
