import * as path from 'node:path';
import type { Box } from '../../../../../lib/shared/geometry';
import type { Notice } from '../../../../../shell/main/toolContract';
import {
  CaptureTool,
  type OverlayHandlers,
} from '../../../../../tools/capture/main/tool';
import type { GlobalHotkey } from '../../../../../tools/capture/main/windowsHotkey';
import type { CaptureSettings } from '../../../../../tools/capture/shared/settings';

export function createHarness(
  initialSettings: CaptureSettings = { enabled: true, shortcut: 'Ctrl+Í' },
) {
  let settings = initialSettings;
  let boundShortcut: string | undefined;
  let onHotkeyPress: (() => void) | undefined;
  let hotkeyClosed = false;
  let hotkeyAccepts = true;
  let activeHandlers: OverlayHandlers | undefined;
  let overlayClosedCount = 0;
  let recordingStarted: Box | undefined;
  let stopRequestedCount = 0;
  let focusedCount = 0;
  const openedPaints: Uint8Array[] = [];
  const copiedImages: Uint8Array[] = [];
  const openedViews: string[] = [];
  const notices: Notice[] = [];
  const infos: string[] = [];
  const warnings: string[] = [];
  const savedFiles = new Map<string, Uint8Array>();
  const saveFolder = path.resolve('/downloads');
  const now = new Date(2026, 0, 12, 19, 57, 52);

  const hotkey: GlobalHotkey = {
    bind: (shortcut, onPress) => {
      if (!hotkeyAccepts) {
        boundShortcut = undefined;
        onHotkeyPress = undefined;
        return Promise.resolve(false);
      }
      boundShortcut = shortcut;
      onHotkeyPress = onPress;
      return Promise.resolve(true);
    },
    unbind: () => {
      boundShortcut = undefined;
      onHotkeyPress = undefined;
      return Promise.resolve();
    },
    close: () => {
      hotkeyClosed = true;
      boundShortcut = undefined;
      onHotkeyPress = undefined;
    },
  };

  const tool = new CaptureTool({
    settings: () => settings,
    hotkey,
    defaultShortcut: 'Ctrl+Í',
    openOverlay: (handlers) => {
      activeHandlers = handlers;
      return Promise.resolve({
        overlay: {
          startRecording: (rect) => {
            recordingStarted = rect;
          },
          requestStop: () => {
            stopRequestedCount += 1;
          },
          close: () => {
            overlayClosedCount += 1;
            activeHandlers = undefined;
          },
        },
        captureImage: (rect) =>
          Promise.resolve(
            new Uint8Array([
              rect.left,
              rect.top,
              rect.width & 0xff,
              rect.height & 0xff,
            ]),
          ),
      });
    },
    saveFolder: () => saveFolder,
    ensureFolder: () => Promise.resolve(),
    exists: (target) => Promise.resolve(savedFiles.has(target)),
    saveFile: (target, bytes) => {
      savedFiles.set(target, new Uint8Array(bytes));
      return Promise.resolve();
    },
    focusApp: () => {
      focusedCount += 1;
      return Promise.resolve();
    },
    openInPaint: (bytes) => {
      openedPaints.push(bytes);
      return Promise.resolve();
    },
    copyToClipboard: (bytes) => {
      copiedImages.push(bytes);
    },
    log: {
      info: (line) => {
        infos.push(line);
      },
      warn: (line) => {
        warnings.push(line);
      },
    },
    now: () => now,
  });

  tool.attach({
    notice: (notice) => {
      notices.push(notice);
    },
    openView: (file) => {
      openedViews.push(file);
      return Promise.resolve();
    },
  });

  return {
    tool,
    saveFolder,
    setSettings: (next: CaptureSettings) => {
      settings = next;
    },
    setHotkeyAccepts: (accepts: boolean) => {
      hotkeyAccepts = accepts;
    },
    pressHotkey: () => onHotkeyPress?.(),
    boundShortcut: () => boundShortcut,
    hotkeyClosed: () => hotkeyClosed,
    handlers: () => activeHandlers,
    overlayClosedCount: () => overlayClosedCount,
    recordingStarted: () => recordingStarted,
    stopRequestedCount: () => stopRequestedCount,
    focusedCount: () => focusedCount,
    openedPaints,
    copiedImages,
    openedViews,
    notices,
    infos,
    warnings,
    savedFiles,
  };
}
