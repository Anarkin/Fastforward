import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { setKeyPlatform, usesMacKeys } from '../../../../../lib/shared/keymap';
import type {
  HostToOverlay,
  OverlayToHost,
} from '../../../../../tools/capture/shared/protocol';
import {
  createRecorderSlot,
  recorderFormats,
} from '../../../../../tools/capture/page/recorder';
import { createOverlayStore } from '../../../../../tools/capture/page/store';
import { OverlayView } from '../../../../../tools/capture/page/view';
import { cascaded } from '../../../../helpers/cascade';
import { allWithClass, rendered, withClass } from '../../../../helpers/markup';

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
      recorderFormats((mime) => !mime.endsWith('avc1.42E01E')),
      [
        { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
        { mimeType: 'video/mp4', extension: 'mp4' },
        { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
        { mimeType: 'video/webm', extension: 'webm' },
      ],
    );
    assert.deepStrictEqual(
      recorderFormats((mime) => mime === 'video/webm;codecs=vp9'),
      [{ mimeType: 'video/webm;codecs=vp9', extension: 'webm' }],
    );
    assert.deepStrictEqual(
      recorderFormats(() => false),
      [],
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
    assert.strictEqual(cascaded(shutterBox, 'overflow'), 'hidden');
    assert.strictEqual(
      cascaded(shutterBox, 'box-shadow'),
      '0 0 0 var(--popup-edge) var(--color-focus), 0 0 0 9999px var(--backdrop-strong)',
    );
    assert.strictEqual(cascaded(shutterBox, 'will-change'), 'opacity');
    const curtains = allWithClass(shutterBox, 'capture-curtain');
    assert.strictEqual(curtains.length, 2);
    assert.ok(curtains[0]?.classes.includes('top'));
    assert.ok(curtains[1]?.classes.includes('bottom'));
    assert.strictEqual(
      cascaded(curtains[0], 'background'),
      'var(--backdrop-strong)',
    );
    assert.strictEqual(
      cascaded(curtains[1], 'background'),
      'var(--backdrop-strong)',
    );
    assert.strictEqual(cascaded(curtains[0], 'will-change'), 'transform');
    assert.strictEqual(cascaded(curtains[1], 'will-change'), 'transform');
    assert.match(
      cascaded(curtains[0], 'animation') ?? '',
      /^capture-curtain-top 500ms /,
    );
    assert.match(
      cascaded(curtains[1], 'animation') ?? '',
      /^capture-curtain-bottom 500ms /,
    );
    assert.strictEqual(curtains[0]?.attributes.get('style'), 'height:540px');
    assert.strictEqual(
      curtains[1]?.attributes.get('style'),
      'top:540px;height:540px',
    );
    assert.strictEqual(
      cascaded(withClass(shutterTree, 'capture-surface'), 'pointer-events'),
      'none',
    );

    const fractionalShutterStore = createOverlayStore();
    fractionalShutterStore.setState({
      phase: 'shutter',
      init: {
        ...sampleInit,
        scaleFactor: 1.25,
        physicalWidth: 2400,
        physicalHeight: 1350,
      },
      rect: { left: 100, top: 150.3, width: 400, height: 300 },
    });
    const fractionalShutterTree = rendered(
      <OverlayView
        store={{
          ...fractionalShutterStore,
          getInitialState: () => fractionalShutterStore.getState(),
        }}
        bridge={{
          platform: 'win32',
          post: () => undefined,
          listen: () => () => undefined,
        }}
      />,
    );
    const fractionalBox = withClass(fractionalShutterTree, 'capture-selection');
    assert.strictEqual(
      fractionalBox.attributes.get('style'),
      'left:100px;top:150.4px;width:400px;height:300px',
    );
    const fractionalCurtains = allWithClass(fractionalBox, 'capture-curtain');
    assert.strictEqual(
      fractionalCurtains[0]?.attributes.get('style'),
      'height:150.4px',
    );
    assert.strictEqual(
      fractionalCurtains[1]?.attributes.get('style'),
      'top:150.4px;height:149.6px',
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

  test('renders selection dimensions and Capture Image / Capture Video popup while choosing, and hides the popup and dimension tooltip while recording', () => {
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

  test('dims the area outside the selection much more once the selection finishes and keeps that dim through recording, capture, and the shutter animation', () => {
    const bridge = {
      platform: 'win32',
      post: () => undefined,
      listen: (_handler: (msg: HostToOverlay) => void) => () => undefined,
    };
    const renderSelection = (
      phase: 'dragging' | 'choosing' | 'capturing' | 'shutter' | 'recording',
    ) => {
      const store = createOverlayStore();
      store.setState({
        phase,
        init: sampleInit,
        rect: { left: 100, top: 150, width: 400, height: 300 },
      });
      const tree = rendered(
        <OverlayView
          store={{
            ...store,
            getInitialState: () => store.getState(),
          }}
          bridge={bridge}
        />,
      );
      return withClass(tree, 'capture-selection');
    };

    const dragging = renderSelection('dragging');
    assert.ok(!dragging.classes.includes('choosing'));
    assert.strictEqual(
      cascaded(dragging, 'box-shadow'),
      '0 0 0 var(--popup-edge) var(--color-focus), 0 0 0 9999px var(--backdrop)',
    );

    const choosing = renderSelection('choosing');
    assert.ok(choosing.classes.includes('choosing'));
    assert.strictEqual(
      cascaded(choosing, 'box-shadow'),
      '0 0 0 var(--popup-edge) var(--color-focus), 0 0 0 9999px var(--backdrop-strong)',
    );

    for (const activePhase of ['recording', 'capturing', 'shutter'] as const) {
      const active = renderSelection(activePhase);
      assert.ok(!active.classes.includes('choosing'));
      assert.strictEqual(
        cascaded(active, 'box-shadow'),
        '0 0 0 var(--popup-edge) var(--color-focus), 0 0 0 9999px var(--backdrop-strong)',
      );
      assert.strictEqual(cascaded(active, 'transition'), undefined);
    }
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
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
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
      await act(async () => {
        mountedRoot.render(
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

      const posted: OverlayToHost[] = [];
      const hotkeyStore = createOverlayStore();
      hotkeyStore.setState({
        phase: 'dragging',
        init: sampleInit,
        rect: { left: 100, top: 150, width: 400, height: 300 },
      });
      const wasMac = usesMacKeys();
      setKeyPlatform('win32');
      try {
        await act(async () => {
          mountedRoot.render(
            <OverlayView
              store={hotkeyStore}
              bridge={{
                platform: 'win32',
                post: (msg) => posted.push(msg),
                listen: () => () => undefined,
              }}
            />,
          );
        });
        const sampleRect = { left: 100, top: 150, width: 400, height: 300 };
        const keyEventOf = (init: KeyboardEventInit) =>
          new dom.window.KeyboardEvent('keydown', {
            bubbles: true,
            cancelable: true,
            ...init,
          });
        const surface = host.querySelector('.capture-surface');
        assert.ok(surface instanceof dom.window.HTMLElement);
        posted.length = 0;
        await act(async () => {
          for (const init of [
            { key: 'c', code: 'KeyC', ctrlKey: true },
            { key: 'e', code: 'KeyE' },
            { key: 'v', code: 'KeyV' },
          ]) {
            surface.dispatchEvent(keyEventOf(init));
          }
        });
        assert.deepStrictEqual(posted, []);
        assert.strictEqual(hotkeyStore.getState().phase, 'dragging');

        await act(async () => {
          hotkeyStore.setState({ phase: 'choosing' });
        });
        const menuItemForReject: Element | null =
          host.querySelector('.menu-item');
        assert.ok(menuItemForReject instanceof dom.window.HTMLElement);
        for (const ignored of [
          { key: 'C', code: 'KeyC', shiftKey: true },
          { key: 'E', code: 'KeyE', shiftKey: true },
          { key: 'V', code: 'KeyV', shiftKey: true },
          { key: 'C', code: 'KeyC', ctrlKey: true, shiftKey: true },
          { key: 'c', code: 'KeyC', altKey: true },
        ]) {
          const event = keyEventOf(ignored);
          await act(async () => {
            menuItemForReject.dispatchEvent(event);
          });
          assert.strictEqual(event.defaultPrevented, false);
          assert.strictEqual(hotkeyStore.getState().phase, 'choosing');
        }
        assert.deepStrictEqual(posted, []);

        const imageMsg = (target: 'clipboard' | 'paint'): OverlayToHost => ({
          type: 'chooseImage',
          target,
          rect: sampleRect,
          viewport: { width: 1920, height: 1080 },
        });
        const videoMsg: OverlayToHost = {
          type: 'startVideo',
          rect: sampleRect,
        };
        const cases: readonly (readonly [
          'win32' | 'darwin',
          KeyboardEventInit,
          'capturing' | 'recording',
          OverlayToHost,
        ])[] = [
          [
            'win32',
            { key: 'c', code: 'KeyC', ctrlKey: true },
            'capturing',
            imageMsg('clipboard'),
          ],
          [
            'darwin',
            { key: 'c', code: 'KeyC', metaKey: true },
            'capturing',
            imageMsg('clipboard'),
          ],
          [
            'win32',
            { key: 'c', code: 'KeyC' },
            'capturing',
            imageMsg('clipboard'),
          ],
          [
            'win32',
            { key: 'с', code: 'KeyC' },
            'capturing',
            imageMsg('clipboard'),
          ],
          ['win32', { key: 'e', code: 'KeyE' }, 'capturing', imageMsg('paint')],
          ['win32', { key: 'у', code: 'KeyE' }, 'capturing', imageMsg('paint')],
          ['win32', { key: 'v', code: 'KeyV' }, 'recording', videoMsg],
          ['win32', { key: 'м', code: 'KeyV' }, 'recording', videoMsg],
        ];

        for (const [platform, init, expectedPhase, expectedMessage] of cases) {
          setKeyPlatform(platform);
          posted.length = 0;
          await act(async () => {
            hotkeyStore.setState({
              phase: 'choosing',
              init: sampleInit,
              rect: sampleRect,
            });
          });
          const firstMenuItem: Element | null =
            host.querySelector('.menu-item');
          assert.ok(firstMenuItem instanceof dom.window.HTMLElement);
          assert.strictEqual(dom.window.document.activeElement, firstMenuItem);
          const keyEvent = keyEventOf(init);
          await act(async () => {
            firstMenuItem.dispatchEvent(keyEvent);
          });
          assert.strictEqual(keyEvent.defaultPrevented, true);
          assert.strictEqual(hotkeyStore.getState().phase, expectedPhase);
          assert.deepStrictEqual(posted[0], expectedMessage);
          if (expectedPhase === 'capturing') {
            assert.strictEqual(posted.length, 1);
          }
        }

        posted.length = 0;
        await act(async () => {
          hotkeyStore.setState({
            phase: 'choosing',
            init: sampleInit,
            rect: sampleRect,
          });
        });
        const surfaceEvent = keyEventOf({ key: 'e', code: 'KeyE' });
        await act(async () => {
          surface.dispatchEvent(surfaceEvent);
        });
        assert.strictEqual(surfaceEvent.defaultPrevented, true);
        assert.strictEqual(hotkeyStore.getState().phase, 'capturing');
        assert.deepStrictEqual(posted, [imageMsg('paint')]);
      } finally {
        setKeyPlatform(wasMac ? 'darwin' : 'linux');
      }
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
