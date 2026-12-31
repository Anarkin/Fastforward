import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  CaptureTool,
  type OpenedOverlay,
  type OverlayHandlers,
} from '../../../../../tools/capture/main/tool';

suite('Capture tool disabled lifecycle', () => {
  test('ignores trigger when disabled and closes an in-flight overlay if disabled or unbound before openOverlay resolves', async () => {
    let enabled = false;
    let openedCount = 0;
    let closedCount = 0;
    let startedVideo = 0;
    let resolveOverlay: ((opened: OpenedOverlay) => void) | undefined;
    let handlersSeen: OverlayHandlers | undefined;
    const tool = new CaptureTool({
      settings: () => ({ enabled, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        openedCount += 1;
        handlersSeen = handlers;
        return new Promise<OpenedOverlay>((resolve) => {
          resolveOverlay = resolve;
        });
      },
      saveFolder: () => path.resolve('/downloads'),
      saveFile: () => Promise.resolve(),
      focusApp: () => Promise.resolve(),
      openInPaint: () => Promise.resolve(),
      log: { info: () => undefined, warn: () => undefined },
    });
    tool.attach({ notice: () => undefined, openView: () => Promise.resolve() });
    tool.start();

    await tool.trigger();
    assert.strictEqual(openedCount, 0);

    enabled = true;
    const pending = tool.trigger();
    assert.strictEqual(openedCount, 1);

    enabled = false;
    tool.reloadSettings();
    resolveOverlay?.({
      overlay: {
        startRecording: () => {
          startedVideo += 1;
        },
        requestStop: () => undefined,
        close: () => {
          closedCount += 1;
        },
      },
      captureImage: () => Promise.resolve(new Uint8Array([1])),
    });
    await pending;
    assert.strictEqual(closedCount, 1);
    handlersSeen?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    assert.strictEqual(startedVideo, 0);
    tool.quit();
  });
});
