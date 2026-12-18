import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import type { Notice } from '../../../../../shell/main/toolContract';
import {
  CaptureTool,
  type OverlayHandlers,
} from '../../../../../tools/capture/main/tool';
import type { GlobalHotkey } from '../../../../../tools/capture/main/windowsHotkey';
import type { CaptureSettings } from '../../../../../tools/capture/shared/settings';

import { createHarness } from './captureToolFixtures';

suite('CaptureTool', () => {
  test('registers the configured shortcut, copies captured images to the clipboard without stealing focus, or focuses the app and opens a new Paint tab', async () => {
    const h = createHarness();
    h.tool.start();
    await Promise.resolve();
    assert.strictEqual(h.boundShortcut(), 'Ctrl+Í');

    await h.tool.trigger();
    const firstHandlers = h.handlers();
    assert.ok(firstHandlers !== undefined);
    firstHandlers.onChooseImage(
      'clipboard',
      { left: 5, top: 6, width: 50, height: 40 },
      { width: 1920, height: 1080 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(h.overlayClosedCount(), 1);
    assert.strictEqual(h.focusedCount(), 0);
    assert.strictEqual(h.openedPaints.length, 0);
    assert.deepStrictEqual(h.copiedImages, [new Uint8Array([5, 6, 50, 40])]);

    await h.tool.trigger();
    const handlers = h.handlers();
    assert.ok(handlers !== undefined);

    handlers.onChooseImage(
      'paint',
      { left: 10, top: 20, width: 100, height: 80 },
      { width: 1920, height: 1080 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));

    assert.strictEqual(h.overlayClosedCount(), 2);
    assert.strictEqual(h.focusedCount(), 1);
    assert.strictEqual(h.openedPaints.length, 1);
    assert.deepStrictEqual(
      h.openedPaints[0],
      new Uint8Array([10, 20, 100, 80]),
    );
  });

  test('starts recording MP4 video, stops when the shortcut is pressed again, writes into saveFolder, and opens it in Viewer', async () => {
    const h = createHarness();
    h.tool.start();
    await Promise.resolve();

    await h.tool.trigger();
    const handlers = h.handlers();
    assert.ok(handlers !== undefined);

    const rect = { left: 0, top: 0, width: 640, height: 480 };
    handlers.onStartVideo(rect);
    assert.deepStrictEqual(h.recordingStarted(), rect);

    handlers.onVideoChunk(new Uint8Array([1, 2, 3]));
    handlers.onVideoChunk(new Uint8Array([4, 5]));

    await h.tool.trigger();
    assert.strictEqual(h.stopRequestedCount(), 1);

    handlers.onVideoDone('mp4');
    await new Promise((resolve) => setTimeout(resolve, 0));

    const expectedFile = path.join(h.saveFolder, '2026-01-12--19-57-52.mp4');
    assert.deepStrictEqual(
      h.savedFiles.get(expectedFile),
      new Uint8Array([1, 2, 3, 4, 5]),
    );
    assert.strictEqual(h.focusedCount(), 1);
    assert.deepStrictEqual(h.openedViews, [expectedFile]);
  });

  test('cancels selection when pressed again, reloads shortcut settings dynamically, logs registration failure once at info without warning, and cleans up on quit', async () => {
    const h = createHarness();
    h.tool.start();
    await Promise.resolve();

    await h.tool.trigger();
    assert.ok(h.handlers() !== undefined);
    await h.tool.trigger();
    assert.strictEqual(h.handlers(), undefined);
    assert.strictEqual(h.overlayClosedCount(), 1);

    h.setSettings({ enabled: false, shortcut: 'Ctrl+Í' });
    h.tool.reloadSettings();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(h.boundShortcut(), undefined);

    h.setHotkeyAccepts(false);
    h.setSettings({ enabled: true, shortcut: 'Ctrl+F12' });
    h.tool.reloadSettings();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(h.infos, [
      strings.log.captureShortcutFailed('Ctrl+F12'),
    ]);
    assert.deepStrictEqual(h.warnings, []);

    h.tool.quit();
    assert.strictEqual(h.hotkeyClosed(), true);
  });

  test('awaits async clipboard writes, surfaces clipboard failures as error notices, invalidates idle overlays on reloadSettings, and preserves desired shortcut across rapid reloads during in-flight unbind/bind', async () => {
    let reloadedIdle = 0;
    let bound: string | undefined;
    let pendingUnbind: (() => void) | undefined;
    const hotkey: GlobalHotkey = {
      bind: (shortcut) => {
        bound = shortcut;
        return Promise.resolve(true);
      },
      unbind: () =>
        new Promise<void>((resolve) => {
          pendingUnbind = () => {
            bound = undefined;
            resolve();
          };
        }),
      close: () => {
        bound = undefined;
      },
    };

    let currentSettings: CaptureSettings = {
      enabled: true,
      shortcut: 'Ctrl+Í',
    };
    const notices: Notice[] = [];
    const warnings: string[] = [];
    let activeHandlers: OverlayHandlers | undefined;

    const tool = new CaptureTool({
      settings: () => currentSettings,
      hotkey,
      onReloadSettings: () => {
        reloadedIdle += 1;
      },
      openOverlay: (handlers) => {
        activeHandlers = handlers;
        return Promise.resolve({
          overlay: {
            startRecording: () => undefined,
            requestStop: () => undefined,
            close: () => {
              activeHandlers = undefined;
            },
          },
          captureImage: () => Promise.resolve(new Uint8Array([1, 2, 3])),
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      focusApp: () => Promise.resolve(),
      openInPaint: () => Promise.resolve(),
      copyToClipboard: () => Promise.reject(new Error('Clipboard busy')),
      log: {
        info: () => undefined,
        warn: (line) => warnings.push(line),
      },
    });
    tool.attach({
      notice: (notice) => notices.push(notice),
      openView: () => Promise.resolve(),
    });

    tool.start();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(bound, 'Ctrl+Í');

    currentSettings = { enabled: false, shortcut: 'Ctrl+Í' };
    tool.reloadSettings();
    assert.strictEqual(reloadedIdle, 1);
    await Promise.resolve();
    assert.ok(pendingUnbind !== undefined);

    currentSettings = { enabled: true, shortcut: 'Ctrl+Í' };
    tool.reloadSettings();
    assert.strictEqual(reloadedIdle, 2);
    pendingUnbind();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(bound, 'Ctrl+Í');

    await tool.trigger();
    assert.ok(activeHandlers !== undefined);
    activeHandlers.onChooseImage(
      'clipboard',
      { left: 0, top: 0, width: 10, height: 10 },
      { width: 100, height: 100 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: strings.capture.couldNotCapture('Clipboard busy'),
      },
    ]);
    assert.strictEqual(warnings.length, 1);
  });

  test('guards finalizing image captures against hotkey re-entry, preserves chunks across maxRecordingBytes, notifies on stop timeout, empty video, save error, and invokes onQuit', async () => {
    const notices: Notice[] = [];
    const warnings: string[] = [];
    const saved = new Map<string, Uint8Array>();
    let openedCount = 0;
    let quitCalled = 0;
    let stopRequested = 0;
    let failSave = false;
    let releaseImage: ((bytes: Uint8Array) => void) | undefined;
    let activeHandlers: OverlayHandlers | undefined;

    const tool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      onQuit: () => {
        quitCalled += 1;
      },
      openOverlay: (handlers) => {
        openedCount += 1;
        activeHandlers = handlers;
        return Promise.resolve({
          overlay: {
            startRecording: () => undefined,
            requestStop: () => {
              stopRequested += 1;
            },
            close: () => {
              activeHandlers = undefined;
            },
          },
          captureImage: () =>
            new Promise<Uint8Array>((resolve) => {
              releaseImage = resolve;
            }),
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      ensureFolder: () => Promise.resolve(),
      exists: () => Promise.resolve(false),
      saveFile: (target, bytes) => {
        if (failSave) {
          return Promise.reject(
            Object.assign(new Error('Disk full'), { code: 'ENOSPC' }),
          );
        }
        saved.set(target, new Uint8Array(bytes));
        return Promise.resolve();
      },
      focusApp: () => Promise.resolve(),
      openInPaint: () => Promise.resolve(),
      copyToClipboard: () => Promise.resolve(),
      log: {
        info: () => undefined,
        warn: (line) => warnings.push(line),
      },
      now: () => new Date(2026, 0, 12, 19, 57, 52),
      stopTimeoutMs: 25,
      maxRecordingBytes: 6,
    });
    tool.attach({
      notice: (notice) => notices.push(notice),
      openView: () => Promise.resolve(),
    });

    await tool.trigger();
    assert.strictEqual(openedCount, 1);
    activeHandlers?.onChooseImage(
      'clipboard',
      { left: 0, top: 0, width: 10, height: 10 },
      { width: 100, height: 100 },
    );
    await tool.trigger();
    assert.strictEqual(openedCount, 1);
    releaseImage?.(new Uint8Array([1, 2, 3]));
    await new Promise((resolve) => setTimeout(resolve, 0));

    await tool.trigger();
    activeHandlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    activeHandlers?.onVideoChunk(new Uint8Array([1, 2, 3, 4]));
    activeHandlers?.onVideoChunk(new Uint8Array([5, 6, 7]));
    assert.strictEqual(stopRequested, 1);
    activeHandlers?.onVideoChunk(new Uint8Array([8, 9]));
    activeHandlers?.onVideoDone('mp4');
    await new Promise((resolve) => setTimeout(resolve, 0));
    const expected = path.join(
      path.resolve('/downloads'),
      '2026-01-12--19-57-52.mp4',
    );
    assert.deepStrictEqual(
      saved.get(expected),
      new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
    );

    await tool.trigger();
    activeHandlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    activeHandlers?.onVideoDone('mp4');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(notices.at(-1), {
      level: 'error',
      message: strings.capture.couldNotCapture(strings.capture.noVideoFrames),
    });

    await tool.trigger();
    activeHandlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    await tool.trigger();
    await new Promise((resolve) => setTimeout(resolve, 60));
    assert.deepStrictEqual(notices.at(-1), {
      level: 'error',
      message: strings.capture.couldNotCapture(
        strings.capture.videoStopTimedOut,
      ),
    });

    failSave = true;
    await tool.trigger();
    activeHandlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    activeHandlers?.onVideoChunk(new Uint8Array([1, 2]));
    activeHandlers?.onVideoDone('mp4');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(notices.at(-1)?.level, 'error');

    await tool.trigger();
    activeHandlers?.onVideoFailed('Encoder lost');
    assert.deepStrictEqual(notices.at(-1), {
      level: 'error',
      message: strings.capture.couldNotCapture('Encoder lost'),
    });

    tool.quit();
    assert.strictEqual(quitCalled, 1);
  });

  test('switches overlay to capturing immediately, uses fast captureToClipboard, waits for shutter before opening Paint without blocking clipboard re-entry, and closes without shutter on failure', async () => {
    const events: string[] = [];
    let shouldFail = false;
    let activeHandlers: OverlayHandlers | undefined;
    const currentHandlers = (): OverlayHandlers | undefined => activeHandlers;
    let finishShutter: (() => void) | undefined;
    const tool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        activeHandlers = handlers;
        return Promise.resolve({
          overlay: {
            beginCapturing: () => {
              events.push('beginCapturing');
            },
            playShutter: () => {
              events.push('playShutter');
              activeHandlers = undefined;
              return new Promise<void>((resolve) => {
                finishShutter = () => {
                  finishShutter = undefined;
                  events.push('shutterDone');
                  resolve();
                };
              });
            },
            startRecording: () => undefined,
            requestStop: () => undefined,
            close: () => {
              events.push('close');
              activeHandlers = undefined;
            },
          },
          captureImage: () => {
            events.push('captureImage');
            if (shouldFail) {
              return Promise.reject(new Error('No frame'));
            }
            return Promise.resolve(new Uint8Array([9, 8, 7]));
          },
          captureToClipboard: () => {
            events.push('captureToClipboard');
            if (shouldFail) {
              return Promise.reject(new Error('Clipboard blocked'));
            }
            return Promise.resolve();
          },
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      focusApp: () => {
        events.push('focusApp');
        return Promise.resolve();
      },
      openInPaint: () => {
        events.push('openInPaint');
        return Promise.resolve();
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    tool.attach({
      notice: () => undefined,
      openView: () => Promise.resolve(),
    });

    await tool.trigger();
    activeHandlers?.onChooseImage(
      'clipboard',
      { left: 10, top: 20, width: 100, height: 80 },
      { width: 1920, height: 1080 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(events, [
      'beginCapturing',
      'captureToClipboard',
      'playShutter',
    ]);
    assert.ok(finishShutter !== undefined);

    events.length = 0;
    await tool.trigger();
    assert.ok(activeHandlers !== undefined);
    finishShutter();
    events.length = 0;

    activeHandlers.onChooseImage(
      'paint',
      { left: 10, top: 20, width: 100, height: 80 },
      { width: 1920, height: 1080 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(events, [
      'beginCapturing',
      'captureImage',
      'playShutter',
    ]);
    await tool.trigger();
    assert.strictEqual(currentHandlers(), undefined);
    finishShutter?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(events, [
      'beginCapturing',
      'captureImage',
      'playShutter',
      'shutterDone',
      'focusApp',
      'openInPaint',
    ]);

    events.length = 0;
    shouldFail = true;
    await tool.trigger();
    currentHandlers()?.onChooseImage(
      'clipboard',
      { left: 10, top: 20, width: 100, height: 80 },
      { width: 1920, height: 1080 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(events, [
      'beginCapturing',
      'captureToClipboard',
      'close',
    ]);

    events.length = 0;
    shouldFail = false;
    let finishPendingCapture: ((bytes: Uint8Array) => void) | undefined;
    let finishQuitShutter: (() => void) | undefined;
    const quitTool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        activeHandlers = handlers;
        return Promise.resolve({
          overlay: {
            beginCapturing: () => {
              events.push('beginCapturing');
            },
            playShutter: () => {
              events.push('playShutter');
              return new Promise<void>((resolve) => {
                finishQuitShutter = resolve;
              });
            },
            startRecording: () => undefined,
            requestStop: () => undefined,
            close: () => {
              events.push('close');
              finishQuitShutter?.();
            },
          },
          captureImage: () =>
            new Promise<Uint8Array>((resolve) => {
              finishPendingCapture = resolve;
            }),
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      focusApp: () => {
        events.push('focusApp');
        return Promise.resolve();
      },
      openInPaint: () => {
        events.push('openInPaint');
        return Promise.resolve();
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    await quitTool.trigger();
    currentHandlers()?.onChooseImage(
      'paint',
      { left: 0, top: 0, width: 10, height: 10 },
      { width: 100, height: 100 },
    );
    quitTool.quit();
    finishPendingCapture?.(new Uint8Array([1, 2, 3]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(!events.includes('playShutter'));
    assert.ok(!events.includes('focusApp'));
    assert.ok(!events.includes('openInPaint'));

    events.length = 0;
    const quitDuringShutterTool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        activeHandlers = handlers;
        return Promise.resolve({
          overlay: {
            beginCapturing: () => {
              events.push('beginCapturing');
            },
            playShutter: () => {
              events.push('playShutter');
              return new Promise<void>((resolve) => {
                finishQuitShutter = resolve;
              });
            },
            startRecording: () => undefined,
            requestStop: () => undefined,
            close: () => {
              events.push('close');
              finishQuitShutter?.();
            },
          },
          captureImage: () => Promise.resolve(new Uint8Array([4, 5, 6])),
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      focusApp: () => {
        events.push('focusApp');
        return Promise.resolve();
      },
      openInPaint: () => {
        events.push('openInPaint');
        return Promise.resolve();
      },
      log: { info: () => undefined, warn: () => undefined },
    });
    await quitDuringShutterTool.trigger();
    currentHandlers()?.onChooseImage(
      'paint',
      { left: 0, top: 0, width: 10, height: 10 },
      { width: 100, height: 100 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(events, ['beginCapturing', 'playShutter']);
    quitDuringShutterTool.closeActive();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(!events.includes('focusApp'));
    assert.ok(!events.includes('openInPaint'));

    events.length = 0;
    await quitDuringShutterTool.trigger();
    currentHandlers()?.onChooseImage(
      'paint',
      { left: 0, top: 0, width: 10, height: 10 },
      { width: 100, height: 100 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(events, ['beginCapturing', 'playShutter']);
    quitDuringShutterTool.quit();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(!events.includes('focusApp'));
    assert.ok(!events.includes('openInPaint'));

    let finishVideoSave: (() => void) | undefined;
    let openedAfterQuit = 0;
    let videoHandlers: OverlayHandlers | undefined;
    const quitDuringVideoTool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        videoHandlers = handlers;
        return Promise.resolve({
          overlay: {
            startRecording: () => undefined,
            requestStop: () => undefined,
            close: () => undefined,
          },
          captureImage: () => Promise.resolve(new Uint8Array([1])),
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      ensureFolder: () => Promise.resolve(),
      exists: () => Promise.resolve(false),
      saveFile: () =>
        new Promise<void>((resolve) => {
          finishVideoSave = resolve;
        }),
      focusApp: () => {
        openedAfterQuit += 1;
        return Promise.resolve();
      },
      openInPaint: () => Promise.resolve(),
      log: { info: () => undefined, warn: () => undefined },
    });
    quitDuringVideoTool.attach({
      notice: () => undefined,
      openView: () => {
        openedAfterQuit += 1;
        return Promise.resolve();
      },
    });
    await quitDuringVideoTool.trigger();
    videoHandlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    videoHandlers?.onVideoChunk(new Uint8Array([1, 2, 3, 4]));
    videoHandlers?.onVideoDone('mp4');
    await new Promise((resolve) => setTimeout(resolve, 0));
    quitDuringVideoTool.quit();
    finishVideoSave?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(openedAfterQuit, 0);
  });

  test('blocks new triggers and overlay actions once quitWaits marks leaving and handles rejections in shutter, focusApp, openInPaint, and openView', async () => {
    let overlayOpens = 0;
    let recordingStarts = 0;
    let captureCalls = 0;
    let activeHandlers: OverlayHandlers | undefined;
    const leavingTool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        overlayOpens += 1;
        activeHandlers = handlers;
        return Promise.resolve({
          overlay: {
            startRecording: () => {
              recordingStarts += 1;
            },
            requestStop: () => undefined,
            close: () => undefined,
          },
          captureImage: () => {
            captureCalls += 1;
            return Promise.resolve(new Uint8Array([1]));
          },
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      ensureFolder: () => Promise.resolve(),
      exists: () => Promise.resolve(false),
      saveFile: () => Promise.resolve(),
      focusApp: () => Promise.resolve(),
      openInPaint: () => Promise.resolve(),
      log: { info: () => undefined, warn: () => undefined },
    });
    leavingTool.attach({
      notice: () => undefined,
      openView: () => Promise.resolve(),
    });
    await leavingTool.trigger();
    assert.strictEqual(overlayOpens, 1);
    const savedHandlers = activeHandlers;
    assert.ok(savedHandlers !== undefined);
    await leavingTool.quitWaits();
    await leavingTool.trigger();
    assert.strictEqual(overlayOpens, 1);
    savedHandlers.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    assert.strictEqual(recordingStarts, 0);
    savedHandlers.onChooseImage(
      'paint',
      { left: 0, top: 0, width: 10, height: 10 },
      { width: 100, height: 100 },
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(captureCalls, 0);

    const warnings: string[] = [];
    const notices: Notice[] = [];
    let overlayClosed = 0;
    let failMode: 'shutter' | 'focus' | 'paint' | 'view' = 'shutter';
    let failingHandlers: OverlayHandlers | undefined;
    const failingTool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        failingHandlers = handlers;
        return Promise.resolve({
          overlay: {
            startRecording: () => undefined,
            requestStop: () => undefined,
            playShutter: () =>
              failMode === 'shutter'
                ? Promise.reject(new Error('shutter boom'))
                : Promise.resolve(),
            close: () => {
              overlayClosed += 1;
            },
          },
          captureImage: () => Promise.resolve(new Uint8Array([9, 8, 7])),
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      ensureFolder: () => Promise.resolve(),
      exists: () => Promise.resolve(false),
      saveFile: () => Promise.resolve(),
      focusApp: () =>
        failMode === 'focus'
          ? Promise.reject(new Error('focus boom'))
          : Promise.resolve(),
      openInPaint: () =>
        failMode === 'paint'
          ? Promise.reject(new Error('paint boom'))
          : Promise.resolve(),
      log: { info: () => undefined, warn: (msg) => warnings.push(msg) },
    });
    failingTool.attach({
      notice: (notice) => notices.push(notice),
      openView: () =>
        failMode === 'view'
          ? Promise.reject(new Error('view boom'))
          : Promise.resolve(),
    });

    for (const mode of ['shutter', 'focus', 'paint'] as const) {
      failMode = mode;
      await failingTool.trigger();
      failingHandlers?.onChooseImage(
        'paint',
        { left: 0, top: 0, width: 10, height: 10 },
        { width: 100, height: 100 },
      );
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.ok(overlayClosed >= 1);
    assert.ok(warnings.some((each) => each.includes('shutter boom')));
    assert.ok(warnings.some((each) => each.includes('focus boom')));
    assert.ok(warnings.some((each) => each.includes('paint boom')));

    failMode = 'view';
    await failingTool.trigger();
    failingHandlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    failingHandlers?.onVideoChunk(new Uint8Array([1, 2, 3]));
    failingHandlers?.onVideoDone('mp4');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.ok(warnings.some((each) => each.includes('view boom')));
    assert.ok(notices.length >= 4);
  });
});
