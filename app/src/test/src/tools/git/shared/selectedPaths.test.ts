import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  normalizeSelection,
  sameSelectedPaths,
  selectedSet,
} from '../../../../../tools/git/shared/selectedPaths';

suite('Selected paths normalization', () => {
  test('normalizes empty, single, duplicate, and multi-path selections', () => {
    assert.deepStrictEqual(normalizeSelection(undefined, undefined), {
      path: undefined,
      paths: undefined,
    });
    assert.deepStrictEqual(normalizeSelection('a.ts', undefined), {
      path: 'a.ts',
      paths: undefined,
    });
    assert.deepStrictEqual(normalizeSelection('a.ts', []), {
      path: 'a.ts',
      paths: undefined,
    });
    assert.deepStrictEqual(normalizeSelection(undefined, ['a.ts']), {
      path: 'a.ts',
      paths: undefined,
    });
    assert.deepStrictEqual(normalizeSelection(undefined, ['a.ts', 'a.ts']), {
      path: 'a.ts',
      paths: undefined,
    });
    assert.deepStrictEqual(
      normalizeSelection('ignored.ts', ['a.ts', 'b.ts', 'a.ts']),
      {
        path: undefined,
        paths: ['a.ts', 'b.ts'],
      },
    );
  });

  test('compares optional path arrays and exposes the selected set', () => {
    assert.strictEqual(sameSelectedPaths(undefined, undefined), true);
    assert.strictEqual(
      sameSelectedPaths(['a.ts', 'b.ts'], ['a.ts', 'b.ts']),
      true,
    );
    assert.strictEqual(
      sameSelectedPaths(['a.ts', 'b.ts'], ['b.ts', 'a.ts']),
      false,
    );
    assert.strictEqual(sameSelectedPaths(['a.ts'], undefined), false);
    assert.deepStrictEqual([...selectedSet('a.ts', undefined)], ['a.ts']);
    assert.deepStrictEqual(
      [...selectedSet(undefined, ['a.ts', 'b.ts'])],
      ['a.ts', 'b.ts'],
    );
    assert.deepStrictEqual([...selectedSet(undefined, undefined)], []);
  });
});
