import * as path from 'node:path';
import {
  app,
  BrowserWindow,
  desktopCapturer,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  session,
  type Display,
  type IpcMainEvent,
  type Session,
  type WebContents,
} from 'electron';
import { saveFile, type ReplaceFile } from '../lib/main/fileSaving';
import type { Log } from '../lib/main/log';
import { unpackedKoffi } from '../lib/main/unpacked';
import { strings } from '../lib/shared/strings';
import type { Box } from '../lib/shared/geometry';
import type { UserSettings } from '../shell/main/userSettings';
import { electronHotkey } from '../tools/capture/main/electronHotkey';
import {
  CaptureTool,
  type OpenedOverlay,
  type OverlayHandlers,
} from '../tools/capture/main/tool';
import {
  windowsHotkey,
  type GlobalHotkey,
} from '../tools/capture/main/windowsHotkey';
import { mappedPhysicalCrop } from '../tools/capture/shared/geometry';
import {
  overlayToHostDecoder,
  type HostToOverlay,
} from '../tools/capture/shared/protocol';
import type { PaintTool } from '../tools/paint/main/tool';
import { serveStaticApp } from './appProtocol';
import type { AppWindows } from './appWindows';
import { captureOverlayPage, isCaptureOverlayPage } from './files';
import { writeClipboardImage } from './clipboardImage';
import type { QuitGuard } from './quitGuard';
import { showAgain } from './showAgain';
import { userSaveFolder } from './userSaveFolder';
import { windowPixels } from './windowPixels';
import { windowsScreenCapture } from './windowsScreenCrop';

const ipcChannel = 'captureMessage';
const shutterFinishMs = 530;

function defaultHotkeyFor(
  platform: NodeJS.Platform,
  dist: string,
): GlobalHotkey | undefined {
  if (platform === 'win32') {
    return windowsHotkey(dist, unpackedKoffi());
  }
  return electronHotkey(globalShortcut, platform);
}

interface ReusableOverlay {
  readonly window: BrowserWindow;
  readonly excludedFromCapture: boolean;
  readonly ready: Promise<void>;
}

interface ShutteringOverlay {
  readonly window: BrowserWindow;
  readonly excludedFromCapture: boolean;
  readonly canReuse: boolean;
  readonly timer: ReturnType<typeof setTimeout>;
  readonly done: () => void;
}

function matchingScreenSource(
  sources: readonly Electron.DesktopCapturerSource[],
  display: Display,
): Electron.DesktopCapturerSource | undefined {
  const byId = sources.find((each) => each.display_id === String(display.id));
  if (byId !== undefined) {
    return byId;
  }
  if (sources.length === 1) {
    return sources[0];
  }
  const displays = screen.getAllDisplays();
  const index = displays.findIndex((each) => each.id === display.id);
  if (index >= 0 && sources.length === displays.length) {
    return sources[index];
  }
  return undefined;
}

export function captureToolOf({
  log,
  dist,
  userSettings,
  windows,
  paintTool,
  quitGuard,
  platform = process.platform,
  hotkeyFor = defaultHotkeyFor,
}: {
  readonly log: Log;
  readonly dist: string;
  readonly userSettings: UserSettings;
  readonly windows: AppWindows;
  readonly paintTool: Pick<PaintTool, 'openCapture'>;
  readonly quitGuard: QuitGuard;
  readonly platform?: NodeJS.Platform;
  readonly hotkeyFor?: (
    platform: NodeJS.Platform,
    dist: string,
  ) => GlobalHotkey | undefined;
}): CaptureTool {
  let replaceFile: Promise<ReplaceFile> | undefined;
  const replaceOnWindows = (): Promise<ReplaceFile> => {
    replaceFile ??= import('./windowsReplaceFile')
      .then(({ windowsReplaceFile }) => windowsReplaceFile())
      .catch((error: unknown) => {
        replaceFile = undefined;
        throw error;
      });
    return replaceFile;
  };

  let overlaySession: Session | undefined;
  let idleOverlay: ReusableOverlay | undefined;
  let shutteringOverlay: ShutteringOverlay | undefined;
  let shuttingDown = false;
  const overlays = new Set<BrowserWindow>();
  let activeOverlay:
    | {
        readonly window: BrowserWindow;
        readonly display: Display;
        readonly handlers: OverlayHandlers;
        mediaGranted: boolean;
        recording: boolean;
      }
    | undefined;

  const readyResolvers = new WeakMap<WebContents, () => void>();

  const isActiveOverlayContents = (contents: WebContents | null): boolean =>
    contents !== null &&
    activeOverlay !== undefined &&
    !activeOverlay.window.isDestroyed() &&
    activeOverlay.window.webContents === contents;

  const onIpc = (event: IpcMainEvent, raw: unknown): void => {
    if (
      event.senderFrame === null ||
      event.senderFrame !== event.sender.mainFrame ||
      !isCaptureOverlayPage(event.senderFrame.url)
    ) {
      return;
    }
    const message = overlayToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    if (message.type === 'ready') {
      readyResolvers.get(event.sender)?.();
      readyResolvers.delete(event.sender);
      return;
    }
    const current = activeOverlay;
    if (
      current === undefined ||
      current.window.isDestroyed() ||
      event.sender !== current.window.webContents
    ) {
      return;
    }
    switch (message.type) {
      case 'chooseImage':
        current.handlers.onChooseImage(
          message.target,
          message.rect,
          message.viewport,
        );
        return;
      case 'startVideo':
        current.handlers.onStartVideo(message.rect);
        return;
      case 'videoChunk':
        current.handlers.onVideoChunk(message.bytes);
        return;
      case 'videoDone':
        current.handlers.onVideoDone(message.extension);
        return;
      case 'videoFailed':
        current.handlers.onVideoFailed(message.reason);
        return;
      case 'cancel':
        current.handlers.onCancel();
        return;
      default:
        return message satisfies never;
    }
  };

  let ipcListening = false;
  const ensureOverlaySession = (): Session => {
    if (!ipcListening) {
      ipcListening = true;
      ipcMain.on(ipcChannel, onIpc);
    }
    if (overlaySession !== undefined) {
      return overlaySession;
    }
    const created = session.fromPartition('capture', { cache: false });
    serveStaticApp(dist, () => userSettings.settings, created.protocol);
    created.setPermissionRequestHandler((contents, permission, answer) => {
      answer(
        (permission === 'media' || permission === 'display-capture') &&
          isActiveOverlayContents(contents),
      );
    });
    created.setPermissionCheckHandler(
      (contents, permission) =>
        (permission === 'media' || permission === 'display-capture') &&
        isActiveOverlayContents(contents),
    );
    created.on('will-download', (event) => event.preventDefault());
    created.setDisplayMediaRequestHandler((request, callback) => {
      const current = activeOverlay;
      if (
        current === undefined ||
        current.window.isDestroyed() ||
        request.frame !== current.window.webContents.mainFrame
      ) {
        callback({});
        return;
      }
      void desktopCapturer
        .getSources({
          types: ['screen'],
          thumbnailSize: { width: 0, height: 0 },
        })
        .then(
          (sources) => {
            if (activeOverlay !== current || current.window.isDestroyed()) {
              callback({});
              return;
            }
            const matched = matchingScreenSource(sources, current.display);
            if (matched === undefined) {
              callback({});
              return;
            }
            current.mediaGranted = true;
            callback({ video: matched });
          },
          () => callback({}),
        );
    });
    overlaySession = created;
    return created;
  };

  const createOverlayWindow = (display: Display): ReusableOverlay => {
    const partition = ensureOverlaySession();
    const overlay = new BrowserWindow({
      x: display.bounds.x,
      y: display.bounds.y,
      width: display.bounds.width,
      height: display.bounds.height,
      frame: false,
      thickFrame: false,
      transparent: true,
      show: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      enableLargerThanScreen: true,
      backgroundColor: '#00000000',
      ...(platform === 'win32' && { opacity: 254 / 255 }),
      webPreferences: {
        session: partition,
        preload: path.join(dist, 'capturePreload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    overlays.add(overlay);
    overlay.on('close', (event) => {
      if (shuttingDown) {
        return;
      }
      if (
        ((activeOverlay?.window === overlay && activeOverlay.recording) ||
          idleOverlay?.window === overlay) &&
        quitGuard.closing(false, () => app.quit()) === 'held'
      ) {
        event.preventDefault();
        const asked = quitGuard.askedWindow;
        if (asked !== undefined) {
          windows.show(asked);
        }
      }
    });
    const excludedFromCapture =
      platform === 'win32'
        ? windowsScreenCapture().excludeWindow(overlay)
        : false;
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    overlay.webContents.on('will-navigate', (event) => {
      if (!isCaptureOverlayPage(event.url)) {
        event.preventDefault();
      }
    });
    overlay.webContents.on('will-redirect', (event) => {
      if (!isCaptureOverlayPage(event.url)) {
        event.preventDefault();
      }
    });

    const readyGate = Promise.withResolvers<void>();
    readyResolvers.set(overlay.webContents, () => readyGate.resolve());
    overlay.webContents.on('render-process-gone', () => overlay.destroy());

    overlay.on('closed', () => {
      readyGate.resolve();
      overlays.delete(overlay);
      if (idleOverlay?.window === overlay) {
        idleOverlay = undefined;
      }
      if (shutteringOverlay?.window === overlay) {
        const existing = shutteringOverlay;
        shutteringOverlay = undefined;
        clearTimeout(existing.timer);
        existing.done();
      }
      if (activeOverlay?.window === overlay) {
        const closedHandlers = activeOverlay.handlers;
        activeOverlay = undefined;
        closedHandlers.onClosed();
      }
    });

    const loaded = overlay
      .loadURL(captureOverlayPage)
      .then(() => readyGate.promise);
    return { window: overlay, excludedFromCapture, ready: loaded };
  };

  const clearShutteringOverlay = (destroyWindow: boolean): void => {
    const existing = shutteringOverlay;
    shutteringOverlay = undefined;
    if (existing !== undefined) {
      clearTimeout(existing.timer);
      existing.done();
      if (destroyWindow && !existing.window.isDestroyed()) {
        existing.window.destroy();
      }
    }
  };

  const takeOverlayWindow = (display: Display): ReusableOverlay => {
    if (shutteringOverlay !== undefined) {
      const existing = shutteringOverlay;
      shutteringOverlay = undefined;
      clearTimeout(existing.timer);
      existing.done();
      if (!existing.window.isDestroyed()) {
        if (existing.canReuse) {
          existing.window.hide();
          existing.window.webContents.send(ipcChannel, { type: 'reset' });
          return {
            window: existing.window,
            excludedFromCapture: existing.excludedFromCapture,
            ready: Promise.resolve(),
          };
        }
        existing.window.destroy();
      }
    }
    if (idleOverlay !== undefined && !idleOverlay.window.isDestroyed()) {
      const taken = idleOverlay;
      idleOverlay = undefined;
      return taken;
    }
    idleOverlay = undefined;
    return createOverlayWindow(display);
  };

  const destroyIdleOverlay = (): void => {
    clearShutteringOverlay(true);
    const existing = idleOverlay;
    idleOverlay = undefined;
    if (existing !== undefined && !existing.window.isDestroyed()) {
      existing.window.destroy();
    }
  };

  const openOverlay = async (
    handlers: OverlayHandlers,
  ): Promise<OpenedOverlay> => {
    if (shuttingDown) {
      throw new Error(strings.capture.overlayClosed);
    }
    const cursor = screen.getCursorScreenPoint();
    const display = screen.getDisplayNearestPoint(cursor);
    const entry = takeOverlayWindow(display);
    const { window: overlay } = entry;

    let monitorScreen: Box;
    try {
      const [, covered] = await Promise.all([
        entry.ready,
        windowPixels().coverDisplay(overlay, display),
      ]);
      monitorScreen = covered;
    } catch (error) {
      if (!overlay.isDestroyed()) {
        overlay.destroy();
      }
      throw error;
    }

    if (shuttingDown || overlay.isDestroyed()) {
      if (!overlay.isDestroyed()) {
        overlay.destroy();
      }
      throw new Error(strings.capture.overlayClosed);
    }

    const active = {
      window: overlay,
      display,
      handlers,
      mediaGranted: false,
      recording: false,
    };
    activeOverlay = active;
    let finished = false;

    const sendToOverlay = (message: HostToOverlay): void => {
      if (!overlay.isDestroyed()) {
        overlay.webContents.send(ipcChannel, message);
      }
    };

    overlay.setIgnoreMouseEvents(false);
    overlay.setFocusable(true);
    overlay.setSkipTaskbar(true);
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.show();
    overlay.focus();

    const clientScreen =
      windowPixels().clientScreenBox(overlay) ?? monitorScreen;
    const cssWidth = Math.max(
      1,
      Math.round(clientScreen.width / display.scaleFactor),
    );
    const cssHeight = Math.max(
      1,
      Math.round(clientScreen.height / display.scaleFactor),
    );

    sendToOverlay({
      type: 'init',
      width: cssWidth,
      height: cssHeight,
      scaleFactor: display.scaleFactor,
      physicalWidth: monitorScreen.width,
      physicalHeight: monitorScreen.height,
      clientScreen,
      monitorScreen,
    });

    const recycleOrDestroy = (canReuse: boolean): void => {
      if (overlay.isDestroyed()) {
        return;
      }
      if (
        canReuse &&
        !shuttingDown &&
        !quitGuard.quits &&
        idleOverlay === undefined
      ) {
        overlay.hide();
        overlay.setIgnoreMouseEvents(false);
        overlay.setFocusable(true);
        overlay.setSkipTaskbar(true);
        sendToOverlay({ type: 'reset' });
        idleOverlay = {
          window: overlay,
          excludedFromCapture: entry.excludedFromCapture,
          ready: Promise.resolve(),
        };
      } else {
        overlay.destroy();
      }
    };

    const captureCroppedPng = async (
      rect: Box,
      viewport: { readonly width: number; readonly height: number },
    ): Promise<{
      readonly png: Uint8Array;
      readonly width: number;
      readonly height: number;
      readonly method: 'gdi' | 'desktopCapturer';
      readonly captureMs: number;
      readonly startedAt: number;
    }> => {
      const startedAt = performance.now();
      const liveClient =
        windowPixels().clientScreenBox(overlay) ?? clientScreen;
      if (!entry.excludedFromCapture && !overlay.isDestroyed()) {
        overlay.hide();
        await new Promise<void>((resolve) => {
          setTimeout(resolve, 20);
        });
      }
      if (platform === 'win32') {
        const physicalCrop = mappedPhysicalCrop(
          rect,
          viewport,
          liveClient,
          monitorScreen,
          { width: monitorScreen.width, height: monitorScreen.height },
        );
        const cropped = windowsScreenCapture().cropScreen({
          left: monitorScreen.left + physicalCrop.x,
          top: monitorScreen.top + physicalCrop.y,
          width: physicalCrop.width,
          height: physicalCrop.height,
        });
        if (cropped !== undefined) {
          const image = nativeImage.createFromBitmap(cropped.bitmap, {
            width: cropped.width,
            height: cropped.height,
          });
          if (!image.isEmpty()) {
            const captureMs = Math.round(performance.now() - startedAt);
            return {
              png: image.toPNG(),
              width: cropped.width,
              height: cropped.height,
              method: 'gdi',
              captureMs,
              startedAt,
            };
          }
        }
      }
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: monitorScreen.width,
          height: monitorScreen.height,
        },
      });
      const matched = matchingScreenSource(sources, display);
      if (matched === undefined || matched.thumbnail.isEmpty()) {
        throw new Error(strings.capture.noScreenSource);
      }
      const snapshot = matched.thumbnail;
      const crop = mappedPhysicalCrop(
        rect,
        viewport,
        liveClient,
        monitorScreen,
        snapshot.getSize(),
      );
      const cropped = snapshot.crop(crop);
      const captureMs = Math.round(performance.now() - startedAt);
      return {
        png: cropped.toPNG(),
        width: crop.width,
        height: crop.height,
        method: 'desktopCapturer',
        captureMs,
        startedAt,
      };
    };

    return {
      overlay: {
        beginCapturing: () => {
          if (!overlay.isDestroyed()) {
            overlay.setIgnoreMouseEvents(true);
            overlay.setFocusable(false);
          }
        },
        playShutter: () => {
          if (finished) {
            return Promise.resolve();
          }
          finished = true;
          if (activeOverlay?.window === overlay) {
            activeOverlay = undefined;
          }
          if (overlay.isDestroyed()) {
            return Promise.resolve();
          }
          if (shuttingDown || quitGuard.quits) {
            overlay.destroy();
            return Promise.resolve();
          }
          clearShutteringOverlay(true);
          overlay.setIgnoreMouseEvents(true);
          overlay.setFocusable(false);
          sendToOverlay({ type: 'shutter' });
          if (!overlay.isVisible()) {
            overlay.showInactive();
          }
          const doneGate = Promise.withResolvers<void>();
          const canReuse = !active.recording && !active.mediaGranted;
          const timer = setTimeout(() => {
            if (shutteringOverlay?.window === overlay) {
              shutteringOverlay = undefined;
            }
            recycleOrDestroy(canReuse);
            doneGate.resolve();
          }, shutterFinishMs);
          timer.unref?.();
          shutteringOverlay = {
            window: overlay,
            excludedFromCapture: entry.excludedFromCapture,
            canReuse,
            timer,
            done: doneGate.resolve,
          };
          return doneGate.promise;
        },
        startRecording: () => {
          active.recording = true;
          if (!overlay.isDestroyed()) {
            overlay.setIgnoreMouseEvents(true);
            overlay.setFocusable(false);
          }
        },
        requestStop: () => {
          sendToOverlay({ type: 'stopVideo' });
        },
        close: () => {
          if (finished) {
            return;
          }
          finished = true;
          if (activeOverlay?.window === overlay) {
            activeOverlay = undefined;
          }
          recycleOrDestroy(!active.recording && !active.mediaGranted);
        },
      },
      captureImage: async (rect, viewport) => {
        const result = await captureCroppedPng(rect, viewport);
        log.info(
          strings.log.capturedImage(
            result.width,
            result.height,
            result.method,
            result.captureMs,
            Math.round(performance.now() - result.startedAt),
          ),
        );
        return result.png;
      },
      captureToClipboard: async (rect, viewport) => {
        const result = await captureCroppedPng(rect, viewport);
        await writeClipboardImage(result.png, { trustedPng: true });
        log.info(
          strings.log.capturedImage(
            result.width,
            result.height,
            result.method,
            result.captureMs,
            Math.round(performance.now() - result.startedAt),
          ),
        );
      },
    };
  };

  const destroyAllOverlays = (): void => {
    destroyIdleOverlay();
    const open = Array.from(overlays);
    overlays.clear();
    for (const win of open) {
      if (!win.isDestroyed()) {
        win.destroy();
      }
    }
  };

  const shutdownAll = (): void => {
    shuttingDown = true;
    destroyIdleOverlay();
    tool.endOverlays(destroyAllOverlays);
  };

  const tool = new CaptureTool({
    settings: () => userSettings.settings.tools.capture,
    hotkey: hotkeyFor(platform, dist),
    defaultShortcut: userSettings.defaults.tools.capture.shortcut,
    onReloadSettings: destroyIdleOverlay,
    onQuit: () => {
      shuttingDown = true;
      if (ipcListening) {
        ipcListening = false;
        ipcMain.off(ipcChannel, onIpc);
      }
      destroyAllOverlays();
    },
    openOverlay,
    saveFolder: () => userSaveFolder(userSettings),
    otherFolders: () => {
      const folders: string[] = [];
      for (const name of ['downloads', 'temp'] as const) {
        try {
          folders.push(app.getPath(name));
        } catch {}
      }
      return folders;
    },
    saveFile: async (file, bytes) =>
      saveFile(
        file,
        bytes,
        platform === 'win32' ? { replaceFile: await replaceOnWindows() } : {},
      ),
    focusApp: async () => {
      if (shuttingDown || quitGuard.quits) {
        return;
      }
      let win = windows.focusedWindow();
      if (win === undefined) {
        await windows.openLaidOut();
        win = windows.focusedWindow();
      }
      if (win !== undefined) {
        showAgain(win);
      }
      if (platform === 'darwin') {
        app.focus({ steal: true });
      }
    },
    openInPaint: (bytes) => {
      if (shuttingDown || quitGuard.quits) {
        return Promise.resolve();
      }
      return paintTool.openCapture(bytes);
    },
    copyToClipboard: (bytes) =>
      writeClipboardImage(bytes, { trustedPng: true }),
    log,
  });

  windows.onAllClosed(shutdownAll);
  return tool;
}
