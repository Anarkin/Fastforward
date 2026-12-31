import * as path from 'node:path';
import koffi from 'koffi';
import {
  app,
  BrowserWindow,
  ipcMain,
  screen,
  session,
  type IpcMainEvent,
  type Session,
  type WebContents,
} from 'electron';
import type { GlobalHotkey, GlobalHotkeyHub } from '../lib/main/globalHotkey';
import type { Log } from '../lib/main/log';
import { unpackedKoffi } from '../lib/main/unpacked';
import type { Box, Point, Size } from '../lib/shared/geometry';
import type { UserSettings } from '../shell/main/userSettings';
import {
  macSizerPlatform,
  type MacSizerPlatform,
} from '../tools/sizer/main/mac';
import {
  SizerTool,
  type PopupHandlers,
  type SizerOverlay,
  type SizerPlatform,
} from '../tools/sizer/main/tool';
import {
  windowsSizerPlatform,
  type WindowsSizerPlatform,
} from '../tools/sizer/main/windows';
import {
  pillWindowBounds,
  popupWindowBounds,
} from '../tools/sizer/shared/geometry';
import {
  sizerToHostDecoder,
  type HostToSizer,
  type SizerPillUpdate,
  type SizerPopupInit,
} from '../tools/sizer/shared/protocol';
import { serveStaticApp } from './appProtocol';
import type { AppWindows } from './appWindows';
import { isSizerOverlayPage, sizerOverlayPage } from './files';
import { globalHotkeyHub } from './globalHotkeys';
import { windowPixels } from './windowPixels';

const ipcChannel = 'sizerMessage';
const initialPopupSize: Size = { width: 320, height: 320 };
const initialPillSize: Size = { width: 260, height: 40 };

interface OverlayEntry {
  readonly window: BrowserWindow;
  readonly ready: Promise<boolean>;
}

function nativeHandleKey(window: BrowserWindow): string | undefined {
  if (window.isDestroyed()) {
    return undefined;
  }
  const ptr: unknown = koffi.decode(window.getNativeWindowHandle(), 'void *');
  const address = koffi.address(ptr);
  return address === 0n ? undefined : address.toString();
}

function physicalRectToDip(box: Box, fallbackScale: number): Box {
  const rect = screen.screenToDipRect(null, {
    x: Math.round(box.left),
    y: Math.round(box.top),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
  });
  if (rect.width > 0 && rect.height > 0) {
    return {
      left: rect.x,
      top: rect.y,
      width: rect.width,
      height: rect.height,
    };
  }
  const scale = fallbackScale > 0 ? fallbackScale : 1;
  return {
    left: Math.round(box.left / scale),
    top: Math.round(box.top / scale),
    width: Math.max(1, Math.round(box.width / scale)),
    height: Math.max(1, Math.round(box.height / scale)),
  };
}

function displayForDipBox(box: Box): {
  readonly workArea: Box;
  readonly scaleFactor: number;
} {
  const display = screen.getDisplayMatching({
    x: Math.round(box.left),
    y: Math.round(box.top),
    width: Math.max(1, Math.round(box.width)),
    height: Math.max(1, Math.round(box.height)),
  });
  return {
    workArea: {
      left: display.workArea.x,
      top: display.workArea.y,
      width: display.workArea.width,
      height: display.workArea.height,
    },
    scaleFactor: display.scaleFactor,
  };
}

function defaultHotkeyFor(
  platform: NodeJS.Platform,
  dist: string,
): GlobalHotkey | undefined {
  return globalHotkeyHub(platform, dist)?.slot();
}

export interface SizerSystem {
  readonly isTrustedAccessibilityClient: (prompt: boolean) => boolean;
}

export function sizerToolOf({
  log,
  dist,
  userSettings,
  windows,
  system,
  hotkey,
  hotkeyHub,
  platform = process.platform,
  hotkeyFor = defaultHotkeyFor,
}: {
  readonly log: Log;
  readonly dist: string;
  readonly userSettings: UserSettings;
  readonly windows: AppWindows;
  readonly system: SizerSystem;
  readonly hotkey?: GlobalHotkey;
  readonly hotkeyHub?: GlobalHotkeyHub;
  readonly platform?: NodeJS.Platform;
  readonly hotkeyFor?: (
    platform: NodeJS.Platform,
    dist: string,
  ) => GlobalHotkey | undefined;
}): SizerTool {
  const supported = platform === 'win32' || platform === 'darwin';
  let overlaySession: Session | undefined;
  let ipcListening = false;
  let shuttingDown = false;
  let popupEntry: OverlayEntry | undefined;
  let pillEntry: OverlayEntry | undefined;
  let popupHandlers: PopupHandlers | undefined;
  let popupAnchor: Point = { x: 0, y: 0 };
  let popupWorkArea: Box = { left: 0, top: 0, width: 1280, height: 720 };
  let popupMeasured: Size = initialPopupSize;
  let popupSeq = 0;
  let pillAnchorBox: Box = { left: 0, top: 0, width: 800, height: 600 };
  let pillWorkArea: Box = { left: 0, top: 0, width: 1280, height: 720 };
  let pillMeasured: Size = initialPillSize;
  let pillVisible = false;
  let pillSeq = 0;

  const readyResolvers = new WeakMap<WebContents, () => void>();

  let winPlatform: WindowsSizerPlatform | undefined;
  let macPlatform: MacSizerPlatform | undefined;

  const syncExcludedHandles = (): void => {
    if (winPlatform === undefined) {
      return;
    }
    const handles: string[] = [];
    for (const entry of [popupEntry, pillEntry]) {
      if (entry !== undefined && !entry.window.isDestroyed()) {
        const key = nativeHandleKey(entry.window);
        if (key !== undefined) {
          handles.push(key);
        }
      }
    }
    winPlatform.setExcludedHandles(handles);
  };

  const isOwnOverlay = (pid: number, box: Box): boolean => {
    if (pid !== process.pid) {
      return false;
    }
    for (const entry of [popupEntry, pillEntry]) {
      if (entry === undefined || entry.window.isDestroyed()) {
        continue;
      }
      const bounds = entry.window.getBounds();
      if (
        Math.abs(bounds.x - box.left) <= 4 &&
        Math.abs(bounds.y - box.top) <= 4 &&
        Math.abs(bounds.width - box.width) <= 4 &&
        Math.abs(bounds.height - box.height) <= 4
      ) {
        return true;
      }
    }
    return false;
  };

  let sizerPlatform: SizerPlatform | undefined;
  if (platform === 'win32') {
    winPlatform = windowsSizerPlatform({
      folder: dist,
      koffiFile: unpackedKoffi(),
      physicalToDipBox: physicalRectToDip,
    });
    sizerPlatform = winPlatform;
  } else if (platform === 'darwin') {
    macPlatform = macSizerPlatform({
      displayForBox: displayForDipBox,
      isOwnOverlay,
      hasPermission: () => system.isTrustedAccessibilityClient(false),
      requestPermission: () => system.isTrustedAccessibilityClient(true),
    });
    sizerPlatform = macPlatform;
  }

  const sendTo = (
    entry: OverlayEntry | undefined,
    message: HostToSizer,
  ): void => {
    if (entry !== undefined && !entry.window.isDestroyed()) {
      entry.window.webContents.send(ipcChannel, message);
    }
  };

  const onIpc = (event: IpcMainEvent, raw: unknown): void => {
    if (
      event.senderFrame === null ||
      event.senderFrame !== event.sender.mainFrame ||
      !isSizerOverlayPage(event.senderFrame.url)
    ) {
      return;
    }
    const message = sizerToHostDecoder.decode(raw);
    if (message === undefined) {
      return;
    }
    if (message.type === 'ready') {
      readyResolvers.get(event.sender)?.();
      readyResolvers.delete(event.sender);
      return;
    }
    if (
      popupEntry !== undefined &&
      !popupEntry.window.isDestroyed() &&
      event.sender === popupEntry.window.webContents
    ) {
      if (message.type === 'choose') {
        popupHandlers?.onChoose(message.index);
      } else if (message.type === 'setUnit') {
        popupHandlers?.onChangeUnit(message.unit);
      } else if (message.type === 'cancel') {
        popupHandlers?.onCancel(true);
      } else if (message.type === 'measured') {
        popupMeasured = { width: message.width, height: message.height };
        if (popupHandlers !== undefined) {
          void windowPixels().placeBox(
            popupEntry.window,
            popupWindowBounds(popupAnchor, popupMeasured, popupWorkArea),
          );
        }
      }
      return;
    }
    if (
      pillEntry !== undefined &&
      !pillEntry.window.isDestroyed() &&
      event.sender === pillEntry.window.webContents &&
      message.type === 'measured'
    ) {
      pillMeasured = { width: message.width, height: message.height };
      if (pillVisible) {
        void windowPixels().placeBox(
          pillEntry.window,
          pillWindowBounds(pillAnchorBox, pillMeasured, pillWorkArea),
        );
      }
    }
  };

  const ensureSession = (): Session => {
    if (!ipcListening) {
      ipcListening = true;
      ipcMain.on(ipcChannel, onIpc);
    }
    if (overlaySession !== undefined) {
      return overlaySession;
    }
    const created = session.fromPartition('sizer', { cache: false });
    serveStaticApp(dist, () => userSettings.settings, created.protocol);
    created.setPermissionRequestHandler((_contents, _permission, answer) =>
      answer(false),
    );
    created.setPermissionCheckHandler(() => false);
    created.on('will-download', (event) => event.preventDefault());
    overlaySession = created;
    return created;
  };

  const createOverlayWindow = (kind: 'popup' | 'pill'): OverlayEntry => {
    const partition = ensureSession();
    const isPopup = kind === 'popup';
    const initial = isPopup ? initialPopupSize : initialPillSize;
    const win = new BrowserWindow({
      width: initial.width,
      height: initial.height,
      frame: false,
      thickFrame: false,
      transparent: true,
      show: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      focusable: isPopup,
      skipTaskbar: true,
      hasShadow: false,
      alwaysOnTop: true,
      backgroundColor: '#00000000',
      webPreferences: {
        session: partition,
        preload: path.join(dist, 'sizerPreload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        spellcheck: false,
        backgroundThrottling: false,
      },
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    if (!isPopup) {
      win.setIgnoreMouseEvents(true);
    }
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event) => {
      if (!isSizerOverlayPage(event.url)) {
        event.preventDefault();
      }
    });
    win.webContents.on('will-redirect', (event) => {
      if (!isSizerOverlayPage(event.url)) {
        event.preventDefault();
      }
    });
    if (isPopup) {
      win.on('blur', () => {
        if (popupHandlers !== undefined) {
          popupHandlers.onCancel(false);
        }
      });
    }
    const readyGate = Promise.withResolvers<boolean>();
    readyResolvers.set(win.webContents, () => readyGate.resolve(true));
    win.webContents.on('render-process-gone', () => win.destroy());
    win.on('closed', () => {
      readyGate.resolve(false);
      if (popupEntry?.window === win) {
        const handlers = popupHandlers;
        popupEntry = undefined;
        popupHandlers = undefined;
        handlers?.onCancel(false);
      }
      if (pillEntry?.window === win) {
        pillEntry = undefined;
        pillVisible = false;
      }
      syncExcludedHandles();
    });
    const loaded = win.loadURL(sizerOverlayPage).then(
      () =>
        readyGate.promise.then((ok) => {
          if (ok && !win.isDestroyed()) {
            return true;
          }
          if (!win.isDestroyed()) {
            win.destroy();
          }
          return false;
        }),
      () => {
        if (!win.isDestroyed()) {
          win.destroy();
        }
        return false;
      },
    );
    const entry: OverlayEntry = { window: win, ready: loaded };
    if (isPopup) {
      popupEntry = entry;
    } else {
      pillEntry = entry;
    }
    syncExcludedHandles();
    return entry;
  };

  const takePopup = (): OverlayEntry =>
    popupEntry !== undefined && !popupEntry.window.isDestroyed()
      ? popupEntry
      : createOverlayWindow('popup');

  const takePill = (): OverlayEntry =>
    pillEntry !== undefined && !pillEntry.window.isDestroyed()
      ? pillEntry
      : createOverlayWindow('pill');

  const hidePopup = (): void => {
    popupSeq += 1;
    popupHandlers = undefined;
    if (popupEntry !== undefined && !popupEntry.window.isDestroyed()) {
      sendTo(popupEntry, { type: 'hide' });
      popupEntry.window.hide();
    }
  };

  const hidePill = (): void => {
    pillSeq += 1;
    pillVisible = false;
    if (pillEntry !== undefined && !pillEntry.window.isDestroyed()) {
      sendTo(pillEntry, { type: 'hide' });
      pillEntry.window.hide();
    }
  };

  const destroyOverlays = (): void => {
    popupSeq += 1;
    popupHandlers = undefined;
    pillVisible = false;
    pillSeq += 1;
    for (const entry of [popupEntry, pillEntry]) {
      if (entry !== undefined && !entry.window.isDestroyed()) {
        entry.window.destroy();
      }
    }
    popupEntry = undefined;
    pillEntry = undefined;
  };

  const overlay: SizerOverlay | undefined = supported
    ? {
        showPopup: async (data: SizerPopupInit, handlers: PopupHandlers) => {
          if (shuttingDown) {
            return false;
          }
          const cursor = screen.getCursorScreenPoint();
          const display = screen.getDisplayNearestPoint(cursor);
          popupAnchor = cursor;
          popupWorkArea = {
            left: display.workArea.x,
            top: display.workArea.y,
            width: display.workArea.width,
            height: display.workArea.height,
          };
          const seq = ++popupSeq;
          const entry = takePopup();
          const ready = await entry.ready;
          if (
            !ready ||
            shuttingDown ||
            seq !== popupSeq ||
            entry.window.isDestroyed()
          ) {
            return false;
          }
          await windowPixels().placeBox(
            entry.window,
            popupWindowBounds(popupAnchor, popupMeasured, popupWorkArea),
          );
          if (shuttingDown || seq !== popupSeq || entry.window.isDestroyed()) {
            return false;
          }
          popupHandlers = handlers;
          sendTo(entry, { type: 'popup', data });
          entry.window.setAlwaysOnTop(true, 'screen-saver');
          if (platform === 'darwin') {
            app.focus({ steal: true });
          }
          entry.window.show();
          entry.window.focus();
          return true;
        },
        updatePopup: (data: SizerPopupInit) => {
          if (
            shuttingDown ||
            popupHandlers === undefined ||
            popupEntry === undefined ||
            popupEntry.window.isDestroyed()
          ) {
            return;
          }
          sendTo(popupEntry, { type: 'popup', data });
        },
        hidePopup,
        showPill: (data: SizerPillUpdate, anchorBox: Box, workArea: Box) => {
          if (shuttingDown) {
            return;
          }
          pillAnchorBox = anchorBox;
          pillWorkArea = workArea;
          const seq = ++pillSeq;
          const entry = takePill();
          const showNow = (ready: boolean): void => {
            if (
              !ready ||
              shuttingDown ||
              seq !== pillSeq ||
              entry.window.isDestroyed()
            ) {
              return;
            }
            pillVisible = true;
            sendTo(entry, { type: 'pill', data });
            void windowPixels().placeBox(
              entry.window,
              pillWindowBounds(pillAnchorBox, pillMeasured, pillWorkArea),
            );
            if (!entry.window.isVisible()) {
              entry.window.setAlwaysOnTop(true, 'screen-saver');
              entry.window.showInactive();
            }
          };
          void entry.ready.then(showNow);
        },
        hidePill,
        close: destroyOverlays,
      }
    : undefined;

  const tool = new SizerTool({
    settings: () => userSettings.settings.tools.sizer,
    saveUnit: (unit) => userSettings.setIn('sizer', 'unit', unit),
    hotkey: supported
      ? (hotkey ?? hotkeyHub?.slot() ?? hotkeyFor(platform, dist))
      : undefined,
    defaultShortcut: userSettings.defaults.tools.sizer.shortcut,
    platform: sizerPlatform,
    overlay,
    onReloadSettings: destroyOverlays,
    onQuit: () => {
      shuttingDown = true;
      if (ipcListening) {
        ipcListening = false;
        ipcMain.off(ipcChannel, onIpc);
      }
      destroyOverlays();
      winPlatform?.close();
      macPlatform?.close();
    },
    log,
  });

  windows.onAllClosed(() => {
    shuttingDown = true;
    destroyOverlays();
  });

  return tool;
}
