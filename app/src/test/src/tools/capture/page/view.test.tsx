import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import type {
  HostToOverlay,
  OverlayToHost,
} from '../../../../../tools/capture/shared/protocol';
import {
  createRecorderSlot,
  selectRecorderFormat,
} from '../../../../../tools/capture/page/recorder';
import { createOverlayStore } from '../../../../../tools/capture/page/store';
import { OverlayView } from '../../../../../tools/capture/page/view';
import { cascaded } from '../../../../helpers/cascade';
import { rendered, withClass } from '../../../../helpers/markup';

const sampleInit = {
  width: 1920,
  height: 1080,
  scaleFactor: 1,
  physicalWidth: 1920,
  physicalHeight: 1080,
};

suite('Capture overlay store, recorder format selection, and view', () => {
  test('prefers MP4 H.264 recording and falls back to WebM when MP4 is unavailable', () => {
    assert.deepStrictEqual(
      selectRecorderFormat((mime) => mime === 'video/mp4;codecs=avc1'),
      { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
    );
    assert.deepStrictEqual(
      selectRecorderFormat((mime) => mime === 'video/webm;codecs=vp9'),
      { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
    );
    assert.strictEqual(
      selectRecorderFormat(() => false),
      undefined,
    );
  });

  test('supports click-for-full-screen, drag-for-rectangle, Capture Image, Capture Video, and stopVideo', () => {
    const store = createOverlayStore();
    const sent: OverlayToHost[] = [];
    let stopped = 0;

    store.getState().receive({ type: 'init', ...sampleInit }, () => {
      stopped += 1;
    });
    assert.strictEqual(store.getState().phase, 'idle');

    store.getState().beginPointer({ x: 300, y: 200 });
    store.getState().endPointer({ x: 301, y: 200 });
    assert.strictEqual(store.getState().phase, 'choosing');
    assert.deepStrictEqual(store.getState().menuAt, { x: 301, y: 200 });
    assert.deepStrictEqual(store.getState().rect, {
      left: 0,
      top: 0,
      width: 1920,
      height: 1080,
    });

    const clickViewHtml = renderToStaticMarkup(
      <OverlayView
        store={{
          ...store,
          getInitialState: () => store.getState(),
        }}
        bridge={{
          platform: 'win32',
          post: () => undefined,
          listen: () => () => undefined,
        }}
      />,
    );
    assert.match(
      clickViewHtml,
      /class="menu context-menu" role="menu" style="left:301px;top:200px"/,
    );

    store.getState().chooseImage('clipboard', (msg) => sent.push(msg));
    assert.strictEqual(store.getState().phase, 'capturing');
    store.getState().chooseImage('paint', (msg) => sent.push(msg));
    assert.deepStrictEqual(sent, [
      {
        type: 'chooseImage',
        target: 'clipboard',
        rect: { left: 0, top: 0, width: 1920, height: 1080 },
        viewport: { width: 1920, height: 1080 },
      },
    ]);

    const capturingHtml = renderToStaticMarkup(
      <OverlayView
        store={{
          ...store,
          getInitialState: () => store.getState(),
        }}
        bridge={{
          platform: 'win32',
          post: () => undefined,
          listen: () => () => undefined,
        }}
      />,
    );
    assert.match(capturingHtml, /capture-selection capturing/);
    assert.doesNotMatch(capturingHtml, /class="menu context-menu"/);
    assert.doesNotMatch(capturingHtml, /capture-size/);

    store.getState().receive({ type: 'shutter' }, () => undefined);
    assert.strictEqual(store.getState().phase, 'shutter');
    const shutterTree = rendered(
      <OverlayView
        store={{
          ...store,
          getInitialState: () => store.getState(),
        }}
        bridge={{
          platform: 'win32',
          post: () => undefined,
          listen: () => () => undefined,
        }}
      />,
    );
    const shutterBox = withClass(shutterTree, 'capture-selection');
    assert.ok(shutterBox.classes.includes('shutter'));
    assert.strictEqual(
      cascaded(withClass(shutterTree, 'capture-surface'), 'pointer-events'),
      'none',
    );

    store.getState().receive({ type: 'init', ...sampleInit }, () => {
      stopped += 1;
    });
    sent.length = 0;
    store.getState().beginPointer({ x: 100, y: 150 });
    store.getState().movePointer({ x: 500, y: 450 });
    store.getState().endPointer({ x: 500, y: 450 });
    assert.deepStrictEqual(store.getState().rect, {
      left: 100,
      top: 150,
      width: 400,
      height: 300,
    });

    const recordedRect = store
      .getState()
      .beginRecording((msg) => sent.push(msg));
    assert.strictEqual(store.getState().phase, 'recording');
    assert.deepStrictEqual(recordedRect, {
      left: 100,
      top: 150,
      width: 400,
      height: 300,
    });
    assert.deepStrictEqual(sent, [
      {
        type: 'startVideo',
        rect: { left: 100, top: 150, width: 400, height: 300 },
      },
    ]);

    store.getState().receive({ type: 'stopVideo' }, () => {
      stopped += 1;
    });
    assert.strictEqual(stopped, 1);
  });

  test('renders selection dimensions and Capture Image / Capture Video popup while choosing, and leaves only the selection outline while recording', () => {
    const bridge = {
      platform: 'win32',
      post: () => undefined,
      listen: (_handler: (msg: HostToOverlay) => void) => () => undefined,
    };
    const store = createOverlayStore();
    store.setState({
      phase: 'choosing',
      init: sampleInit,
      rect: { left: 100, top: 150, width: 400, height: 300 },
    });
    const choosingStore = createOverlayStore();
    choosingStore.setState(store.getState(), true);

    const choosingHtml = renderToStaticMarkup(
      <OverlayView
        store={{
          ...choosingStore,
          getInitialState: () => choosingStore.getState(),
        }}
        bridge={bridge}
      />,
    );
    assert.match(choosingHtml, /class="card tip info capture-size"/);
    assert.match(choosingHtml, /class="menu-entry"/);
    assert.match(choosingHtml, /400 × 300/);
    assert.match(choosingHtml, /Capture Image into Clipboard/);
    assert.match(choosingHtml, /Capture Image into Paint/);
    assert.match(choosingHtml, /Capture Video/);
    assert.doesNotMatch(choosingHtml, /<img/);

    const recordingStore = createOverlayStore();
    recordingStore.setState({
      ...store.getState(),
      phase: 'recording',
    });
    const recordingHtml = renderToStaticMarkup(
      <OverlayView
        store={{
          ...recordingStore,
          getInitialState: () => recordingStore.getState(),
        }}
        bridge={bridge}
      />,
    );
    assert.match(recordingHtml, /capture-selection recording/);
    assert.match(recordingHtml, /left:96px;top:146px;width:408px;height:308px/);
    assert.doesNotMatch(recordingHtml, /Capture Image into Paint/);
    assert.doesNotMatch(recordingHtml, /400 × 300/);

    const offsetStore = createOverlayStore();
    offsetStore.setState({
      phase: 'choosing',
      init: {
        width: 1440,
        height: 875,
        scaleFactor: 2,
        physicalWidth: 2880,
        physicalHeight: 1800,
        clientScreen: { left: 0, top: 50, width: 2880, height: 1750 },
        monitorScreen: { left: 0, top: 0, width: 2880, height: 1800 },
      },
      rect: { left: 100, top: 100, width: 200, height: 150 },
    });
    const offsetHtml = renderToStaticMarkup(
      <OverlayView
        store={{
          ...offsetStore,
          getInitialState: () => offsetStore.getState(),
        }}
        bridge={bridge}
      />,
    );
    assert.match(offsetHtml, /400 × 300/);
  });

  test('keeps the dimension tooltip on one unbroken line outside narrow selections, layered below the action menu, and snaps its measured position in layout', async () => {
    const store = createOverlayStore();
    store.setState({
      phase: 'choosing',
      init: sampleInit,
      rect: { left: 100, top: 150, width: 11, height: 5 },
    });
    const tree = rendered(
      <OverlayView
        store={{
          ...store,
          getInitialState: () => store.getState(),
        }}
        bridge={{
          platform: 'win32',
          post: () => undefined,
          listen: () => () => undefined,
        }}
      />,
    );
    const selection = withClass(tree, 'capture-selection');
    const tip = withClass(tree, 'capture-size');
    const menu = withClass(tree, 'context-menu');
    const message = withClass(tip, 'card-message');
    assert.notStrictEqual(tip.parent, selection);
    assert.strictEqual(cascaded(tip, 'position'), 'fixed');
    assert.strictEqual(cascaded(tip, 'width'), 'max-content');
    assert.strictEqual(cascaded(tip, 'visibility'), 'visible');
    assert.ok(
      Number(cascaded(tip, 'z-index')) < Number(cascaded(menu, 'z-index')),
    );
    assert.strictEqual(cascaded(message, 'flex'), 'none');
    assert.strictEqual(cascaded(message, 'white-space'), 'nowrap');
    assert.strictEqual(cascaded(message, 'overflow-wrap'), 'normal');

    const dom = new JSDOM('<!doctype html><main></main>');
    Object.defineProperty(dom.window, 'innerWidth', {
      value: 1920,
      configurable: true,
    });
    Object.defineProperty(dom.window, 'innerHeight', {
      value: 1080,
      configurable: true,
    });
    Object.defineProperty(dom.window, 'devicePixelRatio', {
      value: 1.25,
      configurable: true,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    const host = dom.window.document.querySelector('main');
    assert.ok(host !== null);
    const root = createRoot(host);
    const mountedStore = createOverlayStore();
    mountedStore.setState({
      phase: 'dragging',
      init: {
        ...sampleInit,
        scaleFactor: 1.25,
        physicalWidth: 2400,
        physicalHeight: 1350,
      },
      rect: { left: 1905, top: 150, width: 11, height: 5 },
    });
    try {
      await act(async () => {
        root.render(
          <OverlayView
            store={mountedStore}
            bridge={{
              platform: 'win32',
              post: () => undefined,
              listen: () => () => undefined,
            }}
          />,
        );
      });
      const tipElement = host.querySelector('.card.tip.capture-size');
      assert.ok(tipElement instanceof dom.window.HTMLElement);
      tipElement.getBoundingClientRect = () => ({
        width: 68,
        height: 25,
        top: 0,
        left: 0,
        right: 68,
        bottom: 25,
        x: 0,
        y: 0,
        toJSON: () => undefined,
      });
      await act(async () => {
        mountedStore.setState({
          rect: { left: 1906, top: 150, width: 11, height: 5 },
        });
      });
      assert.strictEqual(tipElement.style.left, '1848px');
      assert.strictEqual(tipElement.style.top, '119.2px');
    } finally {
      try {
        await act(async () => {
          root.unmount();
        });
      } finally {
        Object.assign(globalThis, saved);
        dom.window.close();
      }
    }
  });

  test('stops or cancels an in-flight recorder startup without dropping early stopVideo or leaking active sessions', async () => {
    const slot = createRecorderSlot();
    let stopped = 0;
    let cancelled = 0;
    let resolveFirst:
      | ((
          session: { stop: () => void; cancel: () => void } | undefined,
        ) => void)
      | undefined;

    slot.start(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        }),
    );
    slot.stop();
    assert.strictEqual(stopped, 0);
    resolveFirst?.({
      stop: () => {
        stopped += 1;
      },
      cancel: () => {
        cancelled += 1;
      },
    });
    await Promise.resolve();
    assert.strictEqual(stopped, 1);
    assert.strictEqual(cancelled, 0);

    let resolveSecond:
      | ((
          session: { stop: () => void; cancel: () => void } | undefined,
        ) => void)
      | undefined;
    let secondSignal: AbortSignal | undefined;
    slot.start(
      (signal) =>
        new Promise((resolve) => {
          secondSignal = signal;
          resolveSecond = resolve;
        }),
    );
    slot.cancel();
    assert.strictEqual(secondSignal?.aborted, true);
    resolveSecond?.({
      stop: () => {
        stopped += 1;
      },
      cancel: () => {
        cancelled += 1;
      },
    });
    await Promise.resolve();
    assert.strictEqual(stopped, 1);
    assert.strictEqual(cancelled, 1);
  });

  test('locks down overlay.html with a strict Content-Security-Policy', () => {
    const html = fs.readFileSync(
      path.join(__dirname, '../../../../../tools/capture/page/overlay.html'),
      'utf8',
    );
    const [, policy = ''] =
      /http-equiv="Content-Security-Policy"\s+content="([^"]*)"/.exec(html) ??
      [];
    const directives = Object.fromEntries(
      policy.split(';').map((directive) => {
        const [name = '', ...sources] = directive.trim().split(/\s+/);
        return [name, sources];
      }),
    );
    assert.deepStrictEqual(directives, {
      'default-src': ["'none'"],
      'script-src': ["'self'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:'],
      'media-src': ["'self'", 'mediastream:', 'blob:'],
      'font-src': ["'self'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
    });
  });
});
