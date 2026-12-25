import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { badgeImageOf } from '../../../../shell/page/badgeImage';

suite('Badge image', () => {
  test('uses a software-backed 2D canvas with willReadFrequently to avoid GPU readback stalls when rasterizing the taskbar badge', async () => {
    const dom = new JSDOM(
      '<!doctype html><svg viewBox="0 0 16 16"><rect width="16" height="16"/></svg>',
    );
    const contextCalls: unknown[][] = [];
    const fakeContext = {
      fillStyle: '',
      beginPath: () => undefined,
      roundRect: () => undefined,
      fill: () => undefined,
      drawImage: () => undefined,
    };
    Object.assign(dom.window.HTMLCanvasElement.prototype, {
      getContext: (...args: unknown[]) => {
        contextCalls.push(args);
        return fakeContext;
      },
      toDataURL: () => 'data:image/png;base64,ok',
    });

    class FakeImage {
      src = '';
      decode(): Promise<void> {
        return Promise.resolve();
      }
    }

    const globals = {
      document: dom.window.document,
      Element: dom.window.Element,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      XMLSerializer: dom.window.XMLSerializer,
      Image: FakeImage,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const svg = dom.window.document.querySelector('svg');
      assert.ok(svg);
      const png = await badgeImageOf(svg, 'rgb(1 2 3)');
      assert.strictEqual(png, 'data:image/png;base64,ok');
      assert.deepStrictEqual(contextCalls, [
        ['2d', { willReadFrequently: true }],
      ]);
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
