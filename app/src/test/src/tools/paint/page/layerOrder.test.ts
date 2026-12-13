import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  droppedIndex,
  gapAt,
  reordered,
} from '../../../../../tools/paint/page/layerOrder';
import type { ImageObject } from '../../../../../tools/paint/shared/objects';

const layer = (id: string): ImageObject => ({
  id,
  type: 'image',
  assetId: 'a1',
  x: 0,
  y: 0,
  width: 1,
  height: 1,
});

const stack = ['bottom', 'middle', 'top'].map(layer);

const ids = (objects: readonly { readonly id: string }[]) =>
  objects.map((each) => each.id);

const placed = (id: string, gap: number) => {
  const from = stack.findIndex((each) => each.id === id);
  const to = droppedIndex(stack.length, from, gap);
  return to === undefined
    ? undefined
    : ids(reordered(stack, id, to)).toReversed();
};

suite('Paint layer order', () => {
  test('moves a layer to a place in the stack, the others keeping their order, and leaves the stack as it is when nothing moves', () => {
    assert.deepStrictEqual(ids(reordered(stack, 'bottom', 2)), [
      'middle',
      'top',
      'bottom',
    ]);
    assert.deepStrictEqual(ids(reordered(stack, 'top', 0)), [
      'top',
      'bottom',
      'middle',
    ]);
    assert.deepStrictEqual(ids(reordered(stack, 'middle', 99)), [
      'bottom',
      'top',
      'middle',
    ]);
    assert.strictEqual(reordered(stack, 'middle', 1), stack);
    assert.strictEqual(reordered(stack, 'gone', 0), stack);
  });

  test('finds the gap between the tiles the pointer is nearest to, from above the first to below the last', () => {
    const middles = [20, 60, 100];
    assert.deepStrictEqual(
      [-50, 19, 21, 59, 61, 101, 999].map((y) => gapAt(middles, y)),
      [0, 0, 1, 1, 2, 3, 3],
    );
    assert.strictEqual(gapAt([], 10), 0);
  });

  test('turns the gap a tile is dropped into, counted from the top of the panel, into its place in the stack, counted from the bottom, and tells the gaps beside it apart as no move', () => {
    assert.strictEqual(placed('top', 0), undefined);
    assert.strictEqual(placed('top', 1), undefined);
    assert.deepStrictEqual(placed('top', 2), ['middle', 'top', 'bottom']);
    assert.deepStrictEqual(placed('top', 3), ['middle', 'bottom', 'top']);
    assert.deepStrictEqual(placed('middle', 0), ['middle', 'top', 'bottom']);
    assert.strictEqual(placed('middle', 1), undefined);
    assert.strictEqual(placed('middle', 2), undefined);
    assert.deepStrictEqual(placed('middle', 3), ['top', 'bottom', 'middle']);
    assert.deepStrictEqual(placed('bottom', 0), ['bottom', 'top', 'middle']);
    assert.deepStrictEqual(placed('bottom', 1), ['top', 'bottom', 'middle']);
    assert.strictEqual(placed('bottom', 3), undefined);
  });
});
