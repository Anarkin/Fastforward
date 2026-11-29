import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { typedLayout } from '../../../../../tools/canvas/page/typedLayout';
import { typingKeyed } from '../../../../../tools/canvas/page/typingKeys';
import type { Caret } from '../../../../../tools/canvas/page/typing';
import type { Board } from '../../../../../tools/canvas/shared/board';
import type { KeyEvent } from '../../../../../lib/page/shortcuts';
import { element } from '../../../../helpers/fixtures';
import { keyPress } from '../../../../helpers/keys';

const unit = { width: 7, height: 18 };

const lines = Array.from({ length: 12 }, (_, at) => `l${at}`).join('\n');

const boardOf = (text: string): Board => ({
  nodes: [
    {
      id: 'note',
      type: 'text',
      text,
      x: 0,
      y: 0,
      width: 12 * unit.width,
      height: 6 * unit.height,
    },
  ],
  edges: [],
});

const target = element('DIV', true);

const pressed = (
  key: string,
  caret: Caret,
  modifiers: Partial<KeyEvent> = {},
) =>
  typingKeyed(
    keyPress(key, { target, ...modifiers }),
    caret,
    typedLayout(
      boardOf(caret.text),
      unit,
      { char: 1, of: () => 1 },
      { id: 'note', ...caret },
    ),
  );

const after = (
  key: string,
  caret: Caret,
  modifiers: Partial<KeyEvent> = {},
): Caret | string | undefined => {
  const done = pressed(key, caret, modifiers);
  return done?.kind === 'caret'
    ? {
        text: done.caret.text,
        anchor: done.caret.anchor,
        head: done.caret.head,
      }
    : done?.kind;
};

const lineStart = (line: number) =>
  lines.split('\n').slice(0, line).join('\n').length + (line > 0 ? 1 : 0);

const paged = (key: string, line: number, scroll: number) => {
  const done = typingKeyed(
    keyPress(key, { target }),
    { text: lines, anchor: lineStart(line), head: lineStart(line) },
    typedLayout(
      boardOf(lines),
      unit,
      { char: 1, of: () => 1 },
      { id: 'note', text: lines, head: lineStart(line), scroll },
    ),
  );
  return done?.kind === 'caret' ? done.caret.scroll : undefined;
};

suite('Canvas typing keys of the editor', () => {
  test('moves the caret a page of the rows the node shows up or down on Page Up and Page Down, a row less than it shows, selecting with Shift, as the editor pages', () => {
    const top = { text: lines, anchor: 0, head: 0 };
    assert.deepStrictEqual(after('PageDown', top), {
      text: lines,
      anchor: lineStart(3),
      head: lineStart(3),
    });
    assert.deepStrictEqual(after('PageDown', top, { shiftKey: true }), {
      text: lines,
      anchor: 0,
      head: lineStart(3),
    });
    const low = { text: lines, anchor: lineStart(7), head: lineStart(7) };
    assert.deepStrictEqual(after('PageUp', low), {
      text: lines,
      anchor: lineStart(4),
      head: lineStart(4),
    });
    assert.deepStrictEqual(after('PageUp', low, { shiftKey: true }), {
      text: lines,
      anchor: lineStart(7),
      head: lineStart(4),
    });
  });

  test('indents on Tab and outdents on Shift+Tab, the line of the caret or every line selected, as the editor does', () => {
    assert.deepStrictEqual(after('Tab', { text: '- a', anchor: 3, head: 3 }), {
      text: '- a ',
      anchor: 4,
      head: 4,
    });
    assert.deepStrictEqual(
      after('Tab', { text: '- a\n- b', anchor: 0, head: 7 }),
      { text: '    - a\n    - b', anchor: 4, head: 15 },
    );
    assert.deepStrictEqual(
      after(
        'Tab',
        { text: '  - a\n  - b', anchor: 0, head: 11 },
        {
          shiftKey: true,
        },
      ),
      { text: '- a\n- b', anchor: 0, head: 7 },
    );
  });

  test('types no indentation and moves no line in a text of one line, as the label of a group or the URL of a link', () => {
    for (const [key, modifiers] of [
      ['Tab', {}],
      ['Tab', { shiftKey: true }],
      ['ArrowUp', { altKey: true }],
    ] as const) {
      const caret = { text: 'https://a', anchor: 8, head: 8 };
      assert.strictEqual(
        typingKeyed(
          keyPress(key, { target, ...modifiers }),
          caret,
          undefined,
          true,
        ),
        undefined,
        key,
      );
    }
  });

  test('moves the lines of the caret up and down on Alt and the arrows, as the editor does', () => {
    assert.deepStrictEqual(
      after(
        'ArrowDown',
        { text: 'a\nb\nc', anchor: 0, head: 0 },
        {
          altKey: true,
        },
      ),
      { text: 'b\na\nc', anchor: 2, head: 2 },
    );
    assert.deepStrictEqual(
      after(
        'ArrowUp',
        { text: 'a\nb\nc', anchor: 4, head: 4 },
        {
          altKey: true,
        },
      ),
      { text: 'a\nc\nb', anchor: 2, head: 2 },
    );
  });

  test('indents by a tab in a text that indents by tabs, and by four spaces otherwise, as the editor indents by default', () => {
    assert.deepStrictEqual(
      after('Enter', { text: '\tfoo', anchor: 4, head: 4 }),
      {
        text: '\tfoo\n\t',
        anchor: 6,
        head: 6,
      },
    );
    assert.deepStrictEqual(after('Tab', { text: 'ab', anchor: 0, head: 0 }), {
      text: '    ab',
      anchor: 4,
      head: 4,
    });
  });

  test('scrolls the rows a page with the caret on Page Up and Page Down, so the caret stays on the row of the box it was on, as the editor pages', () => {
    assert.deepStrictEqual(
      [paged('PageDown', 1, 0), paged('PageDown', 5, 4), paged('PageUp', 6, 5)],
      [3, 7, 2],
    );
  });

  test('starts a new line as indented as the one before on Enter, as the editor does', () => {
    assert.deepStrictEqual(
      after('Enter', { text: '  - a', anchor: 5, head: 5 }),
      {
        text: '  - a\n  ',
        anchor: 8,
        head: 8,
      },
    );
  });

  test('drops the selection on Escape before it stops typing, as Escape in the editor drops the cursors before it closes its tab', () => {
    assert.deepStrictEqual(
      after('Escape', { text: 'abc', anchor: 0, head: 2 }),
      {
        text: 'abc',
        anchor: 2,
        head: 2,
      },
    );
    assert.strictEqual(
      after('Escape', { text: 'abc', anchor: 2, head: 2 }),
      'stop',
    );
  });
});
