import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  halvingSteps,
  resizeImageJob,
  type ResizeCanvasLike,
  type ResizeEnv,
} from '../../../../../tools/commander/page/imageResizeCore';

function mockCanvasHarness(
  outputBytes: Uint8Array<ArrayBuffer>,
  options: {
    readonly failConvert?: boolean;
    readonly nullContextAt?: number;
  } = {},
) {
  const created: {
    readonly width: number;
    readonly height: number;
    readonly fillCalls: { style: string; w: number; h: number }[];
    readonly drawCalls: {
      source: unknown;
      w: number;
      h: number;
      quality: ImageSmoothingQuality;
    }[];
    readonly transforms: readonly (readonly number[])[];
    readonly canvas: ResizeCanvasLike;
    blobOptions?:
      { readonly type?: string; readonly quality?: number } | undefined;
  }[] = [];

  const createCanvas = (width: number, height: number): ResizeCanvasLike => {
    const index = created.length;
    const fillCalls: { style: string; w: number; h: number }[] = [];
    const drawCalls: {
      source: unknown;
      w: number;
      h: number;
      quality: ImageSmoothingQuality;
    }[] = [];
    const transforms: (readonly number[])[] = [];
    let fillStyle = '';
    let quality: ImageSmoothingQuality = 'low';
    const canvas: ResizeCanvasLike = {
      width,
      height,
      getContext: () =>
        options.nullContextAt === index
          ? null
          : {
              get fillStyle() {
                return fillStyle;
              },
              set fillStyle(value: string | CanvasGradient | CanvasPattern) {
                fillStyle = typeof value === 'string' ? value : '';
              },
              imageSmoothingEnabled: true,
              get imageSmoothingQuality() {
                return quality;
              },
              set imageSmoothingQuality(value: ImageSmoothingQuality) {
                quality = value;
              },
              setTransform: (a, b, c, d, e, f) => {
                transforms.push([a, b, c, d, e, f]);
              },
              fillRect: (_x, _y, w, h) => {
                fillCalls.push({ style: fillStyle, w, h });
              },
              drawImage: (source, _dx, _dy, dw, dh) => {
                drawCalls.push({ source, w: dw, h: dh, quality });
              },
              getImageData: (_sx, _sy, sw, sh) => ({
                data: new Uint8ClampedArray(sw * sh * 4).fill(255),
              }),
            },
      convertToBlob: async (blobOpts) => {
        record.blobOptions = blobOpts;
        if (options.failConvert) {
          throw new Error('encode failed');
        }
        return new Blob([outputBytes], {
          type: blobOpts?.type ?? 'image/jpeg',
        });
      },
    };
    const record: (typeof created)[number] = {
      width,
      height,
      fillCalls,
      drawCalls,
      transforms,
      canvas,
    };
    created.push(record);
    return canvas;
  };

  return { created, createCanvas };
}

suite('Image resize worker core', () => {
  test('computes progressive halving steps bounded by canvas limits', () => {
    assert.deepStrictEqual(
      halvingSteps(
        { width: 5712, height: 4284 },
        { width: 4032, height: 3024 },
      ),
      [],
    );
    assert.deepStrictEqual(
      halvingSteps({ width: 8000, height: 6000 }, { width: 1000, height: 750 }),
      [
        { width: 4000, height: 3000 },
        { width: 2000, height: 1500 },
      ],
    );
    const panoSteps = halvingSteps(
      { width: 36000, height: 6000 },
      { width: 4032, height: 672 },
    );
    assert.ok(panoSteps.every((s) => s.width <= 16384 && s.height <= 16384));
  });

  test('chains progressive stages, fills white background for JPEG only, preserves alpha for PNG/WebP, and frees resources', async () => {
    let closed = false;
    const bitmap = {
      width: 8000,
      height: 6000,
      close: () => {
        closed = true;
      },
    };
    const harness = mockCanvasHarness(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]));
    const env: ResizeEnv = {
      fetchBlob: async () =>
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]),
      decodeBitmap: async () => bitmap,
      createCanvas: harness.createCanvas,
    };

    const jpeg = await resizeImageJob(
      {
        id: 1,
        url: '/commander-change-image?tab=1&token=a',
        expectedSourceWidth: 8000,
        expectedSourceHeight: 6000,
        targetWidth: 1000,
        targetHeight: 750,
        mimeType: 'image/jpeg',
        quality: 66,
      },
      env,
    );

    assert.strictEqual(jpeg.ok, true);
    assert.strictEqual(closed, true);
    assert.strictEqual(harness.created.length, 3);
    assert.strictEqual(harness.created[0]?.width, 4000);
    assert.strictEqual(harness.created[0]?.height, 3000);
    assert.deepStrictEqual(harness.created[0]?.fillCalls, []);
    assert.strictEqual(harness.created[0]?.drawCalls[0]?.source, bitmap);
    assert.strictEqual(harness.created[0]?.drawCalls[0]?.quality, 'low');

    assert.strictEqual(harness.created[1]?.width, 2000);
    assert.strictEqual(harness.created[1]?.height, 1500);
    assert.strictEqual(
      harness.created[1]?.drawCalls[0]?.source,
      harness.created[0]?.canvas,
    );

    const finalStage = harness.created[2];
    assert.deepStrictEqual(finalStage?.fillCalls, [
      { style: '#ffffff', w: 1000, h: 750 },
    ]);
    assert.strictEqual(
      finalStage?.drawCalls[0]?.source,
      harness.created[1]?.canvas,
    );
    assert.strictEqual(finalStage?.drawCalls[0]?.quality, 'high');
    assert.deepStrictEqual(finalStage?.blobOptions, {
      type: 'image/jpeg',
      quality: 0.66,
    });
    for (const entry of harness.created) {
      assert.strictEqual(entry.canvas.width, 0);
      assert.strictEqual(entry.canvas.height, 0);
    }

    const pngHarness = mockCanvasHarness(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
    );
    const png = await resizeImageJob(
      {
        id: 2,
        url: '/commander-change-image?tab=1&token=b',
        expectedSourceWidth: 8000,
        expectedSourceHeight: 6000,
        targetWidth: 400,
        targetHeight: 300,
        mimeType: 'image/png',
      },
      { ...env, createCanvas: pngHarness.createCanvas },
    );
    assert.strictEqual(png.ok, true);
    assert.deepStrictEqual(pngHarness.created.at(-1)?.fillCalls, []);
    assert.deepStrictEqual(pngHarness.created.at(-1)?.blobOptions, {
      type: 'image/png',
    });
  });

  test('applies manual EXIF orientation for WebP without double-rotating PNG, and rejects unexpected decoded dimensions', async () => {
    const webpHeader = new Uint8Array([
      0x52, 0x49, 0x46, 0x46, 0x10, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
    ]);
    const orientHarness = mockCanvasHarness(
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    );
    const oriented = await resizeImageJob(
      {
        id: 10,
        url: '/commander-change-image?tab=1&token=w',
        expectedSourceWidth: 1200,
        expectedSourceHeight: 1600,
        sourceOrientation: 6,
        targetWidth: 600,
        targetHeight: 800,
        mimeType: 'image/jpeg',
        quality: 80,
      },
      {
        fetchBlob: async () => new Blob([webpHeader]),
        decodeBitmap: async () => ({
          width: 1600,
          height: 1200,
          close: () => undefined,
        }),
        createCanvas: orientHarness.createCanvas,
      },
    );
    assert.strictEqual(oriented.ok, true);
    assert.strictEqual(orientHarness.created[0]?.width, 1200);
    assert.strictEqual(orientHarness.created[0]?.height, 1600);
    assert.deepStrictEqual(orientHarness.created[0]?.transforms, [
      [0, 1, -1, 0, 1200, 0],
    ]);

    const pngHeader = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    const pngHarness = mockCanvasHarness(
      new Uint8Array([0xff, 0xd8, 0xff, 0xd9]),
    );
    const autoOrientedPng = await resizeImageJob(
      {
        id: 12,
        url: '/commander-change-image?tab=1&token=p',
        expectedSourceWidth: 1200,
        expectedSourceHeight: 1600,
        sourceOrientation: 6,
        targetWidth: 600,
        targetHeight: 800,
        mimeType: 'image/jpeg',
        quality: 80,
      },
      {
        fetchBlob: async () => new Blob([pngHeader]),
        decodeBitmap: async () => ({
          width: 1200,
          height: 1600,
          close: () => undefined,
        }),
        createCanvas: pngHarness.createCanvas,
      },
    );
    assert.strictEqual(autoOrientedPng.ok, true);
    assert.strictEqual(pngHarness.created.length, 1);
    assert.deepStrictEqual(pngHarness.created[0]?.transforms, []);

    const mismatch = await resizeImageJob(
      {
        id: 11,
        url: '/commander-change-image?tab=1&token=m',
        expectedSourceWidth: 4000,
        expectedSourceHeight: 3000,
        targetWidth: 2000,
        targetHeight: 1500,
        mimeType: 'image/jpeg',
        quality: 80,
      },
      {
        fetchBlob: async () =>
          new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])]),
        decodeBitmap: async () => ({
          width: 3000,
          height: 4000,
          close: () => undefined,
        }),
        createCanvas: orientHarness.createCanvas,
      },
    );
    assert.strictEqual(mismatch.ok, false);
    assert.match(mismatch.error ?? '', /dimensions do not match/i);
  });

  test('encodes BMP, rejects oversized BMP up front, handles null context/empty blob, and always frees resources', async () => {
    let fetchCalled = false;
    const hugeBmp = await resizeImageJob(
      {
        id: 20,
        url: '/commander-change-image?tab=1&token=bmp',
        expectedSourceWidth: 10000,
        expectedSourceHeight: 10000,
        targetWidth: 10000,
        targetHeight: 10000,
        mimeType: 'image/bmp',
      },
      {
        fetchBlob: async () => {
          fetchCalled = true;
          return new Blob([new Uint8Array(10)]);
        },
        decodeBitmap: async () => ({
          width: 10000,
          height: 10000,
          close: () => undefined,
        }),
        createCanvas: mockCanvasHarness(new Uint8Array(0)).createCanvas,
      },
    );
    assert.strictEqual(hugeBmp.ok, false);
    assert.strictEqual(fetchCalled, false);

    let closed = false;
    const bmpHarness = mockCanvasHarness(new Uint8Array(0));
    const bmp = await resizeImageJob(
      {
        id: 3,
        url: '/commander-change-image?tab=1&token=c',
        expectedSourceWidth: 4,
        expectedSourceHeight: 3,
        targetWidth: 4,
        targetHeight: 3,
        mimeType: 'image/bmp',
      },
      {
        fetchBlob: async () => new Blob([new Uint8Array(10)]),
        decodeBitmap: async () => ({
          width: 4,
          height: 3,
          close: () => {
            closed = true;
          },
        }),
        createCanvas: bmpHarness.createCanvas,
      },
    );
    assert.strictEqual(bmp.ok, true);
    assert.strictEqual(bmp.bytes?.[0], 0x42);
    assert.strictEqual(bmp.bytes?.[1], 0x4d);
    assert.strictEqual(bmp.bytes?.byteLength, 54 + 4 * 3 * 4);
    assert.strictEqual(closed, true);

    const nullCtxHarness = mockCanvasHarness(new Uint8Array([1, 2]), {
      nullContextAt: 0,
    });
    const nullCtxResult = await resizeImageJob(
      {
        id: 21,
        url: '/commander-change-image?tab=1&token=n',
        expectedSourceWidth: 100,
        expectedSourceHeight: 100,
        targetWidth: 50,
        targetHeight: 50,
        mimeType: 'image/jpeg',
      },
      {
        fetchBlob: async () => new Blob([new Uint8Array(10)]),
        decodeBitmap: async () => ({
          width: 100,
          height: 100,
          close: () => undefined,
        }),
        createCanvas: nullCtxHarness.createCanvas,
      },
    );
    assert.strictEqual(nullCtxResult.ok, false);
    assert.strictEqual(nullCtxHarness.created[0]?.canvas.width, 0);

    let failedClosed = false;
    const failHarness = mockCanvasHarness(new Uint8Array(0), {
      failConvert: true,
    });
    await assert.rejects(
      resizeImageJob(
        {
          id: 4,
          url: '/commander-change-image?tab=1&token=d',
          expectedSourceWidth: 200,
          expectedSourceHeight: 200,
          targetWidth: 100,
          targetHeight: 100,
          mimeType: 'image/jpeg',
          quality: 80,
        },
        {
          fetchBlob: async () => new Blob([new Uint8Array(10)]),
          decodeBitmap: async () => ({
            width: 200,
            height: 200,
            close: () => {
              failedClosed = true;
            },
          }),
          createCanvas: failHarness.createCanvas,
        },
      ),
      /encode failed/,
    );
    assert.strictEqual(failedClosed, true);
    assert.strictEqual(failHarness.created[0]?.canvas.width, 0);
    assert.strictEqual(failHarness.created[0]?.canvas.height, 0);
  });
});
