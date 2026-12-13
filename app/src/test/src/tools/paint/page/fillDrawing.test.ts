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
});
