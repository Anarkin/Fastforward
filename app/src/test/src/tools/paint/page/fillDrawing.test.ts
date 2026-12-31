import * as assert from 'node:assert';
import { afterEach, suite, test, vi } from 'vitest';
import { drawFill } from '../../../../../tools/paint/page/fillDrawing';
import type { FillObject } from '../../../../../tools/paint/shared/objects';

function counting() {
  const drawn = {
    rects: 0,
    alphas: new Set<number>(),
    bitmaps: [] as unknown[],
  };
  const ctx = {
    fillStyle: '',
    globalAlpha: 1,
    fillRect: () => {
      drawn.rects += 1;
      drawn.alphas.add(ctx.globalAlpha);
    },
    drawImage: (image: unknown, x: number, y: number) => {
      drawn.bitmaps.push({ image, x, y });
    },
  };
  return { drawn, ctx };
}

const fillOf = (pixels: number): FillObject => ({
  id: 'f1',
  type: 'fill',
  color: '#ff0000',
  x: 3,
  y: 4,
  width: pixels * 2,
  height: 1,
  runs: Uint8Array.from({ length: pixels * 4 }, (_, at) =>
    at % 4 === 1 ? 0 : at % 4 === 3 ? 255 : 1,
  ),
});

suite('Paint fill drawing', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('draws a fill of many pieces from a bitmap made once, however often and wherever it is drawn, and a plain one piece by piece', () => {
    const made: ReturnType<typeof counting>[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const own = counting();
        made.push(own);
        return { width: 0, height: 0, getContext: () => own.ctx };
      },
    });

    const plain = counting();
    drawFill(plain.ctx, fillOf(100));
    drawFill(plain.ctx, fillOf(100));
    assert.strictEqual(plain.drawn.rects, 200);
    assert.strictEqual(made.length, 0);

    const busy = fillOf(20_000);
    const { ctx, drawn } = counting();
    drawFill(ctx, busy);
    drawFill(ctx, { ...busy, x: 30, y: 40 });
    assert.strictEqual(made.length, 1);
    assert.strictEqual(made[0].drawn.rects, 20_000);
    assert.strictEqual(made[0].ctx.fillStyle, '#ff0000');
    assert.strictEqual(drawn.rects, 0);
    const image = { width: 40_000, height: 1 };
    assert.partialDeepStrictEqual(drawn.bitmaps, [
      { image, x: 3, y: 4 },
      { image, x: 30, y: 40 },
    ]);

    drawFill(ctx, { ...busy, color: '#0000ff' });
    drawFill(ctx, { ...busy, color: '#0000ff' });
    assert.strictEqual(made.length, 2);
    assert.strictEqual(made[1].ctx.fillStyle, '#0000ff');

    for (let frame = 0; frame < 5; frame += 1) {
      drawFill(ctx, busy);
      drawFill(ctx, { ...busy, color: '#0000ff' });
    }
    assert.strictEqual(made.length, 2);
  });

  test('draws each part of a fill as strongly as it is covered, leaving the strength of what is drawn next as it was', () => {
    const { ctx, drawn } = counting();
    drawFill(ctx, {
      ...fillOf(2),
      runs: new Uint8Array([1, 51, 2, 255, 1, 102]),
    });
    assert.deepStrictEqual([...drawn.alphas], [0.2, 1, 0.4]);
    assert.strictEqual(ctx.globalAlpha, 1);
  });

  test('evicts least-recently-used large fill color bitmaps under the byte budget and zeroes evicted canvas dimensions', () => {
    const canvases: { width: number; height: number }[] = [];
    vi.stubGlobal('document', {
      createElement: () => {
        const own = counting();
        const canvas = { width: 0, height: 0, getContext: () => own.ctx };
        canvases.push(canvas);
        return canvas;
      },
    });
    const huge: FillObject = {
      ...fillOf(6_000),
      width: 4000,
      height: 2500,
    };
    const { ctx } = counting();
    drawFill(ctx, { ...huge, color: '#ff0000' });
    drawFill(ctx, { ...huge, color: '#00ff00' });
    drawFill(ctx, { ...huge, color: '#ff0000' });
    drawFill(ctx, { ...huge, color: '#0000ff' });
    assert.strictEqual(canvases.length, 3);
    assert.deepStrictEqual(
      canvases.map(({ width, height }) => [width, height]),
      [
        [4000, 2500],
        [0, 0],
        [4000, 2500],
      ],
    );
  });

  test('skips bitmap caching when a single fill exceeds maxCachedBytes and registers FinalizationRegistry cleanup', () => {
    const canvases: { width: number; height: number }[] = [];
    const registered: { target: object; held: unknown }[] = [];
    let finalizerCallback: ((held: unknown) => void) | undefined;
    vi.stubGlobal('document', {
      createElement: () => {
        const own = counting();
        const canvas = { width: 0, height: 0, getContext: () => own.ctx };
        canvases.push(canvas);
        return canvas;
      },
    });
    vi.stubGlobal(
      'FinalizationRegistry',
      class {
        constructor(callback: (held: unknown) => void) {
          finalizerCallback = callback;
        }
        register(target: object, held: unknown) {
          registered.push({ target, held });
        }
      },
    );

    const oversized: FillObject = {
      ...fillOf(6_000),
      width: 5000,
      height: 4000,
    };
    const { ctx, drawn } = counting();
    drawFill(ctx, oversized);
    assert.strictEqual(canvases.length, 0);
    assert.strictEqual(drawn.rects, 6_000);

    const normal: FillObject = {
      ...fillOf(6_000),
      width: 200,
      height: 200,
    };
    drawFill(ctx, normal);
    assert.strictEqual(canvases.length, 1);
    assert.strictEqual(canvases[0]?.width, 200);
    assert.ok(registered.some((entry) => entry.target === normal.runs));
    const entry = registered.find((each) => each.target === normal.runs);
    assert.ok(finalizerCallback !== undefined && entry !== undefined);
    finalizerCallback(entry.held);
    assert.strictEqual(canvases[0]?.width, 0);
    assert.strictEqual(canvases[0]?.height, 0);
  });
});
