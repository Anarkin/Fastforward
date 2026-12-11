import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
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
    store.getState().chooseImage('paint', (msg) => sent.push(msg));
    assert.deepStrictEqual(sent, [
      {
        type: 'chooseImage',
        target: 'clipboard',
        rect: { left: 0, top: 0, width: 1920, height: 1080 },
        viewport: { width: 1920, height: 1080 },
      },
      {
        type: 'chooseImage',
        target: 'paint',
        rect: { left: 0, top: 0, width: 1920, height: 1080 },
        viewport: { width: 1920, height: 1080 },
      },
    ]);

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
