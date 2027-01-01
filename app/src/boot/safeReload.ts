import type { Timer } from '../lib/main/timer';

interface ReloadableWebContents {
  isLoadingMainFrame(): boolean;
  reloadIgnoringCache(): void;
  on(event: 'did-finish-load' | 'destroyed', listener: () => void): unknown;
  on(
    event: 'did-fail-load',
    listener: (
      event: unknown,
      errorCode: number,
      errorDescription: string,
      validatedURL: string,
      isMainFrame: boolean,
    ) => void,
  ): unknown;
  off(event: 'did-finish-load' | 'destroyed', listener: () => void): unknown;
  off(
    event: 'did-fail-load',
    listener: (
      event: unknown,
      errorCode: number,
      errorDescription: string,
      validatedURL: string,
      isMainFrame: boolean,
    ) => void,
  ): unknown;
}

export interface ReloadableWindow {
  isDestroyed(): boolean;
  readonly webContents: ReloadableWebContents;
}

export class WindowReloader {
  private readonly active = new Set<ReloadableWindow>();
  private readonly pending = new Set<ReloadableWindow>();
  private readonly listeners = new Map<ReloadableWindow, () => void>();
  private onAllIdle: (() => void) | undefined;
  private cancelFallback: (() => void) | undefined;
  private starting = false;

  constructor(
    private readonly fallbackMs: number,
    private readonly timer: Timer,
  ) {}

  busy(): boolean {
    return this.active.size > 0;
  }

  reloadAll(windows: readonly ReloadableWindow[], onIdle: () => void): void {
    this.onAllIdle = onIdle;
    this.cancelFallback?.();
    this.cancelFallback = undefined;
    this.starting = true;
    try {
      for (const window of new Set(windows)) {
        this.reload(window);
      }
    } finally {
      this.starting = false;
    }
    if (this.active.size === 0) {
      this.fireIdle();
      return;
    }
    this.armFallback();
  }

  cancel(): void {
    this.onAllIdle = undefined;
    this.cancelFallback?.();
    this.cancelFallback = undefined;
    for (const cleanup of this.listeners.values()) {
      cleanup();
    }
    this.listeners.clear();
    this.pending.clear();
    this.active.clear();
  }

  private armFallback(): void {
    this.cancelFallback?.();
    this.cancelFallback = this.timer(() => {
      this.cancelFallback = undefined;
      for (const window of this.active) {
        if (window.isDestroyed()) {
          this.release(window);
          continue;
        }
        if (this.pending.has(window)) {
          if (!window.webContents.isLoadingMainFrame()) {
            this.pending.delete(window);
            window.webContents.reloadIgnoringCache();
          }
          continue;
        }
        this.release(window);
      }
      if (this.active.size === 0) {
        this.fireIdle();
        return;
      }
      this.armFallback();
    }, this.fallbackMs);
  }

  private release(window: ReloadableWindow): void {
    this.listeners.get(window)?.();
    this.pending.delete(window);
    this.active.delete(window);
  }

  private reload(window: ReloadableWindow): void {
    if (window.isDestroyed()) {
      return;
    }
    if (this.active.has(window) || window.webContents.isLoadingMainFrame()) {
      this.active.add(window);
      this.pending.add(window);
      this.watch(window);
      return;
    }
    this.active.add(window);
    this.watch(window);
    window.webContents.reloadIgnoringCache();
  }

  private watch(window: ReloadableWindow): void {
    if (this.listeners.has(window)) {
      return;
    }
    const { webContents } = window;
    const cleanup = () => {
      this.listeners.delete(window);
      if (!window.isDestroyed()) {
        webContents.off('did-finish-load', onLoaded);
        webContents.off('did-fail-load', onFailLoad);
        webContents.off('destroyed', onDestroyed);
      }
    };
    const onDestroyed = () => {
      this.release(window);
      if (!this.starting && this.active.size === 0) {
        this.fireIdle();
      }
    };
    const onLoaded = () => {
      if (window.isDestroyed()) {
        onDestroyed();
        return;
      }
      if (this.pending.delete(window)) {
        this.armFallback();
        webContents.reloadIgnoringCache();
        return;
      }
      this.release(window);
      if (!this.starting && this.active.size === 0) {
        this.fireIdle();
      }
    };
    const onFailLoad = (
      _event: unknown,
      _errorCode: number,
      _errorDescription: string,
      _validatedURL: string,
      isMainFrame: boolean,
    ) => {
      if (isMainFrame) {
        onLoaded();
      }
    };
    this.listeners.set(window, cleanup);
    webContents.on('did-finish-load', onLoaded);
    webContents.on('did-fail-load', onFailLoad);
    webContents.on('destroyed', onDestroyed);
  }

  private fireIdle(): void {
    this.cancelFallback?.();
    this.cancelFallback = undefined;
    const callback = this.onAllIdle;
    this.onAllIdle = undefined;
    callback?.();
  }
}
