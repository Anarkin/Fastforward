import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { suite, test, vi } from 'vitest';
import {
  fillOrder,
  ThumbnailFiller,
  useThumbnailFill,
  type FillItem,
} from '../../../../../tools/commander/page/thumbnailFills';
import type { FromThumbnailWorker } from '../../../../../tools/commander/page/thumbnailMessages';
import { workers } from '../../../../../tools/commander/page/thumbnailWorkers';
import { renderIn } from '../../../../helpers/componentFixtures';

suite('Thumbnails', () => {
  test('fills a folder from the first tile in view down to its end, then the tiles above, as people jump somewhere and go on down from there', () => {
    assert.deepStrictEqual(fillOrder(6, 2), [2, 3, 4, 5, 0, 1]);
    assert.deepStrictEqual(fillOrder(3, 0), [0, 1, 2]);
    assert.deepStrictEqual(fillOrder(3, 7), [0, 1, 2]);
    assert.deepStrictEqual(fillOrder(0, 0), []);
  });

  test('fills two at a time in its order, skipping what it filled before when asked again from elsewhere, and stops once the thumbnails are full or it is told', async () => {
    const asked: string[] = [];
    const pending = new Map<
      string,
      (outcome: 'made' | 'stored' | 'online' | 'full') => void
    >();
    const filler = new ThumbnailFiller((item: string) => {
      asked.push(item);
      const { promise, resolve } = Promise.withResolvers<
        'made' | 'stored' | 'online' | 'full'
      >();
      pending.set(item, resolve);
      return promise;
    }, 2);
    const settle = async (
      item: string,
      outcome: 'made' | 'stored' | 'online' | 'full',
    ) => {
      pending.get(item)?.(outcome);
      await new Promise((resolve) => setTimeout(resolve, 0));
    };

    filler.start(['c', 'd', 'e', 'a', 'b']);
    assert.deepStrictEqual(asked, ['c', 'd']);
    await settle('c', 'made');
    assert.deepStrictEqual(asked, ['c', 'd', 'e']);
    filler.start(['a', 'b', 'c', 'd', 'e']);
    await settle('d', 'stored');
    await settle('e', 'online');
    assert.deepStrictEqual(asked, ['c', 'd', 'e', 'a', 'b']);
    await settle('a', 'full');
    await settle('b', 'made');
    filler.start(['f', 'g']);
    assert.deepStrictEqual(asked, ['c', 'd', 'e', 'a', 'b', 'f', 'g']);
    filler.stop();
    await settle('f', 'made');
    await settle('g', 'made');
    filler.start(['h']);
    assert.deepStrictEqual(asked.at(-1), 'h');
  });

  test('passes the worker job box size to onMade even when thumbnailSize changes mid-flight', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    Object.defineProperty(dom.window, 'matchMedia', {
      value: () => ({
        matches: false,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    const firstPending = Promise.withResolvers<FromThumbnailWorker>();
    const secondPending = Promise.withResolvers<FromThumbnailWorker>();
    const makeSpy = vi
      .spyOn(workers, 'make')
      .mockImplementation((_url, box) => {
        return box === 144 ? firstPending.promise : secondPending.promise;
      });
    const savedCalls: { readonly name: string; readonly box: number }[] = [];
    const items: readonly FillItem[] = [
      { url: 'thumb://a.png', name: 'a.png' },
    ];
    function Harness({ box }: { readonly box: number }) {
      useThumbnailFill(items, 0, box, true, (item, _made, madeBox) => {
        savedCalls.push({ name: item.name, box: madeBox });
      });
      return null;
    }
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        renderIn(root, createElement(Harness, { box: 144 }));
      });
      await act(async () => {
        renderIn(root, createElement(Harness, { box: 256 }));
      });
      await act(async () => {
        firstPending.resolve({
          id: 1,
          made: {
            image: new Blob(['webp']),
            width: 144,
            height: 144,
            fresh: true,
          },
        });
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      assert.deepStrictEqual(savedCalls, [{ name: 'a.png', box: 144 }]);
      await act(async () => root.unmount());
    } finally {
      makeSpy.mockRestore();
      Object.assign(globalThis, saved);
    }
  });
});
