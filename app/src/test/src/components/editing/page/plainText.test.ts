import * as assert from 'node:assert';
import {
  EditorSelection,
  EditorState,
  type Transaction,
} from '@codemirror/state';
import { suite, test } from 'vitest';
import {
  editedPlainly,
  lineStartsOf,
  plainApplied,
  plainNormalized,
  plainStateOf,
  positionIn,
  safePlainOffset,
  type PlainCaret,
} from '../../../../../components/editing/page/plainText';
import {
  characterDeleted,
  groupDeleted,
  movedSideways,
} from '../../../../../components/editing/page/textSteps';

const lineFeed = String.fromCharCode(10);
const carriageReturn = String.fromCharCode(13);

const texts = [
  'one two  three',
  `one${lineFeed}two`,
  'a.b(c) d_e',
  'éte \u{1F437}x',
  `  lead${lineFeed}${lineFeed}  end `,
];

const edits = {
  backward: (state: EditorState) => characterDeleted(state, false),
  forward: (state: EditorState) => characterDeleted(state, true),
  wordBackward: (state: EditorState) => groupDeleted(state, false),
  wordForward: (state: EditorState) => groupDeleted(state, true),
  left: (state: EditorState) => movedSideways(state, 'character', false, false),
  right: (state: EditorState) => movedSideways(state, 'character', true, false),
  wordLeft: (state: EditorState) => movedSideways(state, 'group', false, true),
  wordRight: (state: EditorState) => movedSideways(state, 'group', true, true),
};

function editorDid(
  text: string,
  at: number,
  edit: (state: EditorState) => Transaction | EditorSelection | undefined,
): { text: string; anchor: number; head: number } {
  const state = EditorState.create({
    doc: text,
    selection: EditorSelection.single(at),
  });
  const done = edit(state);
  if (done instanceof EditorSelection) {
    return { text, anchor: done.main.anchor, head: done.main.head };
  }
  const reached = done === undefined ? state : done.state;
  return {
    text: reached.doc.toString(),
    anchor: reached.selection.main.anchor,
    head: reached.selection.main.head,
  };
}

const shown = ({ text, anchor, head }: PlainCaret) => ({ text, anchor, head });

suite('A plain text edited as the editor edits', () => {
  test('gives the text, the anchor and the head the editor gives for every step and delete, at every place of a text', () => {
    for (const text of texts) {
      for (let at = 0; at <= text.length; at++) {
        for (const [name, edit] of Object.entries(edits)) {
          const caret = { text, anchor: at, head: at };
          const { text: edited, anchor, head } = editedPlainly(caret, edit);
          const plain = { text: edited, anchor, head };
          const expected = editorDid(text, at, edit);
          const atCluster =
            EditorState.create({ doc: text }).doc.sliceString(0, at).length ===
            at;
          if (atCluster) {
            assert.deepStrictEqual(
              plain,
              expected,
              `${name} at ${at} of ${JSON.stringify(text)}`,
            );
          }
        }
      }
    }
  });

  test('keeps a carriage return and a line feed as one line break of the text, deleting them together and keeping every other line break as it was', () => {
    const text = `ab${carriageReturn}${lineFeed}cd${carriageReturn}${lineFeed}ef`;
    assert.deepStrictEqual(
      shown(editedPlainly({ text, anchor: 4, head: 4 }, edits.backward)),
      {
        text: `abcd${carriageReturn}${lineFeed}ef`,
        anchor: 2,
        head: 2,
      },
    );
    assert.deepStrictEqual(
      shown(editedPlainly({ text, anchor: 6, head: 6 }, edits.right)),
      { text, anchor: 8, head: 8 },
    );
    assert.deepStrictEqual(
      shown(editedPlainly({ text, anchor: 2, head: 2 }, edits.wordForward)),
      { text: `abcd${carriageReturn}${lineFeed}ef`, anchor: 2, head: 2 },
    );
  });

  test('never fuses a bare CR with an adjacent LF on edits and exposes safe offset, position, and LF normalization helpers', () => {
    const bareInsert = editedPlainly(
      { text: 'a\rb', anchor: 2, head: 2 },
      (state) =>
        state.update({
          changes: { from: 2, insert: '\n' },
          selection: EditorSelection.cursor(3),
        }),
    );
    assert.deepStrictEqual(shown(bareInsert), {
      text: 'a\n\nb',
      anchor: 3,
      head: 3,
    });

    const bareDelete = editedPlainly(
      { text: 'a\rx\nb', anchor: 3, head: 3 },
      edits.backward,
    );
    assert.deepStrictEqual(shown(bareDelete), {
      text: 'a\n\nb',
      anchor: 2,
      head: 2,
    });

    assert.strictEqual(safePlainOffset('ab\r\ncd', 3), 2);
    assert.strictEqual(safePlainOffset('ab\r\ncd', -5), 0);
    assert.strictEqual(safePlainOffset('ab\r\ncd', 99), 6);

    assert.deepStrictEqual(
      shown(plainNormalized({ text: 'ab\r\nc\rd', anchor: 3, head: 7 })),
      { text: 'ab\nc\nd', anchor: 2, head: 6 },
    );

    const { state, starts } = plainStateOf({
      text: 'ab\r\ncd',
      anchor: 4,
      head: 4,
    });
    assert.deepStrictEqual(starts, lineStartsOf('ab\r\ncd'));
    assert.strictEqual(positionIn(state, starts, 3), 2);
    assert.strictEqual(positionIn(state, starts, 4), 3);
    const noop = state.update({ selection: EditorSelection.cursor(2) });
    assert.deepStrictEqual(shown(plainApplied('ab\r\ncd', starts, noop)), {
      text: 'ab\r\ncd',
      anchor: 2,
      head: 2,
    });
  });
});
