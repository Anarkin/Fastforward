import * as path from 'node:path';
import {
  app,
  type BrowserWindow,
  dialog,
  ipcMain,
  nativeImage,
  screen,
} from 'electron';
import type { TaskbarBadge } from '../shell/main/taskbarBadge';
import type { Log } from '../lib/main/log';
import type { ToWebview } from '../shell/shared/protocol';
import { brand } from '../lib/shared/brand';
import { strings } from '../lib/shared/strings';
import type { Settings } from '../shell/main/settings';
import type { JsonFileStore } from '../shell/main/stateFile';
import type { Storage } from '../shell/main/storage';
import type { Connection, Shell } from '../shell/main/shell';
import type { DragEvent } from '../shell/main/dragEvents';
import { spareWindowIds } from '../shell/main/windows';
import { isAppPage, startsAppPage, windowPage } from './files';
import { cascaded } from './windowPlacement';
import { noOpeningSwitch } from '../shell/shared/opening';
import { showAgain } from './showAgain';
import { tellMaximized } from './maximized';
import { WindowDrag } from './windowDrag';
import { prepareWindowPixels, windowPixels } from './windowPixels';
import { reportFailedLoad } from './pageLoads';
import { createWindow, windowBackground } from './browserWindow';
import { isObject } from '../lib/main/json';
import {
  boundsKey,
  maximizedKey,
  placesKey,
  PlaceSaver,
  savedPlace,
  withPlaces,
  type Place,
  type SavedPlace,
} from './places';
import { reloadWhenGone } from './pageGone';
import type { QuitGuard } from './quitGuard';
import { TaskbarIds, taskbarBase, taskbarDetails } from './taskbarIds';
import { cellSteps, prepareCellSteps } from './cellSteps';
import { cellReportOf } from '../shell/shared/cellGrid';
import { holdWindowClose } from './windowClose';
import { FirstPaintGate } from './firstPaintGate';
import { WindowReloader } from './safeReload';
import type { Timer } from '../lib/main/timer';

const spareGraceMs = 200;
const spareFallbackMs = 2000;

const unrefTimer: Timer = (run, ms) => {
  const timeout = setTimeout(run, ms);
  timeout.unref();
  return () => clearTimeout(timeout);
};

interface OpenedWindow {
  readonly window: BrowserWindow;
  readonly place: () => Place;
  readonly showFirst: () => void;
  loading: Promise<void>;
  connection: Promise<Connection | undefined>;
  closing: boolean;
  responsive: boolean;
  confirming: boolean;
}

export interface AppWindowsDeps {
  readonly log: Log;
  readonly dist: string;
  readonly development: boolean;
  readonly storage: Storage;
  readonly state: JsonFileStore;
  readonly settings: () => Settings;
  readonly quitGuard: QuitGuard;
  readonly views: Promise<{ readonly shell: Shell }>;
  readonly asking: () => Shell | undefined;
}

function shownToAsk(window: BrowserWindow): void {
  if (window.isDestroyed()) {
    return;
  }
  if (window.getOpacity() < 1) {
    window.setOpacity(1);
  }
  window.setAlwaysOnTop(false);
  if (window.isMinimized()) {
    window.restore();
  }
  if (!window.isVisible()) {
    window.show();
  }
}

export class AppWindows {
  private readonly opened = new Map<string, OpenedWindow>();
  private readonly allClosedListeners: (() => void)[] = [];
  private focused: string | undefined;
  private frontToBack: string[] = [];
  private spare:
    { readonly id: string; readonly entry: OpenedWindow } | undefined;
  private readonly spareId: () => string;
  private readonly windowDrag: WindowDrag;
  private readonly pixelsReady: Promise<void>;
  private stepsReady: Promise<void> | undefined;
  private readonly firstPaint = new FirstPaintGate(
    spareGraceMs,
    spareFallbackMs,
    unrefTimer,
  );
  private readonly reloader = new WindowReloader(spareFallbackMs, unrefTimer);
  private cancelReloadSpare: (() => void) | undefined;
  private readonly taskbar: TaskbarIds;
  private readonly placeSaver: PlaceSaver;
  readonly everyWindow;

  constructor(private readonly deps: AppWindowsDeps) {
    this.pixelsReady = prepareWindowPixels(process.platform);
    this.taskbar = new TaskbarIds(taskbarBase(deps.development));
    this.placeSaver = new PlaceSaver((ids) => this.savePlaces(ids));
    this.spareId = spareWindowIds(deps.storage.layout);
    this.windowDrag = new WindowDrag({
      frontToBack: () => this.frontToBack,
      windowOf: (id) => this.opened.get(id)?.window,
      windowCount: () => this.opened.size,
      takeSpare: (source) => this.takeSpare(source),
      keepSpare: () => this.keepSpareWhenIdle(),
      close: (id) => this.close(id),
      moveContent: (window, x, y) => windowPixels().moveContent(window, x, y),
      asking: () => deps.asking(),
      platformSwitch: () => app.commandLine.getSwitchValue('ozone-platform'),
    });
    this.everyWindow = {
      isDestroyed: () => this.opened.size === 0,
      once: (_event: 'closed', listener: () => void) =>
        app.once('will-quit', listener),
      on: (_event: 'closed', listener: () => void) =>
        app.once('will-quit', listener),
      webContents: {
        reloadIgnoringCache: () => {
          this.reloadAll();
        },
      },
    };
  }

  focusedWindow(): BrowserWindow | undefined {
    return (
      (this.focused === undefined
        ? undefined
        : this.opened.get(this.focused)) ?? [...this.opened.values()].at(-1)
    )?.window;
  }

  syncFocus(asking: Pick<Shell, 'focus'>): void {
    if (this.focused !== undefined) {
      asking.focus(this.focused);
    }
  }

  listen(): void {
    const fromApp = (event: Electron.IpcMainEvent): OpenedWindow | undefined =>
      event.senderFrame !== null &&
      event.senderFrame === event.sender.mainFrame &&
      isAppPage(event.senderFrame.url)
        ? this.openedBy(event.sender)
        : undefined;
    ipcMain.on('message', (event, message: unknown) => {
      const entry = fromApp(event);
      if (
        entry !== undefined &&
        entry !== this.spare?.entry &&
        isObject(message) &&
        message.type === 'gpu' &&
        message.drawing === true
      ) {
        this.firstPaint.painted();
      }
      void entry?.connection.then((current) => current?.receive(message));
    });
    ipcMain.on(
      'dropFiles',
      (event, files: unknown, tool: unknown, message: unknown) => {
        void fromApp(event)?.connection.then((current) =>
          current?.dropped(files, tool, message),
        );
      },
    );
    ipcMain.on('cellGrid', (event, grid: unknown) => {
      const entry = fromApp(event);
      const checked = cellReportOf(grid);
      if (entry !== undefined) {
        this.stepsReady ??= prepareCellSteps(process.platform);
        void Promise.all([this.pixelsReady, this.stepsReady]).then(() => {
          if (!entry.window.isDestroyed()) {
            cellSteps().follow(entry.window, checked);
          }
        });
      }
    });
    ipcMain.on('showWindow', (event) => {
      fromApp(event)?.showFirst();
    });
    ipcMain.on('windowAction', (event, action: unknown) => {
      const entry = fromApp(event);
      if (entry === undefined || entry.window.isDestroyed()) {
        return;
      }
      if (action === 'minimize') {
        entry.window.minimize();
      } else if (action === 'maximize') {
        if (entry.window.isFullScreen()) {
          entry.window.setFullScreen(false);
        } else if (entry.window.isMaximized()) {
          entry.window.unmaximize();
        } else {
          entry.window.maximize();
        }
      } else if (action === 'close') {
        entry.window.close();
      }
    });
  }

  afterFirstPaint(): Promise<void> {
    return this.firstPaint.ready;
  }

  async openLaidOut(): Promise<void> {
    await this.pixelsReady;
    if (this.deps.quitGuard.quits) {
      return;
    }
    const { storage, state } = this.deps;
    const [firstWindow] = storage.layout.map((window, index) =>
      this.open(
        window.id,
        savedPlace((key) => state.get(key), window.id, index === 0),
      ),
    );
    const loading = (firstWindow?.loading ?? Promise.resolve()).catch(
      () => undefined,
    );
    if (firstWindow === undefined) {
      this.firstPaint.cancel();
    } else {
      void loading.then(() => this.firstPaint.loaded());
      void this.firstPaint.ready.then(() => this.keepSpareWhenIdle());
    }
    await loading;
  }

  sendToEvery(channel: string, message: unknown): void {
    for (const { window } of this.loaded()) {
      if (!window.isDestroyed()) {
        window.webContents.send(channel, message);
      }
    }
  }

  openNear(id: string, near: string | undefined): void {
    const from = near === undefined ? undefined : this.opened.get(near)?.window;
    const bounds =
      from === undefined || from.isDestroyed()
        ? undefined
        : cascaded(
            from.getNormalBounds(),
            screen.getDisplayMatching(from.getNormalBounds()).workArea,
          );
    this.open(id, { bounds, maximized: false });
    this.placeSaver.changed(id);
  }

  close(id: string): void {
    const entry = this.opened.get(id);
    if (entry !== undefined && !entry.window.isDestroyed()) {
      entry.closing = true;
      entry.window.close();
    }
  }

  show(id: string): void {
    const entry = this.opened.get(id);
    if (entry !== undefined) {
      showAgain(entry.window);
    }
  }

  dragged(window: string, event: DragEvent): void {
    this.windowDrag.dragged(window, event);
  }

  cancelDrag(): void {
    this.windowDrag.cancel(false);
  }

  cancelFirstPaint(): void {
    this.firstPaint.cancel();
    this.reloader.cancel();
    this.cancelReloadSpare?.();
    this.cancelReloadSpare = undefined;
  }

  badge(id: string, badge: TaskbarBadge | undefined): void {
    const window = this.opened.get(id)?.window;
    if (
      process.platform !== 'win32' ||
      window === undefined ||
      window.isDestroyed()
    ) {
      return;
    }
    const image =
      badge !== undefined && this.deps.settings().windows.taskbarButtonPerWindow
        ? nativeImage.createFromDataURL(badge.png)
        : undefined;
    if (image === undefined || badge === undefined || image.isEmpty()) {
      window.setOverlayIcon(null, '');
      return;
    }
    window.setOverlayIcon(image, badge.description);
  }

  onAllClosed(listener: () => void): void {
    this.allClosedListeners.push(listener);
  }

  regroup(): void {
    for (const [id, { window }] of this.opened) {
      this.grouped(id, window);
    }
  }

  updateBackground(): void {
    const color = windowBackground(this.deps.settings());
    for (const { window } of this.loaded()) {
      if (!window.isDestroyed()) {
        try {
          window.setBackgroundColor(color);
        } catch {}
      }
    }
  }

  private grouped(id: string, window: BrowserWindow): void {
    if (process.platform === 'win32' && !window.isDestroyed()) {
      window.setAppDetails(
        taskbarDetails(
          this.taskbar.of(
            id,
            this.deps.settings().windows.taskbarButtonPerWindow,
          ),
          {
            icon: path.join(this.deps.dist, 'icon.ico'),
            program: process.execPath,
            appPath: app.isPackaged ? undefined : app.getAppPath(),
            name: brand.name,
          },
        ),
      );
    }
  }

  private windowIds(): string[] {
    return this.deps.storage.layout.map((window) => window.id);
  }

  private savePlace(id: string): void {
    this.placeSaver.forget(id);
    this.savePlaces([id]);
  }

  private savePlaces(ids: readonly string[]): void {
    const { state } = this.deps;
    const saved = state.get(placesKey);
    const existing = isObject(saved) ? saved : {};
    const updates = new Map<string, Place>();
    for (const [id, entry] of this.opened) {
      if (
        !entry.window.isDestroyed() &&
        (ids.includes(id) || !(id in existing))
      ) {
        updates.set(id, entry.place());
      }
    }
    if (updates.size === 0) {
      return;
    }
    void state.update(placesKey, withPlaces(saved, updates, this.windowIds()));
    for (const key of [boundsKey, maximizedKey]) {
      if (state.get(key) !== undefined) {
        void state.update(key, undefined);
      }
    }
  }

  private open(id: string, saved: SavedPlace, kept = false): OpenedWindow {
    const { log, quitGuard, views } = this.deps;
    const { window, place, showFirst } = createWindow(
      saved,
      this.deps.settings(),
      !kept,
      this.deps.dist,
      this.deps.development,
      () => {
        if (this.opened.get(id) === entry) {
          this.placeSaver.changed(id);
        }
      },
    );
    const entry: OpenedWindow = {
      window,
      place,
      showFirst,
      loading: Promise.resolve(),
      connection: Promise.resolve(undefined),
      closing: false,
      responsive: true,
      confirming: false,
    };
    if (!kept) {
      this.opened.set(id, entry);
      this.frontToBack = [id, ...this.frontToBack];
      this.grouped(id, window);
    }
    window.on('focus', () => {
      this.focused = id;
      this.frontToBack = [
        id,
        ...this.frontToBack.filter((other) => other !== id),
      ];
      this.deps.asking()?.focus(id);
    });
    window.on('close', (event) => {
      if (this.opened.get(id) !== entry) {
        return;
      }
      const closing = quitGuard.closing(
        this.opened.size === 1,
        () => app.quit(),
        entry.closing,
      );
      if (closing === 'held') {
        entry.closing = false;
        event.preventDefault();
        const asked = quitGuard.askedWindow;
        shownToAsk(
          (asked === undefined ? undefined : this.opened.get(asked)?.window) ??
            window,
        );
        return;
      }
      if (closing === 'quits') {
        if (entry.closing) {
          this.deps.asking()?.discardWindow(id);
        }
        this.savePlace(id);
        return;
      }
      const asking = this.deps.asking();
      this.windowDrag.closing(id);
      if (
        holdWindowClose(
          {
            id,
            get closing() {
              return entry.closing;
            },
            get responsive() {
              return entry.responsive;
            },
            get confirming() {
              return entry.confirming;
            },
            set confirming(value: boolean) {
              entry.confirming = value;
            },
            isOpen: () =>
              !window.isDestroyed() &&
              this.opened.get(id) === entry &&
              !entry.closing,
            isLast: () =>
              this.opened.size === 1 && this.opened.get(id) === entry,
            show: () => shownToAsk(window),
            close: () => this.close(id),
          },
          asking,
          (options) =>
            dialog
              .showMessageBox(window, {
                type: 'question',
                title: options.title,
                message: options.message,
                ...(options.detail !== undefined && { detail: options.detail }),
                buttons: [...options.choices],
                defaultId: options.defaultId,
                cancelId: options.cancelId,
                noLink: true,
              })
              .then((result) => result.response),
        )
      ) {
        event.preventDefault();
        return;
      }
      if (asking === undefined) {
        void views.then(
          ({ shell: started }) => started.closeWindow(id),
          () => undefined,
        );
      } else {
        asking.closeWindow(id);
      }
      this.savePlace(id);
    });
    window.on('query-session-end', () => quitGuard.systemEnding());
    window.on('unresponsive', () => {
      entry.responsive = false;
      quitGuard.responsive(id, false);
    });
    window.on('responsive', () => {
      entry.responsive = true;
      quitGuard.responsive(id, true);
    });
    window.webContents.on('did-start-navigation', (details) => {
      if (window.isDestroyed()) {
        return;
      }
      if (startsAppPage(details)) {
        entry.responsive = true;
        quitGuard.responsive(id, true);
        if (quitGuard.askedWindow === id) {
          quitGuard.cancelled();
        }
        entry.connection = Promise.all([entry.connection, views]).then(
          ([previous, { shell: view }]) => {
            previous?.dispose();
            return view.connect(id, (message: ToWebview) => {
              if (!window.isDestroyed()) {
                window.webContents.send('message', message);
              }
            });
          },
        );
      }
    });
    const disconnect = () =>
      void entry.connection.then((current) => current?.dispose());
    reloadWhenGone(window, log, disconnect);
    tellMaximized(window, (maximized) => {
      if (!window.isDestroyed()) {
        window.webContents.send('maximized', maximized);
      }
    });
    window.on('closed', () => {
      this.deps.log.info(strings.log.windowClosed(id));
      quitGuard.forget(id);
      this.placeSaver.forget(id);
      this.taskbar.forget(id);
      disconnect();
      this.frontToBack = this.frontToBack.filter((other) => other !== id);
      if (this.spare?.entry === entry) {
        this.spare = undefined;
      }
      if (this.opened.get(id) === entry) {
        this.opened.delete(id);
      }
      if (this.focused === id) {
        this.focused = undefined;
      }
      this.windowDrag.forget(id);
      if (this.opened.size === 0) {
        this.firstPaint.cancel();
        this.reloader.cancel();
        this.cancelReloadSpare?.();
        this.cancelReloadSpare = undefined;
        this.spare?.entry.window.destroy();
        for (const listener of this.allClosedListeners) {
          listener();
        }
      }
    });
    entry.loading = window.loadURL(
      windowPage(
        !kept &&
          this.deps.settings().windows.openingAnimation &&
          !app.commandLine.hasSwitch(noOpeningSwitch),
      ),
    );
    void entry.loading.catch((error: unknown) => {
      reportFailedLoad(
        error,
        () => ({
          windowGone: window.isDestroyed(),
          quitting: this.deps.quitGuard.quits,
        }),
        (failed) => {
          log.error(strings.log.pageNotLoaded);
          log.error(failed);
        },
      );
    });
    return entry;
  }

  private reloadAll(): void {
    this.cancelReloadSpare?.();
    this.cancelReloadSpare = undefined;
    if (this.spare !== undefined) {
      const spare = this.spare.entry.window;
      this.spare = undefined;
      if (!spare.isDestroyed()) {
        spare.destroy();
      }
    }
    const openWindows = [...this.opened.values()].map(({ window }) => window);
    this.reloader.reloadAll(openWindows, () => {
      if (this.deps.quitGuard.quits || this.opened.size === 0) {
        return;
      }
      this.cancelReloadSpare?.();
      this.cancelReloadSpare = unrefTimer(() => {
        this.cancelReloadSpare = undefined;
        if (!this.reloader.busy()) {
          this.keepSpare();
        }
      }, spareGraceMs);
    });
  }

  private loaded(): OpenedWindow[] {
    return [
      ...this.opened.values(),
      ...(this.spare === undefined ? [] : [this.spare.entry]),
    ];
  }

  private openedBy(sender: Electron.WebContents): OpenedWindow | undefined {
    return this.loaded().find(
      ({ window }) => !window.isDestroyed() && window.webContents === sender,
    );
  }

  private keepSpareWhenIdle(): void {
    if (!this.reloader.busy() && this.cancelReloadSpare === undefined) {
      this.keepSpare();
    }
  }

  private keepSpare(): void {
    if (
      this.spare === undefined &&
      !this.deps.quitGuard.quits &&
      this.opened.size > 0
    ) {
      const id = this.spareId();
      this.spare = {
        id,
        entry: this.open(id, { bounds: undefined, maximized: false }, true),
      };
    }
  }

  private takeSpare(source: BrowserWindow): string | undefined {
    this.keepSpare();
    const taken = this.spare;
    if (taken === undefined) {
      return undefined;
    }
    this.spare = undefined;
    this.opened.set(taken.id, taken.entry);
    this.frontToBack = [taken.id, ...this.frontToBack];
    this.grouped(taken.id, taken.entry.window);
    void windowPixels().sizeLike(taken.entry.window, source);
    return taken.id;
  }
}
