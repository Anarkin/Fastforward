import * as assert from 'node:assert';
import {
  moveLineDown,
  moveLineUp,
  redo,
  toggleComment,
  undo,
} from '@codemirror/commands';
import {
  Compartment,
  EditorState,
  StateEffect,
  type Transaction,
} from '@codemirror/state';
import { suite, test } from 'vitest';
import { linesWrapped } from '../../../../../components/editing/page/surface';
import {
  bracketsClosed,
  occurrencesMarked,
  colorsOf,
  extensionsOf,
  fieldsKept,
  keptJson,
  settingsKept,
  stateOf,
} from '../../../../../tools/editor/page/setup';
import { blanksShown } from '../../../../../components/editing/page/text';
import {
  convertedTo,
  endingsChanged,
  endingsField,
  endingsSent,
} from '../../../../../tools/editor/page/endings';
import {
  drawnTabSize,
  indentShownOf,
} from '../../../../../components/editing/page/indent';
import {
  keptRestored,
  keptSent,
} from '../../../../../tools/editor/page/undecodedBytes';
import { keptPlaceholder } from '../../../../../tools/editor/shared/textMarks';
import { savingFixes } from '../../../../../tools/editor/page/saving';
import type { TextShown } from '../../../../../tools/editor/shared/protocol';
import { plainCells } from '../../../../../lib/page/cellTable';
import { defaultScrolling } from '../../../../../lib/page/scrollSettings';
import { defaultCursorLook } from '../../../../../lib/shared/cursorSettings';
import { noop } from '../../../../helpers/fixtures';

const shown = (
  text: string,
  version: number,
  extra: Partial<TextShown> = {},
): TextShown => ({
  text,
  version,
  encoding: 'utf-8',
  bom: false,
  ending: 'lf',
  strayEndings: [],
  keptBytes: [],
  ...extra,
});

function makeExtensions() {
  return extensionsOf({
    table: plainCells,
    readOnly: false,
    wrapping: new Compartment(),
    wordWrap: false,
    blanking: new Compartment(),
    showWhitespace: false,
    closing: new Compartment(),
    closesBrackets: false,
    occurring: new Compartment(),
    marksOccurrences: true,
    coloring: new Compartment(),
    colors: colorsOf('typescript', false),
    keys: {
      save: noop,
      find: noop,
      replace: noop,
      goToLine: noop,
      close: noop,
      view: noop,
      compare: noop,
    },
    scrolling: () => defaultScrolling,
    cursor: defaultCursorLook,
    onUpdate: noop,
  });
}

function roundTripped(state: EditorState): unknown {
  return JSON.parse(JSON.stringify(keptJson(state, undefined)));
}

function runCommand(
  command: typeof undo,
  state: EditorState,
): { readonly state: EditorState; readonly transactions: Transaction[] } {
  let next = state;
  const transactions: Transaction[] = [];
  command({
    state,
    dispatch: (transaction) => {
      transactions.push(transaction);
      next = transaction.state;
    },
  });
  return { state: next, transactions };
}

function commented(state: EditorState): string {
  let done = state;
  toggleComment({
    state,
    dispatch: (transaction) => {
      done = transaction.state;
    },
  });
  return done.doc.toString();
}

const marksOf = (state: EditorState) => ({
  text: state.doc.toString(),
  kept: keptSent(state),
  strays: endingsSent(state.field(endingsField)).strayEndings,
});

suite('The state of the editor', () => {
  test('keeps the wrapping, the whitespace, the closing of brackets, the marking of occurrences and the language chosen since the editor was made once the main process sends new text, as reopening in another encoding, reading again and a change on disk do', () => {
    const wrapping = new Compartment();
    const blanking = new Compartment();
    const closing = new Compartment();
    const occurring = new Compartment();
    const coloring = new Compartment();
    const extensions = extensionsOf({
      table: plainCells,
      readOnly: false,
      wrapping,
      wordWrap: false,
      blanking,
      showWhitespace: false,
      closing,
      closesBrackets: false,
      occurring,
      marksOccurrences: true,
      coloring,
      colors: colorsOf('typescript', false),
      keys: {
        save: noop,
        find: noop,
        replace: noop,
        goToLine: noop,
        close: noop,
        view: noop,
        compare: noop,
      },
      scrolling: () => defaultScrolling,
      cursor: defaultCursorLook,
      onUpdate: noop,
    });
    const wrapped = linesWrapped.of(true);
    const chosen = stateOf(shown('one', 0), undefined, extensions).update({
      effects: [
        wrapping.reconfigure(wrapped),
        blanking.reconfigure(blanksShown.of(true)),
        closing.reconfigure(bracketsClosed),
        occurring.reconfigure(occurrencesMarked(false)),
        coloring.reconfigure(colorsOf('python', false)),
      ],
    }).state;

    const next = settingsKept(
      stateOf(shown('two', 1), undefined, extensions),
      chosen,
      [wrapping, blanking, closing, occurring, coloring],
    );

    assert.strictEqual(next.doc.toString(), 'two');
    assert.strictEqual(wrapping.get(next), wrapped);
    assert.strictEqual(next.facet(linesWrapped), true);
    assert.strictEqual(next.facet(blanksShown), true);
    assert.strictEqual(closing.get(next), bracketsClosed);
    assert.deepStrictEqual(occurring.get(next), occurrencesMarked(false));
    assert.strictEqual(commented(next), '# two');
  });

  test('preserves kept undecoded bytes, indent rules, and detected line indentation across tab reuse reconfiguration', () => {
    const extensions = makeExtensions();
    const initial = stateOf(
      shown(`a${keptPlaceholder}b\n  c${keptPlaceholder}\n    d`, 0, {
        keptBytes: [
          { at: 1, bytes: [0xe9] },
          { at: 7, bytes: [0x80] },
        ],
        indent: '  ',
        indentFile: 'x/.editorconfig',
        tabSize: { size: 8, key: 'tab_width' },
      }),
      undefined,
      extensions,
    );
    const deleted = initial.update({ changes: { from: 0, to: 3 } }).state;

    const reused = deleted.update({
      effects: StateEffect.reconfigure.of([makeExtensions(), fieldsKept]),
    }).state;

    assert.deepStrictEqual(keptSent(reused), [{ at: 4, bytes: [0x80] }]);
    assert.strictEqual(drawnTabSize(reused), 8);
    assert.deepStrictEqual(indentShownOf(reused), {
      indent: '  ',
      lines: '  ',
      rules: {
        indent: '  ',
        indentFile: 'x/.editorconfig',
        tabSize: { size: 8, key: 'tab_width' },
      },
    });

    const undone = runCommand(undo, reused);
    assert.deepStrictEqual(keptSent(undone.state), [
      { at: 1, bytes: [0xe9] },
      { at: 7, bytes: [0x80] },
    ]);
    assert.ok(keptRestored(undone.transactions));

    const deletedAgain = undone.state.update({
      changes: { from: 0, to: 3 },
    }).state;
    const undoneAgain = runCommand(undo, deletedAgain);
    assert.deepStrictEqual(keptSent(undoneAgain.state), [
      { at: 1, bytes: [0xe9] },
      { at: 7, bytes: [0x80] },
    ]);
  });

  test('preserves stray line endings and undecoded bytes undo effects across JSON state serialization', () => {
    const extensions = makeExtensions();
    const initial = stateOf(
      shown(`a\nb${keptPlaceholder}c\nd`, 0, {
        ending: 'crlf',
        strayEndings: [{ at: 1, ending: 'lf' }],
        keptBytes: [{ at: 3, bytes: [0xe9, 0x80] }],
      }),
      undefined,
      extensions,
    );
    const edited = initial.update({ changes: { from: 0, to: 5 } }).state;
    const serialized = roundTripped(edited);

    const restored = stateOf(
      shown('\nd', 1, {
        ending: 'crlf',
        strayEndings: [],
        keptBytes: [],
      }),
      serialized,
      makeExtensions(),
    );

    const undone = runCommand(undo, restored);
    assert.strictEqual(
      undone.state.doc.toString(),
      `a\nb${keptPlaceholder}c\nd`,
    );
    assert.deepStrictEqual(endingsSent(undone.state.field(endingsField)), {
      ending: 'crlf',
      strayEndings: [{ at: 1, ending: 'lf' }],
    });
    assert.ok(endingsChanged(undone.transactions));
    assert.deepStrictEqual(keptSent(undone.state), [
      { at: 3, bytes: [0xe9, 0x80] },
    ]);
    assert.ok(keptRestored(undone.transactions));
  });

  test('preserves line-ending conversion undo and redo effects across JSON state serialization even after later edits', () => {
    const initial = stateOf(
      shown('a\nb\nc', 0, {
        ending: 'crlf',
        strayEndings: [{ at: 1, ending: 'lf' }],
      }),
      undefined,
      makeExtensions(),
    );
    const converted = initial.update(convertedTo('lf')).state;
    const cleared = converted.update({ changes: { from: 0, to: 5 } }).state;

    const restored = stateOf(
      shown('', 2, { ending: 'lf', strayEndings: [] }),
      roundTripped(cleared),
      makeExtensions(),
    );
    const afterTextUndo = runCommand(undo, restored);
    assert.strictEqual(afterTextUndo.state.doc.toString(), 'a\nb\nc');
    assert.deepStrictEqual(
      endingsSent(afterTextUndo.state.field(endingsField)),
      { ending: 'lf', strayEndings: [] },
    );

    const afterConvertUndo = runCommand(undo, afterTextUndo.state);
    assert.deepStrictEqual(
      endingsSent(afterConvertUndo.state.field(endingsField)),
      { ending: 'crlf', strayEndings: [{ at: 1, ending: 'lf' }] },
    );
    assert.ok(endingsChanged(afterConvertUndo.transactions));

    const restoredUndone = stateOf(
      shown('a\nb\nc', 4, {
        ending: 'crlf',
        strayEndings: [{ at: 1, ending: 'lf' }],
      }),
      roundTripped(afterConvertUndo.state),
      makeExtensions(),
    );
    const redone = runCommand(redo, restoredUndone);
    assert.deepStrictEqual(endingsSent(redone.state.field(endingsField)), {
      ending: 'lf',
      strayEndings: [],
    });
    assert.ok(endingsChanged(redone.transactions));
  });

  test('omits historyEffects when no custom effects exist and falls back cleanly on malformed historyEffects JSON', () => {
    const plain = stateOf(
      shown('hello', 0),
      undefined,
      makeExtensions(),
    ).update({ changes: { from: 5, insert: '!' } }).state;
    const saved = roundTripped(plain);
    assert.ok(typeof saved === 'object' && saved !== null);
    assert.strictEqual(Reflect.get(saved, 'historyEffects'), undefined);

    for (const historyEffects of [
      [],
      {
        done: [
          {
            at: 0,
            effects: [{ type: 'restoredKept', kept: [{ at: -1, bytes: [] }] }],
          },
        ],
      },
      {
        done: [
          {
            at: 0,
            effects: [
              {
                type: 'setEndings',
                ending: 'lf',
                strayEndings: [{ at: 1, ending: 'lf' }],
              },
            ],
          },
        ],
      },
      {
        done: [
          {
            at: 0,
            effects: [
              {
                type: 'restoredStrays',
                strays: [
                  { at: 1, ending: 'crlf' },
                  { at: 1, ending: 'cr' },
                ],
              },
            ],
          },
        ],
      },
      {
        done: [
          {
            at: 0,
            effects: [
              {
                type: 'restoredKept',
                kept: [
                  { at: 1, bytes: [0xe9] },
                  { at: 1, bytes: [0x80] },
                ],
              },
            ],
          },
        ],
      },
    ]) {
      const malformed = stateOf(
        shown('hello!', 1),
        { ...saved, historyEffects },
        makeExtensions(),
      );
      assert.strictEqual(malformed.doc.toString(), 'hello!');
      assert.strictEqual(
        runCommand(undo, malformed).state.doc.toString(),
        'hello!',
      );
    }
  });

  test('preserves sinceSavedField across keptJson and stateOf so save fixes run locally after reloads without dropping undo history', () => {
    const initial = stateOf(
      shown('untouched  \nline2', 0, {
        trimTrailingWhitespace: true,
        insertFinalNewline: true,
      }),
      undefined,
      makeExtensions(),
    );
    const edited = initial.update({
      changes: { from: initial.doc.length, insert: '   ' },
    }).state;
    const serialized = roundTripped(edited);

    const restored = stateOf(
      shown(edited.doc.toString(), 1, {
        trimTrailingWhitespace: true,
        insertFinalNewline: true,
      }),
      serialized,
      makeExtensions(),
    );

    const fixes = savingFixes(restored);
    assert.notStrictEqual(fixes, undefined);
    const fixed = restored.update(fixes ?? {}).state;
    assert.strictEqual(fixed.doc.toString(), 'untouched  \nline2\n');
  });

  test('keeps the bytes it could not decode and the line endings apart from the rest as lines move past each other, and once that is undone and done again, as the line nobody edited was saved with other bytes', () => {
    const text = `one\ncaf${keptPlaceholder}\nthree\nfour`;
    const kept = [{ at: 7, bytes: [0xe9] }];
    const strays = [{ at: 8, ending: 'crlf' as const }];
    const initial = stateOf(
      shown(text, 0, { keptBytes: kept, strayEndings: strays }),
      undefined,
      makeExtensions(),
    );
    const down = runCommand(moveLineDown, initial);
    assert.deepStrictEqual(marksOf(down.state), {
      text: `caf${keptPlaceholder}\none\nthree\nfour`,
      kept: [{ at: 3, bytes: [0xe9] }],
      strays: [{ at: 8, ending: 'crlf' }],
    });
    assert.ok(keptRestored(down.transactions));
    const undone = runCommand(undo, down.state);
    assert.deepStrictEqual(marksOf(undone.state), { text, kept, strays });
    assert.deepStrictEqual(
      marksOf(runCommand(redo, undone.state).state),
      marksOf(down.state),
    );

    const onThird = initial.update({ selection: { anchor: 10 } }).state;
    const up = runCommand(moveLineUp, onThird);
    assert.deepStrictEqual(marksOf(up.state), {
      text: `one\nthree\ncaf${keptPlaceholder}\nfour`,
      kept: [{ at: 13, bytes: [0xe9] }],
      strays: [{ at: 9, ending: 'crlf' }],
    });

    const toLast = runCommand(
      moveLineDown,
      stateOf(
        shown(`one\n${keptPlaceholder}`, 0, {
          keptBytes: [{ at: 4, bytes: [0x80] }],
        }),
        undefined,
        makeExtensions(),
      ),
    );
    assert.deepStrictEqual(marksOf(toLast.state), {
      text: `${keptPlaceholder}\none`,
      kept: [{ at: 0, bytes: [0x80] }],
      strays: [],
    });
  });
});
