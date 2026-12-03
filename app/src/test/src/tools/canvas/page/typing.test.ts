import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  inserted,
  selectedText,
  soughtOf,
  type Caret,
} from '../../../../../tools/canvas/page/typing';

const at = (text: string, head: number, anchor = head): Caret => ({
  text,
  anchor,
  head,
});

const shown = ({ text, anchor, head }: Caret) => ({ text, anchor, head });

const soughtIn = (anchor: number, head: number) => ({
  text: 'plan the  plan',
  anchor,
  head,
});

suite('Canvas typing', () => {
  test('seeks the copies of the text selected in a node typed in while the setting asks, on one line and with its blanks at the ends left out, but blanks selected alone as they are, as the views seek the occurrences of a selection', () => {
    assert.deepStrictEqual(
      [
        soughtOf(soughtIn(0, 5), true),
        soughtOf(soughtIn(5, 0), true),
        soughtOf(soughtIn(8, 10), true),
        soughtOf(soughtIn(3, 3), true),
        soughtOf(soughtIn(0, 5), false),
        soughtOf(undefined, true),
      ],
      ['plan', 'plan', '  ', undefined, undefined, undefined],
    );
  });

  test('types over the text selected, the caret after what was typed', () => {
    assert.deepStrictEqual(shown(inserted(at('abc', 1), 'xy')), at('axybc', 3));
    assert.deepStrictEqual(
      shown(inserted(at('abcd', 3, 1), '-')),
      at('a-d', 2),
    );
  });

  test('gives what is selected', () => {
    assert.strictEqual(selectedText(at('abcd', 3, 1)), 'bc');
  });
});
