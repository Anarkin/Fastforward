import koffi from 'koffi';
import { type BrowserWindow, screen } from 'electron';
import { copiesPixels, pixelsToSize, type WindowPixels } from './windowPixels';
import { structOnce } from '../lib/main/koffiTypes';
import { called } from '../lib/main/nativeCalls';

const keepSize = 0x0001;
const keepPlace = 0x0002;
const keepOrder = 0x0004;
const keepActivation = 0x0010;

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

function handleOf(window: BrowserWindow): unknown {
  return koffi.decode(window.getNativeWindowHandle(), 'void *');
}

export function windowsPixels(byElectron: WindowPixels): WindowPixels {
  const user32 = koffi.load('user32.dll');
  structOnce('WindowsPixelsRect', {
    left: 'int32_t',
    top: 'int32_t',
    right: 'int32_t',
    bottom: 'int32_t',
  });
  structOnce('WindowsPixelsPoint', { x: 'int32_t', y: 'int32_t' });
  const windowRect = user32.func(
    'int GetWindowRect(void *window, _Out_ WindowsPixelsRect *rect)',
  );
  const clientRect = user32.func(
    'int GetClientRect(void *window, _Out_ WindowsPixelsRect *rect)',
  );
  const clientToScreen = user32.func(
    'int ClientToScreen(void *window, _Inout_ WindowsPixelsPoint *point)',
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
          if (window.isMaximized() || window.isFullScreen()) {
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
        if (window.isMaximized() || window.isFullScreen()) {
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
        if (window.isMaximized() || window.isFullScreen()) {
          return;
        }
        for (let tried = 0; tried < sizingTries; tried++) {
          if (window.isDestroyed()) {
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
  };
}
