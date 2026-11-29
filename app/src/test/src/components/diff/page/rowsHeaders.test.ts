import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  withoutHeaders,
  type DiffRow,
} from '../../../../../components/diff/page/rows';

suite('Diff rows without headers', () => {
  test('leaves the header rows of the files out of a diff whose path its own row names above it, as the diff of two files does, and keeps every row of any other diff', () => {
    const rows: DiffRow[] = [
      { kind: 'error' },
      { kind: 'file', file: 0, path: 'a.ts', open: true, collapsible: false },
      { kind: 'skeleton' },
    ];
    assert.deepStrictEqual(withoutHeaders(rows, true), [
      { kind: 'error' },
      { kind: 'skeleton' },
    ]);
    assert.strictEqual(withoutHeaders(rows, false), rows);
  });
});
