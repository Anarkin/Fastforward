import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { closeBrackets } from '@codemirror/autocomplete';
import {
  EditorSelection,
  EditorState,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { bracketsClose } from '../../../../../components/editing/page/typed';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import {
  differing,
  InputSession,
  type InputHost,
} from '../../../../../components/editing/page/inputSession';
import type {
  TextContext,
  TextUpdate,
} from '../../../../../lib/page/textContext';

class FakeEditContext implements TextContext {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  private readonly events = new EventEmitter();

  constructor(init: {
    readonly text: string;
    readonly selectionStart: number;
    readonly selectionEnd: number;
  }) {
    this.text = init.text;
    this.selectionStart = init.selectionStart;
    this.selectionEnd = init.selectionEnd;
  }

  updateText(rangeStart: number, rangeEnd: number, text: string): void {
    if (
      rangeStart < 0 ||
      rangeEnd < rangeStart ||
      rangeEnd > this.text.length
    ) {
      throw new RangeError(
        `Invalid range [${rangeStart}, ${rangeEnd}] for length ${this.text.length}`,
      );
    }
    this.text =
      this.text.slice(0, rangeStart) + text + this.text.slice(rangeEnd);
  }

  updateSelection(start: number, end: number): void {
    if (
      start < 0 ||
      end < 0 ||
      start > this.text.length ||
      end > this.text.length
    ) {
      throw new RangeError(
        `Invalid selection (${start}, ${end}) for length ${this.text.length}`,
      );
    }
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  updateControlBounds(): void {}
  updateSelectionBounds(): void {}
  updateCharacterBounds(): void {}
  characterBounds(): DOMRect[] {
    return [];
  }

  addEventListener: TextContext['addEventListener'] = (kind, listener) => {
    this.events.on(kind, listener);
  };

  removeEventListener: TextContext['removeEventListener'] = (
    kind,
    listener,
  ) => {
    this.events.off(kind, listener);
  };

  fireTextUpdate(
    updateRangeStart: number,
    updateRangeEnd: number,
    text: string,
    selectionStart: number,
    selectionEnd: number,
  ): void {
    this.text =
      this.text.slice(0, updateRangeStart) +
      text +
      this.text.slice(updateRangeEnd);
    this.selectionStart = selectionStart;
    this.selectionEnd = selectionEnd;
    const event: TextUpdate = Object.assign(new Event('textupdate'), {
      updateRangeStart,
      updateRangeEnd,
      text,
      selectionStart,
      selectionEnd,
    });
    this.events.emit('textupdate', event);
  }
}

function createSession(
  initial: EditorState,
  transform?: (
    state: EditorState,
    change: Transaction | TransactionSpec,
  ) => Transaction,
) {
  const dom = new JSDOM('<!doctype html><div></div>');
  Object.defineProperty(dom.window, 'EditContext', {
    configurable: true,
    value: FakeEditContext,
  });
  const element = dom.window.document.querySelector('div');
  assert.ok(element);
  let state = initial;
  const host: InputHost = {
    get state() {
      return state;
    },
    element,
    dispatch: (change) => {
      const startState = state;
      const transaction = transform
        ? transform(state, change)
        : change instanceof Object && 'startState' in change
          ? change
          : state.update(change);
      state = transaction.state;
      session.update({
        state,
        startState,
        transactions: [transaction],
        changes: transaction.changes,
        docChanged: transaction.docChanged,
        selectionSet: transaction.selection !== undefined,
        geometryChanged: false,
      });
    },
    cellOf: () => undefined,
    control: () => new dom.window.DOMRect(0, 0, 100, 100),
  };
  const session = new InputSession(host);
  const context = element.editContext;
  assert.ok(context instanceof FakeEditContext);
  return { session, context, getState: () => state, dispatch: host.dispatch };
}

suite('The text typed into the editor', () => {
  test('finds what changed between the text the input held and the one it holds now: what was typed, what was deleted and what was put in place of another text, and nothing where they are alike', () => {
    assert.deepStrictEqual(differing('abc', 'abXc', 3, false), {
      from: 2,
      toA: 2,
      toB: 3,
    });
    assert.deepStrictEqual(differing('abc', 'ac', 1, true), {
      from: 1,
      toA: 2,
      toB: 1,
    });
    assert.deepStrictEqual(differing('one two', 'one 2', 7, false), {
      from: 4,
      toA: 7,
      toB: 5,
    });
    assert.strictEqual(differing('same', 'same', 2, false), undefined);
  });

  test('takes a character typed or deleted in a run of the same one for the one at the cursor, as the first of the run was changed whichever the cursor stood at', () => {
    assert.deepStrictEqual(differing('aaa', 'aaaa', 1, false), {
      from: 1,
      toA: 1,
      toB: 2,
    });
    assert.deepStrictEqual(differing('aaa', 'aaaa', 3, false), {
      from: 3,
      toA: 3,
      toB: 4,
    });
    assert.deepStrictEqual(differing('aaaa', 'aaa', 2, true), {
      from: 1,
      toA: 2,
      toB: 1,
    });
  });

  test('keeps EditContext text synchronized when multi-cursor or auto-close edits modify text before and at the pending input', () => {
    const initial = EditorState.create({
      doc: 'a()b',
      selection: EditorSelection.single(3),
    });
    const { session, context, getState } = createSession(initial, (state) =>
      state.update({
        changes: [
          { from: 1, to: 1, insert: 'x' },
          { from: 3, to: 3, insert: 'x)' },
        ],
        selection: EditorSelection.cursor(6),
      }),
    );
    try {
      context.fireTextUpdate(3, 3, 'x', 4, 4);
      assert.strictEqual(getState().doc.toString(), 'ax()x)b');
      assert.strictEqual(context.text, 'ax()x)b');
    } finally {
      session.destroy();
    }
  });

  test('resets cleanly without negative indices when a selection extends outside the EditContext window', () => {
    const initial = EditorState.create({
      doc: 'a'.repeat(25_000),
      selection: EditorSelection.single(100, 20_000),
    });
    const { session, context, getState } = createSession(initial);
    try {
      context.fireTextUpdate(0, 10_000, 'X', 1, 1);
      assert.strictEqual(getState().doc.sliceString(99, 102), 'aXa');
      assert.ok(context.text.includes('aXa'));
    } finally {
      session.destroy();
    }

    const readOnly = EditorState.create({
      doc: 'a'.repeat(25_000),
      selection: EditorSelection.single(100, 20_000),
      extensions: [EditorState.readOnly.of(true)],
    });
    const readonlySession = createSession(readOnly);
    try {
      readonlySession.context.fireTextUpdate(0, 10_000, 'X', 1, 1);
      assert.strictEqual(readonlySession.getState().doc.length, 25_000);
      assert.strictEqual(readonlySession.context.text, 'a'.repeat(15_000));
    } finally {
      readonlySession.session.destroy();
    }
  });

  test('clamps selection against shrunk length after a deletion rather than adding deleted length', () => {
    const initial = EditorState.create({
      doc: 'abcdef',
      selection: EditorSelection.single(0, 5),
    });
    let receivedSelection: EditorSelection | undefined;
    const { session, context } = createSession(initial, (state, change) => {
      const tx =
        change instanceof Object && 'startState' in change
          ? change
          : state.update(change);
      receivedSelection = tx.selection;
      return tx;
    });
    try {
      context.fireTextUpdate(0, 5, 'x', 5, 5);
      assert.strictEqual(receivedSelection?.main.head, 2);
    } finally {
      session.destroy();
    }
  });

  test('types over every selection, also where what is typed starts or ends as what is selected, as only the main one changed or every cursor but it was dropped', () => {
    for (const [word, typed] of [
      ['i', 'index'],
      ['count', 'total'],
      ['one', 'one'],
      ['ab', 'cab'],
      ['x', 'y'],
    ]) {
      const starts = [0, word.length + 3, 2 * (word.length + 3)];
      const initial = EditorState.create({
        doc: [word, word, word].join(' + '),
        selection: EditorSelection.create(
          starts.map((at) => EditorSelection.range(at, at + word.length)),
          2,
        ),
        extensions: [EditorState.allowMultipleSelections.of(true)],
      });
      const { session, context, getState } = createSession(initial);
      try {
        for (const character of typed) {
          const { main } = getState().selection;
          context.fireTextUpdate(
            main.from,
            main.to,
            character,
            main.from + 1,
            main.from + 1,
          );
        }
        assert.strictEqual(
          getState().doc.toString(),
          [typed, typed, typed].join(' + '),
        );
        assert.strictEqual(getState().selection.ranges.length, 3);
        assert.strictEqual(context.text, getState().doc.toString());
      } finally {
        session.destroy();
      }
    }
  });

  test('replaces selections extending outside the EditContext window cleanly without corrupting cursor or text', () => {
    const big = 'a'.repeat(25_000);
    for (const [anchor, head] of [
      [0, big.length],
      [big.length, 0],
    ] as const) {
      const initial = EditorState.create({
        doc: big,
        selection: EditorSelection.single(anchor, head),
      });
      const { session, context, getState } = createSession(initial);
      try {
        context.fireTextUpdate(0, context.text.length, 'h', 1, 1);
        assert.strictEqual(getState().doc.toString(), 'h');
        assert.strictEqual(getState().selection.main.head, 1);
        for (const ch of 'ello') {
          const at = getState().selection.main.head;
          context.fireTextUpdate(at, at, ch, at + 1, at + 1);
        }
        assert.strictEqual(getState().doc.toString(), 'hello');
        assert.strictEqual(getState().selection.main.head, 5);
      } finally {
        session.destroy();
      }
    }
  });

  test('passes full single-cursor selection replacement intact to closeBrackets instead of shrinking via differing', () => {
    const initial = EditorState.create({
      doc: '(bar)',
      selection: EditorSelection.single(0, 5),
      extensions: [closeBrackets(), bracketsClose.of(true)],
    });
    const { session, context, getState } = createSession(initial);
    try {
      context.fireTextUpdate(0, 5, '(', 1, 1);
      assert.strictEqual(getState().doc.toString(), '((bar))');
      assert.strictEqual(getState().selection.main.from, 1);
      assert.strictEqual(getState().selection.main.to, 6);
    } finally {
      session.destroy();
    }
  });

  test('keeps a drifted IME composition alive across subsequent textupdate events without reverting or resetting EditContext', () => {
    const initial = EditorState.create({
      doc: 'hello',
      selection: EditorSelection.single(5),
    });
    let updateTextCalls = 0;
    let updateSelectionCalls = 0;
    const { session, context, getState, dispatch } = createSession(initial);
    const realUpdateText = context.updateText.bind(context);
    const realUpdateSelection = context.updateSelection.bind(context);
    try {
      const start = new Event('compositionstart');
      Reflect.get(context, 'events').emit('compositionstart', start);
      context.fireTextUpdate(5, 5, 'n', 6, 6);
      assert.strictEqual(getState().doc.toString(), 'hellon');

      dispatch({ changes: { from: 0, to: 0, insert: '>>' } });
      assert.strictEqual(getState().doc.toString(), '>>hellon');

      context.updateText = (from, to, text) => {
        updateTextCalls += 1;
        realUpdateText(from, to, text);
      };
      context.updateSelection = (from, to) => {
        updateSelectionCalls += 1;
        realUpdateSelection(from, to);
      };

      context.fireTextUpdate(5, 6, 'に', 6, 6);
      context.fireTextUpdate(5, 6, 'にほ', 7, 7);
      assert.strictEqual(updateTextCalls, 0);
      assert.strictEqual(updateSelectionCalls, 0);
      assert.strictEqual(context.text, 'helloにほ');
      assert.strictEqual(getState().doc.toString(), '>>helloにほ');

      Reflect.get(context, 'events').emit(
        'compositionend',
        new Event('compositionend'),
      );
      assert.strictEqual(context.text, '>>helloにほ');
    } finally {
      session.destroy();
    }
  });

  test('shifts drifted composition anchor forward on external insert at editorBase and clamps no-op textupdate selection after truncation', () => {
    const atStart = createSession(
      EditorState.create({
        doc: 'hello',
        selection: EditorSelection.single(0),
      }),
    );
    try {
      Reflect.get(atStart.context, 'events').emit(
        'compositionstart',
        new Event('compositionstart'),
      );
      atStart.context.fireTextUpdate(0, 0, 'n', 1, 1);
      assert.strictEqual(atStart.getState().doc.toString(), 'nhello');

      atStart.dispatch({ changes: { from: 0, to: 0, insert: '>>' } });
      assert.strictEqual(atStart.getState().doc.toString(), '>>nhello');

      atStart.context.fireTextUpdate(0, 1, 'に', 1, 1);
      assert.strictEqual(atStart.getState().doc.toString(), '>>にhello');
    } finally {
      atStart.session.destroy();
    }

    const truncated = createSession(
      EditorState.create({
        doc: '0123456789',
        selection: EditorSelection.single(5),
      }),
    );
    try {
      Reflect.get(truncated.context, 'events').emit(
        'compositionstart',
        new Event('compositionstart'),
      );
      truncated.context.fireTextUpdate(5, 5, 'n', 6, 6);
      assert.strictEqual(truncated.getState().doc.toString(), '01234n56789');

      truncated.dispatch({ changes: { from: 7, to: 11, insert: '' } });
      assert.strictEqual(truncated.getState().doc.toString(), '01234n5');

      assert.doesNotThrow(() => {
        truncated.context.fireTextUpdate(5, 6, 'n', 9, 9);
      });
      assert.strictEqual(truncated.getState().selection.main.head, 7);
    } finally {
      truncated.session.destroy();
    }
  });
});
