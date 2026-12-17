import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { VideoPane } from '../../../../../tools/viewer/page/videoView';

suite('VideoPane', () => {
  test('renders video controls with real-size class when realSize or explicit scale is set', () => {
    const fitted = renderToStaticMarkup(
      <VideoPane url="/viewer-file?tab=1&file=clip.mp4&version=v1" />,
    );
    assert.match(fitted, /class="image-pane viewer-video"/);
    assert.match(fitted, /class="viewer-video-player"/);
    assert.match(fitted, /controls=""/);
    assert.match(fitted, /preload="metadata"/);

    const real = renderToStaticMarkup(
      <VideoPane
        url="/viewer-file?tab=1&file=clip.mp4&version=v1"
        sizing={{
          vector: false,
          realSize: true,
          onRealSize: () => undefined,
          onShown: () => undefined,
        }}
      />,
    );
    assert.match(real, /class="viewer-video-player real-size"/);
  });

  test('reports initial shown scale during layout once metadata loads without waiting for a deferred ResizeObserver tick', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    class IdleResizeObserver {
      observe(): void {}
      disconnect(): void {}
    }
    Object.defineProperty(dom.window, 'ResizeObserver', {
      value: IdleResizeObserver,
      configurable: true,
    });
    Object.defineProperty(dom.window, 'matchMedia', {
      value: () => ({
        matches: false,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }),
      configurable: true,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    let root: Root | undefined;
    try {
      const { createRoot } = await import('react-dom/client');
      const host = dom.window.document.querySelector('main');
      assert.ok(host !== null);
      const mountedRoot = createRoot(host);
      root = mountedRoot;
      const shown: number[] = [];
      const loadedSizes: { width: number; height: number }[] = [];
      await act(async () => {
        mountedRoot.render(
          <VideoPane
            url="/viewer-file?tab=1&file=clip.mp4&version=v1"
            sizing={{
              vector: false,
              realSize: false,
              onRealSize: () => undefined,
              onShown: (scale) => {
                shown.push(scale);
              },
              onLoadedSize: (size) => {
                loadedSizes.push(size);
              },
            }}
          />,
        );
      });
      const video = host.querySelector('video');
      assert.ok(video !== null);
      Object.defineProperty(video, 'videoWidth', { value: 16 });
      Object.defineProperty(video, 'videoHeight', { value: 16 });
      video.getBoundingClientRect = () => ({
        width: 16,
        height: 16,
        top: 0,
        left: 0,
        right: 16,
        bottom: 16,
        x: 0,
        y: 0,
        toJSON: () => undefined,
      });
      await act(async () => {
        video.dispatchEvent(new dom.window.Event('loadedmetadata'));
      });
      assert.deepStrictEqual(loadedSizes, [{ width: 16, height: 16 }]);
      assert.deepStrictEqual(shown, [1]);

      const calls: string[] = [];
      Reflect.set(video, 'pause', () => {
        calls.push('pause');
      });
      Reflect.set(video, 'load', () => {
        calls.push(`load:${video.getAttribute('src')}`);
      });
      await act(async () => {
        mountedRoot.unmount();
      });
      root = undefined;
      assert.deepStrictEqual(calls, ['pause', 'load:null']);
    } finally {
      try {
        if (root !== undefined) {
          const mountedRoot = root;
          await act(async () => {
            mountedRoot.unmount();
          });
        }
      } finally {
        Object.assign(globalThis, saved);
        dom.window.close();
      }
    }
  });
});
