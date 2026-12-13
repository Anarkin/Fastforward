import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { ByteBody } from '../../../../../tools/viewer/page/hexBody';
import {
  ViewerStore,
  createViewerStore,
} from '../../../../../tools/viewer/page/store';
import type { ViewerToHost } from '../../../../../tools/viewer/shared/protocol';
import { renderIn } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';

async function showingBytes(
  size: number,
  check: (shown: {
    readonly show: (version: string) => Promise<void>;
    readonly posted: readonly ViewerToHost[];
    readonly store: ReturnType<typeof createViewerStore>;
    readonly resize: (rows: number) => Promise<void>;
    readonly press: (key: string) => Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  dom.window.matchMedia = () =>
    Object.assign(new dom.window.EventTarget(), {
      matches: false,
      media: '',
      onchange: null,
      addListener: noop,
      removeListener: noop,
    });
  let rowsShown = 0;
  const resized = new Set<() => void>();
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('viewer-sideways') ||
        this.classList.contains('viewer-body')
        ? rowsShown
        : 0;
    },
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    matchMedia: dom.window.matchMedia,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    devicePixelRatio: 1,
    ResizeObserver: class {
      constructor(changed: () => void) {
        resized.add(changed);
      }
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
    const posted: ViewerToHost[] = [];
    const store = createViewerStore((message) => posted.push(message), {
      tabs: new Map([['3', { cache: {} }]]),
    });
    const show = (version: string) =>
      act(async () => {
        renderIn(
          root,
          <ViewerStore value={store}>
            <ByteBody
              layout="hex"
              viewing={{ tab: '3', size, version }}
              onPlace={(byte) => store.getState().keepPlace('3', byte)}
            />
          </ViewerStore>,
        );
      });
    const resize = (rows: number) =>
      act(async () => {
        rowsShown = rows;
        for (const changed of resized) {
          changed();
        }
      });
    const press = (key: string) =>
      act(async () => {
        main
          .querySelector('.viewer-body')
          ?.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', { key, bubbles: true }),
          );
      });
    await check({ show, posted, store, resize, press });
    await act(async () => root.unmount());
  } finally {
    Object.assign(globalThis, saved);
  }
}

const readsOf = (posted: readonly ViewerToHost[]) =>
  posted.flatMap((message) => (message.type === 'readBytes' ? [message] : []));

suite('Bytes of a viewed file', () => {
  test('is back at the row it was at near its end once as few rows fit its screen as before, as zoomed out and in again, and scrolls from the rows it shows while more fit, as it took the row its end held it at for where it was', async () => {
    const rowBytes = 16;
    const rows = 100;
    await showingBytes(
      rows * rowBytes,
      async ({ show, store, resize, press }) => {
        const place = () => store.getState().tabs.get('3')?.place;
        await show('1');
        await resize(10);
        await press('End');
        const at = (rows - 10) * rowBytes;
        assert.strictEqual(place(), at);
        for (const more of [20, 30, 20, 10]) {
          await resize(more);
        }
        assert.strictEqual(place(), at);

        await resize(20);
        await press('ArrowUp');
        assert.strictEqual(place(), (rows - 21) * rowBytes);
      },
    );
  });

  test('asks for the bytes again each time the file changes, also while an earlier ask goes unanswered, so the rows never stay empty', async () => {
    await showingBytes(100, async ({ show, posted }) => {
      await show('1');
      const first = readsOf(posted).length;
      assert.ok(first > 0);
      await show('2');
      await show('3');
      assert.strictEqual(readsOf(posted).length, first + 2);
    });
  });

  test('takes fewer bytes than asked for the end of the file rather than asking for them again, as a file of the system gives fewer than its size says', async () => {
    await showingBytes(4096, async ({ show, posted, store }) => {
      await show('1');
      const [asked] = readsOf(posted);
      assert.ok(asked !== undefined);

      await act(async () => {
        store.getState().receive({
          type: 'bytes',
          tab: '3',
          request: asked.request,
          start: asked.start,
          data: Array.from({ length: 18 }, (_, index) => index),
        });
      });
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 20));
      });

      assert.strictEqual(readsOf(posted).length, 1);
    });
  });

  test('goes on drawing the bytes it has once the file changes until those of the new version are read, as what was selected was dropped with them', async () => {
    await showingBytes(64, async ({ show, posted, store }) => {
      const answer = (asked: ReturnType<typeof readsOf>[number], of: number) =>
        act(async () => {
          store.getState().receive({
            type: 'bytes',
            tab: '3',
            request: asked.request,
            start: asked.start,
            data: Array.from({ length: 64 }, () => of),
          });
        });
      const held = () => store.getState().tabs.get('3')?.cache?.bytes;
      await show('1');
      const first = readsOf(posted).at(-1);
      assert.ok(first !== undefined);
      await answer(first, 1);
      assert.strictEqual(held()?.version, '1');

      await show('2');
      assert.strictEqual(held()?.data[0], 1);
      const second = readsOf(posted).at(-1);
      assert.ok(second !== undefined && second.request !== first.request);
      await answer(second, 2);
      assert.deepStrictEqual([held()?.version, held()?.data[0]], ['2', 2]);
      assert.strictEqual(readsOf(posted).length, 2);
    });
  });
});
