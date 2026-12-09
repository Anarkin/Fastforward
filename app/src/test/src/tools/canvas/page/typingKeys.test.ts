import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { placeOf, rowsOf } from '../../../../../tools/canvas/page/nodeText';
import { typedLayout } from '../../../../../tools/canvas/page/typedLayout';
import { typingKeyed } from '../../../../../tools/canvas/page/typingKeys';
import type { Caret } from '../../../../../tools/canvas/page/typing';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { element } from '../../../../helpers/fixtures';
import { keyPress } from '../../../../helpers/keys';

const unit = { width: 7, height: 18 };

const text = 'ab cd ef';

const board: Board = {
  nodes: [
    {
      id: 'note',
      type: 'text',
      text,
      x: 0,
      y: 0,
      width: 9 * unit.width,
      height: 6 * unit.height,
    },
  ],
  edges: [],
};

const target = element('DIV', true);

const at = (head: number, anchor = head): Caret => ({ text, anchor, head });

const keyed = (
  key: string,
  caret: Caret,
  modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {},
) =>
  typingKeyed(
    keyPress(key, { target, ...modifiers }),
    caret,
    typedLayout(
      board,
      unit,
      { char: 1, of: () => 1 },
      { id: 'note', ...caret },
    ),
  );

const typedBy = (
  key: string,
  caret: Caret,
  modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {},
) => {
  const done = keyed(key, caret, modifiers);
  return done?.kind === 'caret'
    ? {
        kind: done.kind,
        caret: {
          text: done.caret.text,
          anchor: done.caret.anchor,
          head: done.caret.head,
        },
      }
    : done;
};

const moved = (
  key: string,
  caret: Caret,
  modifiers: { ctrlKey?: boolean; shiftKey?: boolean } = {},
) => {
  const done = keyed(key, caret, modifiers);
  return done?.kind === 'caret'
    ? [done.caret.anchor, done.caret.head]
    : undefined;
};

suite('Canvas typing keys', () => {
  test('stops typing a text of one line, as the label of a group, on Enter rather than breaking its line', () => {
    assert.deepStrictEqual(
      typingKeyed(keyPress('Enter', { target }), at(2), undefined, true),
      { kind: 'stop' },
    );
  });

  test('stops typing on Escape, and leaves the characters typed to the text context of the browser', () => {
    assert.deepStrictEqual(keyed('Escape', at(0)), { kind: 'stop' });
    assert.strictEqual(keyed('x', at(0)), undefined);
    assert.strictEqual(keyed(' ', at(0)), undefined);
  });

  test('starts a new line on Enter, dropping the blanks after the caret as the editor does, and deletes a character or a word on Backspace and Delete', () => {
    assert.deepStrictEqual(typedBy('Enter', at(2)), {
      kind: 'caret',
      caret: { text: 'ab\ncd ef', anchor: 3, head: 3 },
    });
    assert.deepStrictEqual(typedBy('Backspace', at(2)), {
      kind: 'caret',
      caret: { text: 'a cd ef', anchor: 1, head: 1 },
    });
    assert.deepStrictEqual(typedBy('Delete', at(8, 5), {}), {
      kind: 'caret',
      caret: { text: 'ab cd', anchor: 5, head: 5 },
    });
    assert.deepStrictEqual(typedBy('Backspace', at(5), { ctrlKey: true }), {
      kind: 'caret',
      caret: { text: 'ab  ef', anchor: 3, head: 3 },
    });
  });

  test('moves the caret across, up and down the rows the node wraps its text onto, to the ends of a row, past the blank a wrapped row hangs as the editor goes, or of the text, selecting with Shift, and selects the whole text on Mod+A', () => {
    assert.deepStrictEqual(moved('ArrowRight', at(0)), [1, 1]);
    assert.deepStrictEqual(
      moved('ArrowRight', at(0), { shiftKey: true }),
      [0, 1],
    );
    assert.deepStrictEqual(
      moved('ArrowRight', at(0), { ctrlKey: true }),
      [2, 2],
    );
    assert.deepStrictEqual(moved('ArrowDown', at(1)), [4, 4]);
    assert.deepStrictEqual(moved('ArrowUp', at(7), { shiftKey: true }), [7, 4]);
    assert.deepStrictEqual(moved('End', at(1)), [3, 3]);
    assert.deepStrictEqual(moved('Home', at(7)), [6, 6]);
    assert.deepStrictEqual(moved('End', at(1), { ctrlKey: true }), [8, 8]);
    assert.deepStrictEqual(moved('a', at(3), { ctrlKey: true }), [0, 8]);
  });

  test('treats CRLF and CR breaks as single line breaks so carets never land inside CRLF and edits never leave bare CR', () => {
    const crlf = 'ab\r\ncd\r\nef';
    const crlfBoard: Board = {
      nodes: [
        {
          id: 'note',
          type: 'text',
          text: crlf,
          x: 0,
          y: 0,
          width: 12 * unit.width,
          height: 6 * unit.height,
        },
      ],
      edges: [],
    };
    const widths = { char: 1, of: () => 1 };
    const step = (
      key: string,
      caret: Caret,
      modifiers: {
        ctrlKey?: boolean;
        shiftKey?: boolean;
        altKey?: boolean;
      } = {},
    ) => {
      const done = typingKeyed(
        keyPress(key, { target, ...modifiers }),
        caret,
        typedLayout(crlfBoard, unit, widths, { id: 'note', ...caret }),
      );
      assert.ok(done?.kind === 'caret');
      const rows = rowsOf(done.caret.text, undefined, widths);
      assert.ok(placeOf(rows, done.caret.head, widths) !== undefined);
      assert.ok(placeOf(rows, done.caret.anchor, widths) !== undefined);
      return {
        text: done.caret.text,
        anchor: done.caret.anchor,
        head: done.caret.head,
      };
    };

    assert.deepStrictEqual(
      step('ArrowRight', { text: crlf, anchor: 2, head: 2 }),
      {
        text: crlf,
        anchor: 4,
        head: 4,
      },
    );
    assert.deepStrictEqual(
      step('ArrowLeft', { text: crlf, anchor: 4, head: 4 }),
      {
        text: crlf,
        anchor: 2,
        head: 2,
      },
    );
    assert.deepStrictEqual(step('End', { text: crlf, anchor: 0, head: 0 }), {
      text: crlf,
      anchor: 2,
      head: 2,
    });
    assert.deepStrictEqual(
      step('ArrowDown', { text: crlf, anchor: 1, head: 1 }),
      {
        text: crlf,
        anchor: 5,
        head: 5,
      },
    );
    assert.deepStrictEqual(
      step('ArrowUp', { text: crlf, anchor: 5, head: 5 }),
      {
        text: crlf,
        anchor: 1,
        head: 1,
      },
    );
    assert.deepStrictEqual(
      step('Backspace', { text: crlf, anchor: 4, head: 4 }),
      {
        text: 'abcd\r\nef',
        anchor: 2,
        head: 2,
      },
    );
    assert.deepStrictEqual(step('Delete', { text: crlf, anchor: 2, head: 2 }), {
      text: 'abcd\r\nef',
      anchor: 2,
      head: 2,
    });
    const movedDown = step(
      'ArrowDown',
      { text: crlf, anchor: 0, head: 0 },
      { altKey: true },
    );
    assert.strictEqual(movedDown.text, 'cd\nab\r\nef');
    assert.deepStrictEqual([movedDown.anchor, movedDown.head], [3, 3]);

    assert.deepStrictEqual(
      step('Backspace', { text: 'ab\rcd', anchor: 3, head: 3 }),
      { text: 'abcd', anchor: 2, head: 2 },
    );
    assert.deepStrictEqual(
      step('Enter', { text: 'a\rb', anchor: 2, head: 2 }),
      { text: 'a\n\nb', anchor: 3, head: 3 },
    );
    assert.deepStrictEqual(
      step('Backspace', { text: 'a\rx\nb', anchor: 3, head: 3 }),
      { text: 'a\n\nb', anchor: 2, head: 2 },
    );
  });
});
