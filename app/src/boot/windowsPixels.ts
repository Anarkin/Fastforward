import koffi from 'koffi';
import { type BrowserWindow, screen } from 'electron';
import type { Box } from '../lib/shared/geometry';
import { copiesPixels, pixelsToSize, type WindowPixels } from './windowPixels';
import { structOnce } from '../lib/main/koffiTypes';
import { called } from '../lib/main/nativeCalls';

const keepSize = 0x0001;
const keepPlace = 0x0002;
const keepOrder = 0x0004;
const keepActivation = 0x0010;
const monitorDefaultToNearest = 2;

const sizingTries = 4;

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Move {
  x: number;
  y: number;
  readonly done: Promise<void>;
}

interface Placement {
  box: Box;
  readonly done: Promise<void>;
}

function handleOf(window: BrowserWindow): unknown {
  return koffi.decode(window.getNativeWindowHandle(), 'void *');
}

function skipping(window: BrowserWindow): boolean {
  return (
    window.isDestroyed() ||
    window.isMinimized() ||
    window.isMaximized() ||
    window.isFullScreen()
  );
}

export function windowsPixels(byElectron: WindowPixels): WindowPixels {
  const user32 = koffi.load('user32.dll');
  const rectStruct = structOnce('WindowsPixelsRect', {
    left: 'int32_t',
    top: 'int32_t',
    right: 'int32_t',
    bottom: 'int32_t',
  });
  const pointStruct = structOnce('WindowsPixelsPoint', {
    x: 'int32_t',
    y: 'int32_t',
  });
  const monitorInfoStruct = structOnce('WindowsPixelsMonitorInfo', {
    cbSize: 'uint32_t',
    rcMonitor: rectStruct,
    rcWork: rectStruct,
    dwFlags: 'uint32_t',
  });
  const monitorInfoSize = koffi.sizeof(monitorInfoStruct);
  const windowRect = user32.func(
    'int GetWindowRect(void *window, _Out_ WindowsPixelsRect *rect)',
  );
  const clientRect = user32.func(
    'int GetClientRect(void *window, _Out_ WindowsPixelsRect *rect)',
  );
  const clientToScreen = user32.func(
    'int ClientToScreen(void *window, _Inout_ WindowsPixelsPoint *point)',
  );
  const monitorFromPoint = user32.func(
    `void *MonitorFromPoint(${pointStruct.name} point, uint32_t flags)`,
  );
  const getMonitorInfo = user32.func(
    `int GetMonitorInfoW(void *monitor, _Inout_ ${monitorInfoStruct.name} *info)`,
  );
  const setWindowPos = user32.func(
    'int SetWindowPos(void *window, void *after, int x, int y, int width, int height, uint32_t flags)',
  );
  const rectOf = (handle: unknown): Rect | undefined => {
    const rect = { left: 0, top: 0, right: 0, bottom: 0 };
    return Number(windowRect(handle, rect)) !== 0 ? rect : undefined;
  };
  const turns = new WeakMap<BrowserWindow, Promise<void>>();
  const inTurn = (
    window: BrowserWindow,
    run: (handle: unknown) => Promise<void> | undefined,
  ): Promise<void> => {
    const next = (turns.get(window) ?? Promise.resolve()).then(() =>
      window.isDestroyed() ? undefined : run(handleOf(window)),
    );
    turns.set(
      window,
      next.catch(() => undefined),
    );
    return next;
  };
  const placed = (
    handle: unknown,
    x: number,
    y: number,
    width: number,
    height: number,
    flags: number,
  ): Promise<void> =>
    called(setWindowPos, handle, null, x, y, width, height, flags).then(
      () => undefined,
    );
  const moves = new WeakMap<BrowserWindow, Move>();
  const placements = new WeakMap<BrowserWindow, Placement>();
  return {
    moveContent: (window, x, y) => {
      const waiting = moves.get(window);
      if (waiting !== undefined) {
        waiting.x = x;
        waiting.y = y;
        return waiting.done;
      }
      const move: Move = {
        x,
        y,
        done: inTurn(window, (handle) => {
          moves.delete(window);
          if (skipping(window)) {
            return undefined;
          }
          const outer = rectOf(handle);
          const client = { x: 0, y: 0 };
          if (
            outer === undefined ||
            Number(clientToScreen(handle, client)) === 0
          ) {
            return undefined;
          }
          const at = screen.dipToScreenPoint({ x: move.x, y: move.y });
          return placed(
            handle,
            at.x - (client.x - outer.left),
            at.y - (client.y - outer.top),
            0,
            0,
            keepSize | keepOrder | keepActivation,
          );
        }),
      };
      moves.set(window, move);
      return move.done;
    },
    sizeLike: (window, source) =>
      inTurn(window, (handle) => {
        if (source.isDestroyed()) {
          return undefined;
        }
        const from = rectOf(handleOf(source));
        const current = source.getBounds();
        if (
          from === undefined ||
          !copiesPixels({
            maximized: source.isMaximized(),
            fullScreen: source.isFullScreen(),
            current,
            normal: source.getNormalBounds(),
            sourceScale: screen.getDisplayMatching(current).scaleFactor,
            windowScale: screen.getDisplayMatching(window.getBounds())
              .scaleFactor,
          })
        ) {
          return byElectron.sizeLike(window, source);
        }
        return placed(
          handle,
          0,
          0,
          from.right - from.left,
          from.bottom - from.top,
          keepPlace | keepOrder | keepActivation,
        );
      }),
    sizeClientTo: (window, pixels) =>
      inTurn(window, (handle) => {
        if (skipping(window)) {
          return undefined;
        }
        const outer = rectOf(handle);
        const client = { left: 0, top: 0, right: 0, bottom: 0 };
        if (outer === undefined || Number(clientRect(handle, client)) === 0) {
          return undefined;
        }
        return placed(
          handle,
          0,
          0,
          outer.right - outer.left - client.right + pixels.width,
          outer.bottom - outer.top - client.bottom + pixels.height,
          keepPlace | keepOrder | keepActivation,
        );
      }),
    sizeTo: (window, size) =>
      inTurn(window, async (handle) => {
        for (let tried = 0; tried < sizingTries; tried++) {
          if (skipping(window)) {
            return;
          }
          const seen = window.getBounds();
          const outer = rectOf(handle);
          if (
            outer === undefined ||
            (seen.width === size.width && seen.height === size.height)
          ) {
            return;
          }
          const pixels = pixelsToSize(
            {
              width: outer.right - outer.left,
              height: outer.bottom - outer.top,
            },
            seen,
            size,
            tried === 0 ? screen.getDisplayMatching(seen).scaleFactor : 1,
          );
          await placed(
            handle,
            0,
            0,
            pixels.width,
            pixels.height,
            keepPlace | keepOrder | keepActivation,
          );
        }
      }),
    coverDisplay: async (window, display) => {
      if (!window.isDestroyed()) {
        window.setMinimumSize(1, 1);
        window.setMaximumSize(100_000, 100_000);
      }
      const center = screen.dipToScreenPoint({
        x: display.bounds.x + Math.floor(display.bounds.width / 2),
        y: display.bounds.y + Math.floor(display.bounds.height / 2),
      });
      const monitor: unknown = monitorFromPoint(
        center,
        monitorDefaultToNearest,
      );
      const info = {
        cbSize: monitorInfoSize,
        rcMonitor: { left: 0, top: 0, right: 0, bottom: 0 },
        rcWork: { left: 0, top: 0, right: 0, bottom: 0 },
        dwFlags: 0,
      };
      if (monitor === null || Number(getMonitorInfo(monitor, info)) === 0) {
        return byElectron.coverDisplay(window, display);
      }
      const box: Box = {
        left: info.rcMonitor.left,
        top: info.rcMonitor.top,
        width: Math.max(1, info.rcMonitor.right - info.rcMonitor.left),
        height: Math.max(1, info.rcMonitor.bottom - info.rcMonitor.top),
      };
      await inTurn(window, async (handle) => {
        for (let tried = 0; tried < sizingTries; tried++) {
          if (window.isDestroyed()) {
            return;
          }
          await placed(
            handle,
            box.left,
            box.top,
            box.width,
            box.height,
            keepOrder | keepActivation,
          );
          const outer = rectOf(handle);
          if (
            outer !== undefined &&
            outer.left === box.left &&
            outer.top === box.top &&
            outer.right - outer.left === box.width &&
            outer.bottom - outer.top === box.height
          ) {
            return;
          }
        }
      });
      return box;
    },
    placeBox: (window, box) => {
      const waiting = placements.get(window);
      if (waiting !== undefined) {
        waiting.box = box;
        return waiting.done;
      }
      const placement: Placement = {
        box,
        done: inTurn(window, async (handle) => {
          placements.delete(window);
          if (window.isDestroyed()) {
            return;
          }
          window.setMinimumSize(1, 1);
          window.setMaximumSize(100_000, 100_000);
          for (let tried = 0; tried < sizingTries; tried++) {
            if (window.isDestroyed()) {
              return;
            }
            const target = placement.box;
            const physical = screen.dipToScreenRect(null, {
              x: Math.round(target.left),
              y: Math.round(target.top),
              width: Math.max(1, Math.round(target.width)),
              height: Math.max(1, Math.round(target.height)),
            });
            const width = Math.max(1, physical.width);
            const height = Math.max(1, physical.height);
            await placed(
              handle,
              physical.x,
              physical.y,
              width,
              height,
              keepOrder | keepActivation,
            );
            if (placements.get(window) !== undefined) {
              return;
            }
            const outer = rectOf(handle);
            if (
              outer !== undefined &&
              outer.left === physical.x &&
              outer.top === physical.y &&
              outer.right - outer.left === width &&
              outer.bottom - outer.top === height
            ) {
              return;
            }
          }
        }),
      };
      placements.set(window, placement);
      return placement.done;
    },
    clientScreenBox: (window) => {
      if (window.isDestroyed()) {
        return undefined;
      }
      const handle = handleOf(window);
      const client = { left: 0, top: 0, right: 0, bottom: 0 };
      const origin = { x: 0, y: 0 };
      if (
        Number(clientRect(handle, client)) === 0 ||
        Number(clientToScreen(handle, origin)) === 0
      ) {
        return byElectron.clientScreenBox(window);
      }
      return {
        left: origin.x,
        top: origin.y,
        width: Math.max(1, client.right - client.left),
        height: Math.max(1, client.bottom - client.top),
      };
    },
  };
}
