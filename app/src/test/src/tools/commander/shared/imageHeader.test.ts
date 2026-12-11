import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  isAnimatedImage,
  jpegSize,
  storedSizeOf,
} from '../../../../../tools/commander/shared/imageHeader';

const bytes = (...parts: (number[] | string | Uint8Array)[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'string'
        ? Array.from({ length: part.length }, (_, index) =>
            part.charCodeAt(index),
          )
        : [...part],
    ),
  );

const be16 = (value: number) => [value >> 8, value & 0xff];
const le16 = (value: number) => [value & 0xff, value >> 8];
const le24 = (value: number) => [
  value & 0xff,
  (value >> 8) & 0xff,
  value >> 16,
];
const le32 = (value: number) => [
  ...le16(value & 0xffff),
  ...le16(value >>> 16),
];
const be32 = (value: number) => [
  ...be16(value >>> 16),
  ...be16(value & 0xffff),
];

const pngChunk = (type: string, data: number[]) =>
  bytes(be32(data.length), type, data, be32(0));

const png = (width: number, height: number, extra: Uint8Array[] = []) =>
  bytes(
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a],
    pngChunk('IHDR', [...be32(width), ...be32(height), 8, 0, 0, 0, 0]),
    ...extra,
    pngChunk('IDAT', [0]),
    pngChunk('IEND', []),
  );

const jpeg = (width: number, height: number, frame = 0xc0) =>
  bytes(
    [0xff, 0xd8],
    [0xff, 0xe0],
    be16(16),
    'JFIF\0',
    [1, 1, 0],
    be16(1),
    be16(1),
    [0, 0],
    [0xff, 0xdb],
    be16(3),
    [0],
    [0xff, frame],
    be16(17),
    [8],
    be16(height),
    be16(width),
    [3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1],
  );

const webp = (chunk: string, body: number[], extra: Uint8Array[] = []) => {
  const payload = bytes(chunk, le32(body.length), body, ...extra);
  return bytes('RIFF', le32(4 + payload.length), 'WEBP', payload);
};

const gifImage = (lzwData: number[] = [0]) =>
  bytes(
    [0x2c],
    le16(0),
    le16(0),
    le16(1),
    le16(1),
    [0x00],
    [0x02],
    [lzwData.length, ...lzwData],
    [0x00],
  );

const gif = (frames: Uint8Array[], comment?: number[]) =>
  bytes(
    'GIF89a',
    le16(10),
    le16(8),
    [0x80, 0x00, 0x00],
    [0, 0, 0, 255, 255, 255],
    ...(comment === undefined
      ? []
      : [bytes([0x21, 0xfe, comment.length, ...comment, 0x00])]),
    ...frames,
    [0x3b],
  );

suite('Image headers', () => {
  test('reads the size of a PNG, a JPEG of any frame type, a GIF and a BMP from its header', () => {
    assert.deepStrictEqual(storedSizeOf(png(600, 300)), {
      width: 600,
      height: 300,
    });
    assert.deepStrictEqual(storedSizeOf(png(300, 600)), {
      width: 300,
      height: 600,
    });
    assert.deepStrictEqual(storedSizeOf(jpeg(4032, 3024)), {
      width: 4032,
      height: 3024,
    });
    assert.deepStrictEqual(storedSizeOf(jpeg(3024, 4032, 0xc2)), {
      width: 3024,
      height: 4032,
    });
    assert.deepStrictEqual(storedSizeOf(bytes('GIF89a', le16(20), le16(10))), {
      width: 20,
      height: 10,
    });
    assert.deepStrictEqual(
      storedSizeOf(
        bytes(
          'BM',
          new Uint8Array(12),
          le32(40),
          le32(1920),
          le32(-1080 >>> 0),
          [1, 0],
        ),
      ),
      { width: 1920, height: 1080 },
    );
  });

  test('reads the size of a WebP, lossy, lossless or extended', () => {
    assert.deepStrictEqual(
      storedSizeOf(webp('VP8X', [0, 0, 0, 0, ...le24(639), ...le24(479)])),
      { width: 640, height: 480 },
    );
    const lossless = (width: number, height: number) => {
      const packed = (width - 1) | ((height - 1) << 14);
      return webp('VP8L', [0x2f, ...le32(packed >>> 0)]);
    };
    assert.deepStrictEqual(storedSizeOf(lossless(300, 500)), {
      width: 300,
      height: 500,
    });
    assert.deepStrictEqual(
      storedSizeOf(
        webp('VP8 ', [0, 0, 0, 0x9d, 0x01, 0x2a, ...le16(800), ...le16(600)]),
      ),
      { width: 800, height: 600 },
    );
  });

  test('reads no size from unknown, truncated, or malformed headers', () => {
    assert.strictEqual(storedSizeOf(bytes('not an image at all')), undefined);
    assert.strictEqual(storedSizeOf(png(600, 300).subarray(0, 20)), undefined);
    assert.strictEqual(storedSizeOf(png(0, 300)), undefined);
    assert.strictEqual(
      storedSizeOf(bytes([0xff, 0xd8, 0xff, 0xda])),
      undefined,
    );
    assert.strictEqual(
      storedSizeOf(bytes([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x00, 0xff, 0xc0])),
      undefined,
    );
    assert.strictEqual(
      storedSizeOf(bytes(new Uint8Array(4), 'ftypavif')),
      undefined,
    );
  });

  test('reads stored JPEG dimensions and ignores non-JPEGs', () => {
    assert.deepStrictEqual(jpegSize(jpeg(4032, 3024)), {
      width: 4032,
      height: 3024,
    });
    assert.deepStrictEqual(jpegSize(jpeg(3024, 4032, 0xc2)), {
      width: 3024,
      height: 4032,
    });
    assert.strictEqual(jpegSize(png(600, 300)), undefined);
    assert.strictEqual(jpegSize(jpeg(0, 300)), undefined);
    assert.strictEqual(jpegSize(jpeg(400, 0)), undefined);
    assert.strictEqual(
      jpegSize(bytes([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x04, 0x08, 0x01, 0x02])),
      undefined,
    );
  });

  test('parses OS/2 BITMAPCOREHEADER and rejects negative BMP widths', () => {
    const core = new Uint8Array(26);
    core[0] = 0x42;
    core[1] = 0x4d;
    const coreView = new DataView(core.buffer);
    coreView.setUint32(14, 12, true);
    coreView.setUint16(18, 100, true);
    coreView.setUint16(20, 50, true);
    assert.deepStrictEqual(storedSizeOf(core), { width: 100, height: 50 });

    const negWidth = new Uint8Array(54);
    negWidth[0] = 0x42;
    negWidth[1] = 0x4d;
    const negView = new DataView(negWidth.buffer);
    negView.setUint32(14, 40, true);
    negView.setInt32(18, -100, true);
    negView.setInt32(22, 50, true);
    assert.strictEqual(storedSizeOf(negWidth), undefined);
  });

  test('detects animated GIFs while ignoring 0x2c bytes inside comments and image data', () => {
    assert.strictEqual(
      isAnimatedImage(gif([gifImage([0x2c, 0x2c])], [0x2c, 0x2c])),
      false,
    );
    assert.strictEqual(isAnimatedImage(gif([gifImage(), gifImage()])), true);
  });

  test('detects animated WebP via VP8X flag or ANIM chunk', () => {
    assert.strictEqual(
      isAnimatedImage(webp('VP8X', [0x00, 0, 0, 0, ...le24(9), ...le24(9)])),
      false,
    );
    assert.strictEqual(
      isAnimatedImage(webp('VP8X', [0x02, 0, 0, 0, ...le24(9), ...le24(9)])),
      true,
    );
    assert.strictEqual(
      isAnimatedImage(
        webp(
          'VP8X',
          [0x00, 0, 0, 0, ...le24(9), ...le24(9)],
          [bytes('JUNK', le32(0)), bytes('ANIM', le32(6), [0, 0, 0, 0, 0, 0])],
        ),
      ),
      true,
    );
  });

  test('detects animated AVIF via avis major or compatible brand', () => {
    const staticAvif = bytes(be32(20), 'ftypavif', be32(0), 'mif1');
    const majorAvis = bytes(be32(20), 'ftypavis', be32(0), 'avif');
    const compatAvis = bytes(be32(24), 'ftypavif', be32(0), 'mif1avis');
    assert.strictEqual(isAnimatedImage(staticAvif), false);
    assert.strictEqual(isAnimatedImage(majorAvis), true);
    assert.strictEqual(isAnimatedImage(compatAvis), true);
  });

  test('detects APNG with multiple frames while treating static PNG and 1-frame acTL as static', () => {
    assert.strictEqual(isAnimatedImage(png(10, 10)), false);
    assert.strictEqual(
      isAnimatedImage(
        png(10, 10, [pngChunk('acTL', [...be32(1), ...be32(0)])]),
      ),
      false,
    );
    assert.strictEqual(
      isAnimatedImage(
        png(10, 10, [pngChunk('acTL', [...be32(3), ...be32(0)])]),
      ),
      true,
    );
  });

  test('treats JPEG, BMP, and truncated data as non-animated', () => {
    assert.strictEqual(isAnimatedImage(jpeg(400, 300)), false);
    assert.strictEqual(isAnimatedImage(bytes('BM', new Uint8Array(24))), false);
    assert.strictEqual(isAnimatedImage(new Uint8Array(0)), false);
  });
});
