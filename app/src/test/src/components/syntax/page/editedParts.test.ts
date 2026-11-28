import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { partsAfter } from '../../../../../components/syntax/page/editedParts';
import {
  packedPart,
  partLines,
} from '../../../../../components/syntax/page/parts';
import type { SyntaxRange } from '../../../../../components/syntax/page/engine';

const line = (kind: SyntaxRange['kind'], end: number): SyntaxRange[] => [
  { start: 0, end, kind },
];

const lines = [line('keyword', 1), line('string', 2), line('comment', 3)];

const shown = (part: ReturnType<typeof partsAfter>[number]) => ({
  from: part.from,
  lines: partLines(part),
  done: part.done,
});

suite('Colors of edited lines', () => {
  test('moves the lines of colors worked out before edits the worker had not seen to where the edits put them, leaving out those an edit replaced, which the worker colors again', () => {
    const part = packedPart(lines, 4, true);
    assert.deepStrictEqual(partsAfter(part, []).map(shown), [
      { from: 4, lines, done: true },
    ]);
    assert.deepStrictEqual(
      partsAfter(part, [{ from: 0, removed: 1, added: 3 }]).map(shown),
      [{ from: 6, lines, done: true }],
    );
    assert.deepStrictEqual(
      partsAfter(part, [{ from: 5, removed: 1, added: 2 }]).map(shown),
      [
        { from: 4, lines: [lines[0]], done: false },
        { from: 7, lines: [lines[2]], done: true },
      ],
    );
    assert.deepStrictEqual(
      partsAfter(part, [
        { from: 9, removed: 0, added: 1 },
        { from: 4, removed: 3, added: 0 },
      ]).map(shown),
      [],
    );
  });
});
