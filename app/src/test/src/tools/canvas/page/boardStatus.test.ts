import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { boardStatus } from '../../../../../tools/canvas/page/boardStatus';

const many = (count: number) => Array.from({ length: count }, () => ({}));

suite('Canvas status', () => {
  test('counts the nodes and then the edges of the canvas, each in a Chip of its own, and nothing before the canvas is read', () => {
    assert.deepStrictEqual(boardStatus({ nodes: many(3), edges: many(5) }), [
      '3 nodes',
      '5 edges',
    ]);
    assert.deepStrictEqual(boardStatus({ nodes: many(1), edges: many(1) }), [
      '1 node',
      '1 edge',
    ]);
    assert.deepStrictEqual(boardStatus({ nodes: [], edges: [] }), [
      '0 nodes',
      '0 edges',
    ]);
    assert.deepStrictEqual(boardStatus({ nodes: many(1234), edges: [] }), [
      '1,234 nodes',
      '0 edges',
    ]);
    assert.strictEqual(boardStatus(undefined), undefined);
  });
});
