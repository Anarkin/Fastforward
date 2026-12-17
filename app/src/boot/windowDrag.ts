import type { BrowserWindow } from 'electron';
import type { Shell } from '../shell/main/shell';
import type { DragEvent, Strip } from '../shell/main/dragEvents';
import { showAgain } from './showAgain';
import type { Bounds } from './windowPlacement';
import {
  TabDrag,
  tearsOffTabs,
  type DragHost,
  type DragWindow,
} from './tabDrag';

const revealDelay = 1000;
const emptyBounds: Bounds = { x: 0, y: 0, width: 0, height: 0 };

export type DraggedWindow = Pick<
  BrowserWindow,
  | 'isDestroyed'
  | 'getBounds'
  | 'getContentBounds'
  | 'isVisible'
  | 'isMinimized'
  | 'getOpacity'
  | 'setOpacity'
  | 'showInactive'
  | 'setAlwaysOnTop'
  | 'restore'
  | 'focus'
>;

export interface WindowDragHost<Window extends DraggedWindow> {
  frontToBack(): readonly string[];
  windowOf(id: string): Window | undefined;
  windowCount(): number;
  takeSpare(source: Window): string | undefined;
  keepSpare(): void;
  close(id: string): void;
  moveContent(window: Window, x: number, y: number): Promise<void>;
  asking(): Pick<Shell, 'tearOff' | 'visit' | 'moveTab'> | undefined;
  readonly platformSwitch?: () => string;
}

export class WindowDrag<Window extends DraggedWindow = BrowserWindow> {
  private readonly strips = new Map<string, Strip>();
  private readonly moved = new Map<string, Promise<void>>();
  private readonly shownAs = new Map<string, number>();
  private drag: TabDrag | undefined;
  private readonly dragHost: DragHost;

  constructor(private readonly host: WindowDragHost<Window>) {
    this.dragHost = {
      windows: () =>
        host.frontToBack().flatMap((id) => this.dragWindowOf(id) ?? []),
      tearOff: (tab, from) => {
        const source = host.windowOf(from);
        const asking = host.asking();
        if (source === undefined || asking === undefined) {
          return undefined;
        }
        const taken = host.takeSpare(source);
        if (taken === undefined) {
          return undefined;
        }
        void asking.tearOff(tab, taken);
        return this.dragWindowOf(taken);
      },
      visit: (window, visit) => host.asking()?.visit(window, visit),
      move: (tab, into, index) => void host.asking()?.moveTab(tab, into, index),
      close: (window) => host.close(window),
      soon: (run) => {
        setTimeout(run, revealDelay);
      },
      focus: (window) => {
        const shown = host.windowOf(window);
        if (shown !== undefined && !shown.isDestroyed()) {
          this.shownNext(window);
          shown.setAlwaysOnTop(false);
          shown.setOpacity(1);
          showAgain(shown);
        }
      },
    };
  }

  dragged(window: string, event: DragEvent): void {
    switch (event.kind) {
      case 'strip':
        this.strips.set(window, event.strip);
        this.drag?.stripped(window);
        return;
      case 'start': {
        const source = this.dragWindowOf(window);
        if (
          this.drag === undefined &&
          source !== undefined &&
          tearsOffTabs(
            process.platform,
            process.env,
            this.host.platformSwitch?.() ?? '',
          ) &&
          (!event.alone || this.host.windowCount() > 1)
        ) {
          this.drag = TabDrag.start(this.dragHost, source, event);
        }
        return;
      }
      case 'move':
        if (this.drag?.source.id === window) {
          this.drag.move(event.at);
        }
        return;
      case 'index':
        this.drag?.index(window, event.index);
        return;
      case 'drop':
      case 'cancel': {
        const ended = this.drag;
        if (ended?.source.id !== window) {
          return;
        }
        this.drag = undefined;
        if (event.kind === 'drop') {
          ended.drop();
        } else {
          ended.cancel();
        }
        this.host.keepSpare();
      }
    }
  }

  cancel(refillSpare = true): void {
    const active = this.drag;
    if (active === undefined) {
      return;
    }
    this.drag = undefined;
    active.cancel();
    if (refillSpare && this.host.windowCount() > 0) {
      this.host.keepSpare();
    }
  }

  closing(id: string): void {
    const active = this.drag;
    if (
      active === undefined ||
      id === active.source.id ||
      !active.involves(id)
    ) {
      return;
    }
    this.drag = undefined;
    active.forget(id);
    if (this.host.windowCount() > 0) {
      this.host.keepSpare();
    }
  }

  forget(id: string): void {
    this.strips.delete(id);
    this.moved.delete(id);
    this.shownAs.delete(id);
    const active = this.drag;
    if (active === undefined || !active.involves(id)) {
      return;
    }
    this.drag = undefined;
    active.forget(id);
    if (this.host.windowCount() > 0) {
      this.host.keepSpare();
    }
  }

  private shownNext(id: string): number {
    const turn = (this.shownAs.get(id) ?? 0) + 1;
    this.shownAs.set(id, turn);
    return turn;
  }

  private dragWindowOf(id: string): DragWindow | undefined {
    const window = this.host.windowOf(id);
    if (window === undefined || window.isDestroyed()) {
      return undefined;
    }
    let lastBounds: Bounds | undefined;
    let lastContentBounds: Bounds | undefined;
    return {
      id,
      bounds: () => {
        if (!window.isDestroyed()) {
          lastBounds = window.getBounds();
        }
        return lastBounds ?? emptyBounds;
      },
      contentBounds: () => {
        if (!window.isDestroyed()) {
          lastContentBounds = window.getContentBounds();
        }
        return lastContentBounds ?? emptyBounds;
      },
      strip: () => this.strips.get(id),
      shown: () =>
        !window.isDestroyed() &&
        window.isVisible() &&
        !window.isMinimized() &&
        window.getOpacity() > 0,
      moveContentTo: (x, y) => {
        if (!window.isDestroyed()) {
          this.moved.set(
            id,
            this.host.moveContent(window, x, y).catch(() => undefined),
          );
        }
      },
      veil: () => {
        if (window.isDestroyed()) {
          return;
        }
        this.shownNext(id);
        window.setOpacity(0);
        if (!window.isVisible()) {
          window.showInactive();
        }
        window.setAlwaysOnTop(true);
      },
      hide: (hidden) => {
        if (window.isDestroyed()) {
          return;
        }
        const turn = this.shownNext(id);
        if (hidden) {
          window.setOpacity(0);
          return;
        }
        void (this.moved.get(id) ?? Promise.resolve()).then(() => {
          if (window.isDestroyed() || this.shownAs.get(id) !== turn) {
            return;
          }
          window.setOpacity(1);
          if (!window.isVisible()) {
            window.showInactive();
          }
          window.setAlwaysOnTop(true);
        });
      },
    };
  }
}
