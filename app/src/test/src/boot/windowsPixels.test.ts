import * as assert from 'node:assert';
import { beforeEach, suite, test, vi } from 'vitest';
import { BrowserWindow } from 'electron';

const setWindowPosCalls: unknown[][] = [];
let windowMinimized = false;
let onSetWindowPos: (() => void) | undefined;

vi.mock('electron', () => ({
  BrowserWindow: class {
    isDestroyed = () => false;
    isMaximized = () => false;
    isFullScreen = () => false;
    isMinimized = () => windowMinimized;
    getNativeWindowHandle = () => Buffer.alloc(8);
    getBounds = () => ({ x: 0, y: 0, width: 800, height: 600 });
    getNormalBounds = () => ({ x: 0, y: 0, width: 800, height: 600 });
  },
  screen: {
    dipToScreenPoint: (point: { x: number; y: number }) => point,
    getDisplayMatching: () => ({ scaleFactor: 1 }),
  },
}));

vi.mock('koffi', () => {
  const asyncFn = Object.assign(
    (...args: unknown[]) => {
      setWindowPosCalls.push(args);
      return 1;
    },
    {
      async: (...args: unknown[]) => {
        const callback = args.pop();
        setWindowPosCalls.push(args);
        onSetWindowPos?.();
        if (typeof callback === 'function') {
          queueMicrotask(() => {
            callback(null, 1);
          });
        }
      },
    },
  );
  return {
    default: {
      decode: () => 1234,
      struct: (name: string) => ({ name }),
      sizeof: () => 40,
      load: () => ({
        func: (signature: string) => {
          if (signature.includes('SetWindowPos')) {
            return asyncFn;
          }
          if (signature.includes('GetWindowRect')) {
            return (
              _handle: unknown,
              rect: {
                left: number;
                top: number;
                right: number;
                bottom: number;
              },
            ) => {
              rect.left = -32000;
              rect.top = -32000;
              rect.right = -31840;
              rect.bottom = -31972;
              return 1;
            };
          }
          if (signature.includes('GetClientRect')) {
            return (
              _handle: unknown,
              rect: {
                left: number;
                top: number;
                right: number;
                bottom: number;
              },
            ) => {
              rect.left = 0;
              rect.top = 0;
              rect.right = 0;
              rect.bottom = 0;
              return 1;
            };
          }
          if (signature.includes('ClientToScreen')) {
            return (_handle: unknown, point: { x: number; y: number }) => {
              point.x = -32000;
              point.y = -32000;
              return 1;
            };
          }
          return () => 1;
        },
      }),
    },
  };
});

import { windowsPixels } from '../../../boot/windowsPixels';
import type { WindowPixels } from '../../../boot/windowPixels';

const fallback: WindowPixels = {
  moveContent: () => Promise.resolve(),
  sizeLike: () => Promise.resolve(),
  sizeClientTo: () => Promise.resolve(),
  sizeTo: () => Promise.resolve(),
  coverDisplay: () => Promise.resolve({ left: 0, top: 0, width: 1, height: 1 }),
  placeBox: () => Promise.resolve(),
  clientScreenBox: () => undefined,
};

suite('Windows pixel window sizing', () => {
  beforeEach(() => {
    setWindowPosCalls.length = 0;
    windowMinimized = false;
    onSetWindowPos = undefined;
  });

  test('calls SetWindowPos on a normal window and skips it when minimized before or during retries', async () => {
    const pixels = windowsPixels(fallback);
    const window = new BrowserWindow();

    await pixels.moveContent(window, 100, 100);
    await pixels.sizeClientTo(window, { width: 900, height: 700 });
    assert.strictEqual(setWindowPosCalls.length, 2);

    setWindowPosCalls.length = 0;
    windowMinimized = true;
    await pixels.moveContent(window, 100, 100);
    await pixels.sizeClientTo(window, { width: 900, height: 700 });
    await pixels.sizeTo(window, { width: 900, height: 700 });
    assert.strictEqual(setWindowPosCalls.length, 0);

    windowMinimized = false;
    const resizing = pixels.sizeTo(window, { width: 900, height: 700 });
    windowMinimized = true;
    await resizing;
    assert.strictEqual(setWindowPosCalls.length, 0);

    windowMinimized = false;
    onSetWindowPos = () => {
      windowMinimized = true;
    };
    await pixels.sizeTo(window, { width: 900, height: 700 });
    assert.strictEqual(setWindowPosCalls.length, 1);
  });
});
