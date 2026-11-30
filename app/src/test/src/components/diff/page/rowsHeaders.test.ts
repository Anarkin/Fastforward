import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  openFiles,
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

  test('takes the files to color from the header rows before they are left out, so the code of a diff whose path its own row names is colored too, as it lost its colors once its headers went', () => {
    const rows: DiffRow[] = [
      { kind: 'file', file: 0, path: 'a.cs', open: true, collapsible: false },
      { kind: 'file', file: 1, path: 'b.cs', open: false, collapsible: true },
      { kind: 'skeleton' },
    ];
    assert.deepStrictEqual([...openFiles(rows)], [0]);
  });
});
