import * as assert from 'node:assert';
import koffi from 'koffi';
import { suite, test } from 'vitest';
import {
  wdaExcludeFromCapture,
  windowsScreenCaptureWith,
} from '../../../boot/windowsScreenCrop';

function failureScenario(failAt: string) {
  const cleaned: string[] = [];
  const prevObj = { id: 'prev' };
  const capture = windowsScreenCaptureWith({
    getWindowDisplayAffinity: () => 0,
    getDc: () => (failAt === 'getDc' ? null : { id: 'sdc' }),
    releaseDc: () => {
      cleaned.push('releaseDc');
      return 1;
    },
    createCompatibleDc: () =>
      failAt === 'createCompatibleDc' ? null : { id: 'mdc' },
    deleteDc: () => {
      cleaned.push('deleteDc');
      return 1;
    },
    createCompatibleBitmap: () =>
      failAt === 'createCompatibleBitmap' ? null : { id: 'bmp' },
    selectObject: (_dc, obj) => {
      if (failAt === 'selectObject') {
        return null;
      }
      if (obj === prevObj) {
        cleaned.push('restorePrev');
      }
      return prevObj;
    },
    deleteObject: () => {
      cleaned.push('deleteObject');
      return 1;
    },
    bitBlt: () => (failAt === 'bitBlt' ? 0 : 1),
    getDiBits: () => (failAt === 'getDiBits' ? 1 : 100),
  });
  return { capture, cleaned };
}

suite('windowsScreenCapture', () => {
  test('captures cropped virtual-screen BGRA pixels with opaque alpha, deselecting the bitmap before GetDIBits and releasing every GDI handle in order', () => {
    const calls: string[] = [];
    const fakeScreenDc = { id: 'screenDc' };
    const fakeMemDc = { id: 'memDc' };
    const fakeBmp = { id: 'bmp' };
    const fakePrev = { id: 'prev' };

    let reportedAffinity = wdaExcludeFromCapture;
    let queryResult = 1;
    const capture = windowsScreenCaptureWith({
      getWindowDisplayAffinity: (_handle, affinity) => {
        calls.push('getWda');
        affinity[0] = reportedAffinity;
        return queryResult;
      },
      getDc: (hwnd) => {
        assert.strictEqual(hwnd, null);
        calls.push('getDc');
        return fakeScreenDc;
      },
      releaseDc: (_hwnd, dc) => {
        assert.strictEqual(dc, fakeScreenDc);
        calls.push('releaseDc');
        return 1;
      },
      createCompatibleDc: (dc) => {
        assert.strictEqual(dc, fakeScreenDc);
        calls.push('createCompatibleDc');
        return fakeMemDc;
      },
      deleteDc: (dc) => {
        assert.strictEqual(dc, fakeMemDc);
        calls.push('deleteDc');
        return 1;
      },
      createCompatibleBitmap: (_dc, width, height) => {
        calls.push(`createCompatibleBitmap:${String(width)}x${String(height)}`);
        return fakeBmp;
      },
      selectObject: (_dc, obj) => {
        if (obj === fakeBmp) {
          calls.push('selectBmp');
          return fakePrev;
        }
        assert.strictEqual(obj, fakePrev);
        calls.push('restorePrev');
        return fakeBmp;
      },
      deleteObject: (obj) => {
        assert.strictEqual(obj, fakeBmp);
        calls.push('deleteObject');
        return 1;
      },
      bitBlt: (_dst, dx, dy, width, height, _src, sx, sy, rop) => {
        calls.push(
          `bitBlt:${String(dx)},${String(dy)},${String(width)}x${String(height)}@${String(sx)},${String(sy)}:${rop.toString(16)}`,
        );
        return 1;
      },
      getDiBits: (_dc, _bmp, _start, lines, bits, bmi) => {
        calls.push('getDiBits');
        assert.strictEqual(bmi.readInt32LE(4), 2);
        assert.strictEqual(bmi.readInt32LE(8), -1);
        bits[0] = 0x10;
        bits[1] = 0x20;
        bits[2] = 0x30;
        bits[3] = 0x00;
        bits[4] = 0x40;
        bits[5] = 0x50;
        bits[6] = 0x60;
        bits[7] = 0x00;
        return lines;
      },
    });

    assert.strictEqual(capture.isHandleExcluded({ id: 'hwnd' }), true);
    const liveHandleBuffer = Buffer.alloc(koffi.sizeof('void *'));
    assert.strictEqual(
      capture.isWindowExcluded({
        isDestroyed: () => false,
        getNativeWindowHandle: () => liveHandleBuffer,
      }),
      true,
    );
    reportedAffinity = 0;
    assert.strictEqual(capture.isHandleExcluded({ id: 'hwnd' }), false);
    assert.strictEqual(
      capture.isWindowExcluded({
        isDestroyed: () => false,
        getNativeWindowHandle: () => liveHandleBuffer,
      }),
      false,
    );
    reportedAffinity = 1;
    assert.strictEqual(capture.isHandleExcluded({ id: 'hwnd' }), false);
    reportedAffinity = wdaExcludeFromCapture;
    queryResult = 0;
    assert.strictEqual(capture.isHandleExcluded({ id: 'hwnd' }), false);
    const cropped = capture.cropScreen({
      left: -100,
      top: 50,
      width: 2,
      height: 1,
    });
    assert.ok(cropped !== undefined);
    assert.strictEqual(cropped.width, 2);
    assert.strictEqual(cropped.height, 1);
    assert.deepStrictEqual(
      [...cropped.bitmap],
      [0x10, 0x20, 0x30, 0xff, 0x40, 0x50, 0x60, 0xff],
    );
    assert.deepStrictEqual(calls, [
      'getWda',
      'getWda',
      'getWda',
      'getWda',
      'getWda',
      'getWda',
      'getDc',
      'createCompatibleDc',
      'createCompatibleBitmap:2x1',
      'selectBmp',
      'bitBlt:0,0,2x1@-100,50:40cc0020',
      'restorePrev',
      'getDiBits',
      'deleteObject',
      'deleteDc',
      'releaseDc',
    ]);
  });

  test('returns undefined and cleans up allocated handles on BitBlt/GetDIBits/mid-sequence failures and rejects invalid or NaN bounds', () => {
    const blt = failureScenario('bitBlt');
    assert.strictEqual(blt.capture.isHandleExcluded({ id: 'hwnd' }), false);
    assert.strictEqual(
      blt.capture.isWindowExcluded({
        isDestroyed: () => true,
        getNativeWindowHandle: () => {
          throw new Error('destroyed');
        },
      }),
      false,
    );
    assert.strictEqual(
      blt.capture.isWindowExcluded({
        isDestroyed: () => false,
        getNativeWindowHandle: () => {
          throw new Error('handle lookup failed');
        },
      }),
      false,
    );
    assert.strictEqual(
      blt.capture.isWindowExcluded({
        isDestroyed: () => false,
        getNativeWindowHandle: () => Buffer.alloc(1),
      }),
      false,
    );
    const throwingAffinity = windowsScreenCaptureWith({
      getWindowDisplayAffinity: () => {
        throw new Error('boom');
      },
      getDc: () => null,
      releaseDc: () => 1,
      createCompatibleDc: () => null,
      deleteDc: () => 1,
      createCompatibleBitmap: () => null,
      selectObject: () => null,
      deleteObject: () => 1,
      bitBlt: () => 0,
      getDiBits: () => 0,
    });
    assert.strictEqual(
      throwingAffinity.isHandleExcluded({ id: 'hwnd' }),
      false,
    );
    assert.strictEqual(
      blt.capture.cropScreen({ left: 0, top: 0, width: 100, height: 100 }),
      undefined,
    );
    assert.deepStrictEqual(blt.cleaned, [
      'restorePrev',
      'deleteObject',
      'deleteDc',
      'releaseDc',
    ]);

    const dib = failureScenario('getDiBits');
    assert.strictEqual(
      dib.capture.cropScreen({ left: 0, top: 0, width: 100, height: 100 }),
      undefined,
    );
    assert.deepStrictEqual(dib.cleaned, [
      'restorePrev',
      'deleteObject',
      'deleteDc',
      'releaseDc',
    ]);

    const noMemDc = failureScenario('createCompatibleDc');
    assert.strictEqual(
      noMemDc.capture.cropScreen({ left: 0, top: 0, width: 10, height: 10 }),
      undefined,
    );
    assert.deepStrictEqual(noMemDc.cleaned, ['releaseDc']);

    const noBmp = failureScenario('createCompatibleBitmap');
    assert.strictEqual(
      noBmp.capture.cropScreen({ left: 0, top: 0, width: 10, height: 10 }),
      undefined,
    );
    assert.deepStrictEqual(noBmp.cleaned, ['deleteDc', 'releaseDc']);

    const noSelect = failureScenario('selectObject');
    assert.strictEqual(
      noSelect.capture.cropScreen({ left: 0, top: 0, width: 10, height: 10 }),
      undefined,
    );
    assert.deepStrictEqual(noSelect.cleaned, [
      'deleteObject',
      'deleteDc',
      'releaseDc',
    ]);

    const bounds = failureScenario('bitBlt');
    assert.strictEqual(
      bounds.capture.cropScreen({ left: 0, top: 0, width: 0, height: 10 }),
      undefined,
    );
    assert.strictEqual(
      bounds.capture.cropScreen({
        left: 0,
        top: 0,
        width: Number.NaN,
        height: 10,
      }),
      undefined,
    );
    assert.strictEqual(
      bounds.capture.cropScreen({
        left: 0,
        top: 0,
        width: 10,
        height: Number.NaN,
      }),
      undefined,
    );
    assert.strictEqual(
      bounds.capture.cropScreen({
        left: 0,
        top: 0,
        width: 20_000,
        height: 20_000,
      }),
      undefined,
    );
    assert.deepStrictEqual(bounds.cleaned, []);
  });
});
