import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  CellFrame,
  tileBytes,
} from '../../../../../components/cells/page/cellFrame';
import {
  opaqueTile,
  TileBatches,
} from '../../../../../components/cells/page/tileBatches';

suite('Tile batching by ink', () => {
  test('returns no batches for zero tiles and returns the original buffer without copying when all tiles share one ink', () => {
    const frame = new CellFrame();
    const batches = new TileBatches();

    assert.deepStrictEqual(batches.plan(frame.tiles, 0), {
      data: frame.tiles,
      batches: [],
    });

    frame.tile(0, 0, 1, 2, 10, 20, 0xff111111, 0xffdddddd);
    frame.tile(8, 0, 3, 4, 10, 20, 0xff111111, 0xffdddddd);

    const mono = batches.plan(frame.tiles, frame.tileCount);
    assert.strictEqual(mono.data, frame.tiles);
    assert.deepStrictEqual(mono.batches, [
      { ink: 0xffdddddd, first: 0, count: 2 },
    ]);

    frame.reset();
    frame.tile(0, 0, 1, 2, 10, 20, 0xff111111, 0);
    frame.tile(8, 0, 3, 4, 10, 20, 0xff111111, 0);

    const multi = batches.plan(frame.tiles, frame.tileCount);
    assert.strictEqual(multi.data, frame.tiles);
    assert.deepStrictEqual(multi.batches, [{ ink: 0, first: 0, count: 2 }]);

    frame.reset();
    frame.tile(0, 0, 1, 2, 10, 20, 0xff111111, opaqueTile);
    frame.tile(8, 0, 3, 4, 10, 20, 0xff111111, opaqueTile);

    const opaque = batches.plan(frame.tiles, frame.tileCount);
    assert.strictEqual(opaque.data, frame.tiles);
    assert.deepStrictEqual(opaque.batches, [
      { ink: opaqueTile, first: 0, count: 2 },
    ]);
  });

  test('groups interleaved monochrome inks in first-seen order and places multi-color tiles then opaque tiles last while preserving every field of each tile record', () => {
    const frame = new CellFrame();
    frame.tile(0, 1, 10, 20, 11, 21, 0xff111111, 0);
    frame.tile(40, 6, 110, 120, 16, 26, 0xff555555, opaqueTile);
    frame.tile(8, 2, 30, 40, 12, 22, 0xff111111, 0xffaa0000);
    frame.tile(16, 3, 50, 60, 13, 23, 0xff222222, 0xff00bb00);
    frame.tile(24, 4, 70, 80, 14, 24, 0xff333333, 0xffaa0000);
    frame.tile(32, 5, 90, 100, 15, 25, 0xff444444, 0);
    frame.tile(48, 7, 130, 140, 17, 27, 0xff666666, opaqueTile);
    const batches = new TileBatches();

    const plan = batches.plan(frame.tiles, frame.tileCount);

    assert.notStrictEqual(plan.data, frame.tiles);
    assert.deepStrictEqual(plan.batches, [
      { ink: 0xffaa0000, first: 0, count: 2 },
      { ink: 0xff00bb00, first: 2, count: 1 },
      { ink: 0, first: 3, count: 2 },
      { ink: opaqueTile, first: 5, count: 2 },
    ]);
    const shorts = new Int16Array(plan.data);
    const words = new Uint32Array(plan.data);
    const strideS = tileBytes / 2;
    const strideW = tileBytes / 4;
    const read = (at: number) => ({
      x: shorts[at * strideS],
      y: shorts[at * strideS + 1],
      u: shorts[at * strideS + 2],
      v: shorts[at * strideS + 3],
      width: shorts[at * strideS + 4],
      height: shorts[at * strideS + 5],
      ground: words[at * strideW + 3],
      ink: words[at * strideW + 4],
    });
    assert.deepStrictEqual([0, 1, 2, 3, 4, 5, 6].map(read), [
      {
        x: 8,
        y: 2,
        u: 30,
        v: 40,
        width: 12,
        height: 22,
        ground: 0xff111111,
        ink: 0xffaa0000,
      },
      {
        x: 24,
        y: 4,
        u: 70,
        v: 80,
        width: 14,
        height: 24,
        ground: 0xff333333,
        ink: 0xffaa0000,
      },
      {
        x: 16,
        y: 3,
        u: 50,
        v: 60,
        width: 13,
        height: 23,
        ground: 0xff222222,
        ink: 0xff00bb00,
      },
      {
        x: 0,
        y: 1,
        u: 10,
        v: 20,
        width: 11,
        height: 21,
        ground: 0xff111111,
        ink: 0,
      },
      {
        x: 32,
        y: 5,
        u: 90,
        v: 100,
        width: 15,
        height: 25,
        ground: 0xff444444,
        ink: 0,
      },
      {
        x: 40,
        y: 6,
        u: 110,
        v: 120,
        width: 16,
        height: 26,
        ground: 0xff555555,
        ink: opaqueTile,
      },
      {
        x: 48,
        y: 7,
        u: 130,
        v: 140,
        width: 17,
        height: 27,
        ground: 0xff666666,
        ink: opaqueTile,
      },
    ]);
  });

  test('grows and reuses its scratch buffer across large mixed-ink frames without leaking previous tiles', () => {
    const batches = new TileBatches();
    const frame = new CellFrame();
    const total = 1500;
    for (let at = 0; at < total; at++) {
      frame.tile(
        at,
        0,
        at % 200,
        0,
        10,
        20,
        0xff111111,
        at % 2 === 0 ? 0xff112233 : 0xff445566,
      );
    }

    const large = batches.plan(frame.tiles, frame.tileCount);
    assert.deepStrictEqual(large.batches, [
      { ink: 0xff112233, first: 0, count: 750 },
      { ink: 0xff445566, first: 750, count: 750 },
    ]);
    const largeWords = new Uint32Array(large.data);
    assert.strictEqual(largeWords[749 * (tileBytes / 4) + 4], 0xff112233);
    assert.strictEqual(largeWords[750 * (tileBytes / 4) + 4], 0xff445566);

    frame.reset();
    frame.tile(5, 6, 7, 8, 9, 10, 0xff111111, 0xff778899);
    frame.tile(15, 16, 17, 18, 19, 20, 0xff111111, 0xffaabbcc);
    const smaller = batches.plan(frame.tiles, frame.tileCount);
    assert.strictEqual(smaller.data, large.data);
    assert.deepStrictEqual(smaller.batches, [
      { ink: 0xff778899, first: 0, count: 1 },
      { ink: 0xffaabbcc, first: 1, count: 1 },
    ]);
    const smallerShorts = new Int16Array(smaller.data);
    assert.strictEqual(smallerShorts[0], 5);
    assert.strictEqual(smallerShorts[tileBytes / 2], 15);
  });
});
