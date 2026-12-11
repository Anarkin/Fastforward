import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test, vi } from 'vitest';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import { maxPreviewBytes } from '../../../../../tools/viewer/shared/protocol';
import { PreviewBody } from '../../../../../tools/viewer/page/previewBody';
import { Viewer } from '../../../../../tools/viewer/page/viewer';
import {
  createViewerStore,
  ViewerStore,
} from '../../../../../tools/viewer/page/store';
import type { PdfControls } from '../../../../../tools/viewer/page/pdfPreview';
import type { MarkdownFindControls } from '../../../../../tools/viewer/page/markdownFinds';
import type { Preview } from '../../../../../tools/viewer/page/previews';
import type { Viewing } from '../../../../../tools/viewer/page/viewing';
import { plainSearch } from '../../../../../lib/shared/searchOptions';

vi.mock('../../../../../tools/viewer/page/pdfView', () => ({
  PdfPane: () => <div className="fake-pdf" />,
}));

const unusedPdf: PdfControls = {
  query: '',
  options: plainSearch,
  zoomOf: () => undefined,
  onZoom: () => {},
  placeOf: () => Promise.resolve(undefined),
  onPlace: () => {},
  onFound: () => {},
  onShown: () => {},
};

const unusedMarkdown: MarkdownFindControls = {
  query: '',
  options: plainSearch,
  current: 0,
  jump: 0,
  onFound: () => {},
};

async function withPreviewHost(
  run: (host: {
    readonly window: JSDOM['window'];
    readonly document: Document;
    readonly viewer: ReturnType<typeof createViewerStore>;
    readonly frames: Map<number, FrameRequestCallback>;
    readonly cancelled: number[];
    readonly render: (
      props:
        | {
            readonly file: string;
            readonly preview: Preview;
            readonly viewing: Viewing;
          }
        | undefined,
    ) => Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  let nextFrame = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const cancelled: number[] = [];

  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    Event: dom.window.Event,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    ResizeObserver: class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = ++nextFrame;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      cancelled.push(id);
      frames.delete(id);
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }

  try {
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const shell = createShellStore(() => {});
    const viewer = createViewerStore(() => {});
    const render = async (
      props:
        | {
            readonly file: string;
            readonly preview: Preview;
            readonly viewing: Viewing;
          }
        | undefined,
    ) => {
      await act(async () => {
        root.render(
          <ShellStore value={shell}>
            <ViewerStore value={viewer}>
              {props === undefined ? null : (
                <PreviewBody
                  file={props.file}
                  preview={props.preview}
                  viewing={props.viewing}
                  realSize={false}
                  pdf={unusedPdf}
                  markdown={unusedMarkdown}
                />
              )}
            </ViewerStore>
          </ShellStore>,
        );
        await Promise.resolve();
      });
    };
    try {
      await run({
        window: dom.window,
        document: dom.window.document,
        viewer,
        frames,
        cancelled,
        render,
      });
    } finally {
      await act(async () => {
        root.unmount();
        await Promise.resolve();
      });
    }
  } finally {
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor === undefined) {
        Reflect.deleteProperty(globalThis, name);
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
    dom.window.close();
  }
}

suite('PreviewBody scroll frame lifecycle', () => {
  test('cancels a pending onScroll animation frame on unmount and ignores a late detached callback without overwriting saved scroll', () =>
    withPreviewHost(
      async ({ window, document, viewer, frames, cancelled, render }) => {
        await render({
          file: 'C:\\work\\notes.md',
          preview: 'markdown',
          viewing: { tab: 'V', size: maxPreviewBytes + 1, version: '1' },
        });

        const scroller =
          document.querySelector<HTMLDivElement>('.viewer-preview');
        assert.ok(scroller);

        scroller.scrollTop = 180;
        scroller.scrollLeft = 24;
        await act(async () => {
          scroller.dispatchEvent(new window.Event('scroll'));
        });
        assert.strictEqual(frames.size, 1);
        const firstId = [...frames.keys()][0];
        assert.ok(firstId !== undefined);
        const firstCallback = frames.get(firstId);
        frames.delete(firstId);
        await act(async () => {
          firstCallback?.(16);
        });
        assert.deepStrictEqual(viewer.getState().keptViewer('V').preview, {
          top: 180,
          left: 24,
          offset: 0,
        });

        scroller.scrollTop = 320;
        scroller.scrollLeft = 40;
        await act(async () => {
          scroller.dispatchEvent(new window.Event('scroll'));
        });
        assert.strictEqual(frames.size, 1);
        const pendingId = [...frames.keys()][0];
        assert.ok(pendingId !== undefined);
        const lateCallback = frames.get(pendingId);

        await render(undefined);
        assert.ok(
          cancelled.includes(pendingId),
          `expected cancelAnimationFrame(${pendingId}) on unmount`,
        );
        assert.strictEqual(scroller.isConnected, false);

        scroller.scrollTop = 0;
        scroller.scrollLeft = 0;
        await act(async () => {
          lateCallback?.(32);
        });
        assert.deepStrictEqual(viewer.getState().keptViewer('V').preview, {
          top: 180,
          left: 24,
          offset: 0,
        });
      },
    ));

  test('cancels a pending onScroll animation frame and ignores late callbacks when transitioning from a fallback preview into PdfPane even if React reuses the container div', () =>
    withPreviewHost(
      async ({ window, document, viewer, frames, cancelled, render }) => {
        await render({
          file: 'C:\\work\\doc.pdf',
          preview: 'pdf',
          viewing: {
            tab: 'P',
            size: undefined,
            version: '1',
            error: 'temporarily unreadable',
          },
        });

        const scroller =
          document.querySelector<HTMLDivElement>('.viewer-preview');
        assert.ok(scroller);

        scroller.scrollTop = 120;
        scroller.scrollLeft = 10;
        await act(async () => {
          scroller.dispatchEvent(new window.Event('scroll'));
        });
        const firstId = [...frames.keys()][0];
        assert.ok(firstId !== undefined);
        const firstCallback = frames.get(firstId);
        frames.delete(firstId);
        await act(async () => {
          firstCallback?.(16);
        });
        assert.deepStrictEqual(viewer.getState().keptViewer('P').preview, {
          top: 120,
          left: 10,
          offset: 0,
        });

        scroller.scrollTop = 260;
        scroller.scrollLeft = 30;
        await act(async () => {
          scroller.dispatchEvent(new window.Event('scroll'));
        });
        assert.strictEqual(frames.size, 1);
        const pendingId = [...frames.keys()][0];
        assert.ok(pendingId !== undefined);
        const lateCallback = frames.get(pendingId);

        await render({
          file: 'C:\\work\\doc.pdf',
          preview: 'pdf',
          viewing: { tab: 'P', size: 4096, version: '2' },
        });
        assert.ok(document.querySelector('.viewer-pdf .fake-pdf'));
        assert.ok(
          cancelled.includes(pendingId),
          `expected cancelAnimationFrame(${pendingId}) on PDF transition`,
        );

        scroller.scrollTop = 0;
        scroller.scrollLeft = 0;
        await act(async () => {
          lateCallback?.(32);
        });
        assert.deepStrictEqual(viewer.getState().keptViewer('P').preview, {
          top: 120,
          left: 10,
          offset: 0,
        });
      },
    ));

  test('renders pixel dimensions in the Viewer statusbar for image and video previews, clears stale dimensions on file switch, and omits them for non-media previews', () => {
    const shell = createShellStore(() => undefined);
    const viewer = createViewerStore(() => undefined);
    viewer.getState().receive({
      type: 'show',
      tab: 'img-1',
      file: 'C:\\Photos\\cat.jpg',
    });
    viewer.getState().receive({
      type: 'viewing',
      tab: 'img-1',
      size: 478_525,
      version: 'v1',
    });
    viewer.getState().keepImageDimensions('img-1', {
      width: 1920,
      height: 1080,
    });

    const previewSnapshot = createViewerStore(
      () => undefined,
      viewer.getState(),
    );
    const previewHtml = renderToStaticMarkup(
      <ShellStore value={shell}>
        <ViewerStore value={previewSnapshot}>
          <Viewer />
        </ViewerStore>
      </ShellStore>,
    );
    assert.match(previewHtml, /478,525/);
    assert.match(previewHtml, /1920 × 1080/);

    viewer.getState().receive({
      type: 'show',
      tab: 'img-1',
      file: 'C:\\Photos\\clip.mp4',
    });
    viewer.getState().receive({
      type: 'viewing',
      tab: 'img-1',
      size: 478_525,
      version: 'v1',
    });
    const videoPendingSnapshot = createViewerStore(
      () => undefined,
      viewer.getState(),
    );
    const videoPendingHtml = renderToStaticMarkup(
      <ShellStore value={shell}>
        <ViewerStore value={videoPendingSnapshot}>
          <Viewer />
        </ViewerStore>
      </ShellStore>,
    );
    assert.match(videoPendingHtml, /478,525/);
    assert.doesNotMatch(videoPendingHtml, /1920 × 1080/);

    viewer.getState().keepImageDimensions('img-1', {
      width: 1280,
      height: 720,
    });
    const videoLoadedSnapshot = createViewerStore(
      () => undefined,
      viewer.getState(),
    );
    const videoLoadedHtml = renderToStaticMarkup(
      <ShellStore value={shell}>
        <ViewerStore value={videoLoadedSnapshot}>
          <Viewer />
        </ViewerStore>
      </ShellStore>,
    );
    assert.match(videoLoadedHtml, /478,525/);
    assert.match(videoLoadedHtml, /1280 × 720/);

    viewer.getState().receive({
      type: 'show',
      tab: 'img-1',
      file: 'C:\\Photos\\readme.md',
    });
    viewer.getState().receive({
      type: 'viewing',
      tab: 'img-1',
      size: 478_525,
      version: 'v1',
    });
    const markdownSnapshot = createViewerStore(
      () => undefined,
      viewer.getState(),
    );
    const markdownHtml = renderToStaticMarkup(
      <ShellStore value={shell}>
        <ViewerStore value={markdownSnapshot}>
          <Viewer />
        </ViewerStore>
      </ShellStore>,
    );
    assert.match(markdownHtml, /478,525/);
    assert.doesNotMatch(markdownHtml, /1280 × 720/);

    viewer.getState().receive({
      type: 'show',
      tab: 'img-1',
      file: 'C:\\Photos\\cat.jpg',
      version: 'HEAD~1',
    });
    viewer.getState().receive({
      type: 'viewing',
      tab: 'img-1',
      size: 1000,
      version: 'v1',
    });
    viewer.getState().keepImageDimensions('img-1', { width: 800, height: 600 });
    viewer.getState().keepImageZoom('img-1', { scale: 2, shown: 2 });
    viewer.getState().receive({
      type: 'show',
      tab: 'img-1',
      file: 'C:\\Photos\\cat.jpg',
      version: 'HEAD',
    });
    const revTab = viewer.getState().tabs.get('img-1');
    assert.strictEqual(revTab?.keptViewed, undefined);
    assert.strictEqual(revTab?.imageDimensions, undefined);
    assert.strictEqual(revTab?.imageZoom, undefined);
  });
});
