import koffi from 'koffi';
import type { BrowserWindow } from 'electron';
import type { Box } from '../lib/shared/geometry';

export const wdaExcludeFromCapture = 0x00000011;

const srcCopyCaptureBlt = 0x40cc0020;
const maxCapturePixels = 64_000_000;
const bitmapInfoHeaderSize = 40;
const dibRgbColors = 0;

export interface WindowsScreenGdi {
  readonly getWindowDisplayAffinity: (
    handle: unknown,
    affinity: number[],
  ) => number;
  readonly getDc: (hwnd: unknown) => unknown;
  readonly releaseDc: (hwnd: unknown, hdc: unknown) => number;
  readonly createCompatibleDc: (hdc: unknown) => unknown;
  readonly deleteDc: (hdc: unknown) => number;
  readonly createCompatibleBitmap: (
    hdc: unknown,
    width: number,
    height: number,
  ) => unknown;
  readonly selectObject: (hdc: unknown, obj: unknown) => unknown;
  readonly deleteObject: (obj: unknown) => number;
  readonly bitBlt: (
    dst: unknown,
    dx: number,
    dy: number,
    width: number,
    height: number,
    src: unknown,
    sx: number,
    sy: number,
    rop: number,
  ) => number;
  readonly getDiBits: (
    hdc: unknown,
    hbmp: unknown,
    start: number,
    lines: number,
    bits: Buffer,
    bmi: Buffer,
    usage: number,
  ) => number;
}

interface CroppedBitmap {
  readonly bitmap: Buffer;
  readonly width: number;
  readonly height: number;
}

type CaptureWindow = Pick<
  BrowserWindow,
  'isDestroyed' | 'getNativeWindowHandle'
>;

export interface WindowsScreenCapture {
  readonly isHandleExcluded: (handle: unknown) => boolean;
  readonly isWindowExcluded: (window: CaptureWindow) => boolean;
  readonly cropScreen: (box: Box) => CroppedBitmap | undefined;
}

function handleOf(window: CaptureWindow): unknown {
  return koffi.decode(window.getNativeWindowHandle(), 'void *');
}

function makeBitmapInfoHeader(width: number, height: number): Buffer {
  const header = Buffer.alloc(bitmapInfoHeaderSize);
  header.writeUInt32LE(bitmapInfoHeaderSize, 0);
  header.writeInt32LE(width, 4);
  header.writeInt32LE(-height, 8);
  header.writeUInt16LE(1, 12);
  header.writeUInt16LE(32, 14);
  return header;
}

function fillOpaqueAlpha(buffer: Buffer, pixelCount: number): void {
  const pixels = new Uint32Array(buffer.buffer, buffer.byteOffset, pixelCount);
  for (let i = 0; i < pixels.length; i += 1) {
    pixels[i] = (pixels[i] | 0xff000000) >>> 0;
  }
}

export function windowsScreenCaptureWith(
  api: WindowsScreenGdi,
): WindowsScreenCapture {
  const isHandleExcluded = (handle: unknown): boolean => {
    try {
      const affinity = [0];
      return (
        api.getWindowDisplayAffinity(handle, affinity) !== 0 &&
        affinity[0] === wdaExcludeFromCapture
      );
    } catch {
      return false;
    }
  };
  return {
    isHandleExcluded,
    isWindowExcluded: (window) => {
      try {
        return !window.isDestroyed() && isHandleExcluded(handleOf(window));
      } catch {
        return false;
      }
    },
    cropScreen: (box) => {
      const width = Math.floor(box.width);
      const height = Math.floor(box.height);
      const left = Math.round(box.left);
      const top = Math.round(box.top);
      if (
        !Number.isFinite(left) ||
        !Number.isFinite(top) ||
        !Number.isFinite(width) ||
        !Number.isFinite(height) ||
        width < 1 ||
        height < 1 ||
        width * height > maxCapturePixels
      ) {
        return undefined;
      }
      const screenDc = api.getDc(null);
      if (screenDc === null || screenDc === undefined) {
        return undefined;
      }
      let memDc: unknown = null;
      let bitmapHandle: unknown = null;
      let previousObj: unknown = null;
      try {
        memDc = api.createCompatibleDc(screenDc);
        if (memDc === null || memDc === undefined) {
          return undefined;
        }
        bitmapHandle = api.createCompatibleBitmap(screenDc, width, height);
        if (bitmapHandle === null || bitmapHandle === undefined) {
          return undefined;
        }
        previousObj = api.selectObject(memDc, bitmapHandle);
        if (previousObj === null || previousObj === undefined) {
          return undefined;
        }
        if (
          api.bitBlt(
            memDc,
            0,
            0,
            width,
            height,
            screenDc,
            left,
            top,
            srcCopyCaptureBlt,
          ) === 0
        ) {
          return undefined;
        }
        api.selectObject(memDc, previousObj);
        previousObj = null;
        const pixelCount = width * height;
        const bitmap = Buffer.allocUnsafe(pixelCount * 4);
        const header = makeBitmapInfoHeader(width, height);
        const lines = api.getDiBits(
          memDc,
          bitmapHandle,
          0,
          height,
          bitmap,
          header,
          dibRgbColors,
        );
        if (lines !== height) {
          return undefined;
        }
        fillOpaqueAlpha(bitmap, pixelCount);
        return { bitmap, width, height };
      } catch {
        return undefined;
      } finally {
        if (
          memDc !== null &&
          memDc !== undefined &&
          previousObj !== null &&
          previousObj !== undefined
        ) {
          api.selectObject(memDc, previousObj);
        }
        if (bitmapHandle !== null && bitmapHandle !== undefined) {
          api.deleteObject(bitmapHandle);
        }
        if (memDc !== null && memDc !== undefined) {
          api.deleteDc(memDc);
        }
        api.releaseDc(null, screenDc);
      }
    },
  };
}

let cachedCapture: WindowsScreenCapture | undefined;

export function windowsScreenCapture(): WindowsScreenCapture {
  if (cachedCapture !== undefined) {
    return cachedCapture;
  }
  const user32 = koffi.load('user32.dll');
  const gdi32 = koffi.load('gdi32.dll');
  const getWindowDisplayAffinity = user32.func(
    'int GetWindowDisplayAffinity(void *hwnd, _Out_ uint32_t *affinity)',
  );
  const getDc = user32.func('void *GetDC(void *hwnd)');
  const releaseDc = user32.func('int ReleaseDC(void *hwnd, void *hdc)');
  const createCompatibleDc = gdi32.func('void *CreateCompatibleDC(void *hdc)');
  const deleteDc = gdi32.func('int DeleteDC(void *hdc)');
  const createCompatibleBitmap = gdi32.func(
    'void *CreateCompatibleBitmap(void *hdc, int width, int height)',
  );
  const selectObject = gdi32.func('void *SelectObject(void *hdc, void *obj)');
  const deleteObject = gdi32.func('int DeleteObject(void *obj)');
  const bitBlt = gdi32.func(
    'int BitBlt(void *dst, int dx, int dy, int width, int height, void *src, int sx, int sy, uint32_t rop)',
  );
  const getDiBits = gdi32.func(
    'int GetDIBits(void *hdc, void *hbmp, uint32_t start, uint32_t lines, _Out_ uint8_t *bits, _Inout_ uint8_t *bmi, uint32_t usage)',
  );
  cachedCapture = windowsScreenCaptureWith({
    getWindowDisplayAffinity: (handle, affinity) =>
      Number(getWindowDisplayAffinity(handle, affinity)),
    getDc: (hwnd): unknown => {
      const value: unknown = getDc(hwnd);
      return value;
    },
    releaseDc: (hwnd, hdc) => Number(releaseDc(hwnd, hdc)),
    createCompatibleDc: (hdc): unknown => {
      const value: unknown = createCompatibleDc(hdc);
      return value;
    },
    deleteDc: (hdc) => Number(deleteDc(hdc)),
    createCompatibleBitmap: (hdc, width, height): unknown => {
      const value: unknown = createCompatibleBitmap(hdc, width, height);
      return value;
    },
    selectObject: (hdc, obj): unknown => {
      const value: unknown = selectObject(hdc, obj);
      return value;
    },
    deleteObject: (obj) => Number(deleteObject(obj)),
    bitBlt: (dst, dx, dy, width, height, src, sx, sy, rop) =>
      Number(bitBlt(dst, dx, dy, width, height, src, sx, sy, rop)),
    getDiBits: (hdc, hbmp, start, lines, bits, bmi, usage) =>
      Number(getDiBits(hdc, hbmp, start, lines, bits, bmi, usage)),
  });
  return cachedCapture;
}
