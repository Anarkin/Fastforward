import {
  cursorDocEnd,
  cursorDocStart,
  indentLess,
  indentMore,
  insertNewlineAndIndent,
  selectAll,
  selectDocEnd,
  selectDocStart,
} from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import {
  EditorSelection,
  type EditorState,
  type StateCommand,
  type Transaction,
} from '@codemirror/state';
import {
  moveLinesDown,
  moveLinesUp,
} from '../../../components/editing/page/commands';
import { keyPressed, type KeyEvent } from '../../../lib/page/shortcuts';
import {
  editedPlainly,
  offsetIn,
  plainStateOf,
} from '../../../components/editing/page/plainText';
import {
  characterDeleted,
  groupDeleted,
  movedSideways,
} from '../../../components/editing/page/textSteps';
import {
  extended,
  movedRows,
  rowEdgeMoved,
  rowMoved,
  type Wrapping,
} from '../../../components/editing/page/rowSteps';
import { canvasKeymap } from './keymap';
import type { TypedLayout } from './typedLayout';
import type { Caret } from './typing';

export type Keyed =
  | {
      readonly kind: 'caret';
      readonly caret: Caret & { readonly scroll?: number };
    }
  | { readonly kind: 'stop' };

const forwardOf = (way: string) =>
  way === 'right' ||
  way === 'selectRight' ||
  way === 'down' ||
  way === 'selectDown';

const selectsOf = (way: string) => way.startsWith('select');

const indentFor = (text: string) =>
  indentUnit.of(/^\t/m.test(text) ? '\t' : '    ');

type Step = (state: EditorState) => Transaction | EditorSelection | undefined;

const commanded =
  (command: StateCommand): Step =>
  (state) => {
    let next: Transaction | undefined;
    command({
      state,
      dispatch: (transaction: Transaction) => {
        next = transaction;
      },
    });
    return next ?? state.update({});
  };

const indentOrInsert: Step = (state) => {
  if (state.selection.ranges.some((range) => !range.empty)) {
    return commanded(indentMore)(state);
  }
  const unit = state.facet(indentUnit);
  return state.update(
    state.changeByRange((range) => {
      const line = state.doc.lineAt(range.head);
      const column = range.head - line.from;
      const inserted =
        unit === '\t' ? '\t' : ' '.repeat(unit.length - (column % unit.length));
      return {
        changes: { from: range.head, insert: inserted },
        range: EditorSelection.cursor(range.head + inserted.length),
      };
    }),
  );
};

const deletedBy =
  (forward: boolean, word: boolean): Step =>
  (state) =>
    (word ? groupDeleted : characterDeleted)(state, forward) ??
    state.update({});

function paged(
  wrapping: Wrapping,
  rows: number,
  forward: boolean,
  selects: boolean,
): Step {
  return (state) => {
    const { selection } = state;
    return EditorSelection.create(
      selection.ranges.map((range) => {
        const reached = movedRows(
          state.doc,
          wrapping,
          range,
          forward ? rows : -rows,
        );
        return selects ? extended(range, reached) : reached;
      }),
      selection.mainIndex,
    );
  };
}

const pageRowsOf = (shown: number) => Math.max(1, shown - 1);

function editing(event: KeyEvent): Step | undefined {
  if (keyPressed(canvasKeymap.newLine, event) !== undefined) {
    return commanded(insertNewlineAndIndent);
  }
  const character = keyPressed(canvasKeymap.deleteCharacter, event);
  if (character !== undefined) {
    return deletedBy(character > 0, false);
  }
  const word = keyPressed(canvasKeymap.deleteWord, event);
  if (word !== undefined) {
    return deletedBy(word > 0, true);
  }
  const indent = keyPressed(canvasKeymap.indent, event);
  if (indent !== undefined) {
    return indent > 0 ? indentOrInsert : commanded(indentLess);
  }
  const lines = keyPressed(canvasKeymap.moveLines, event);
  if (lines !== undefined) {
    return commanded(lines < 0 ? moveLinesUp : moveLinesDown);
  }
  return keyPressed(canvasKeymap.selectAllText, event) === undefined
    ? undefined
    : commanded(selectAll);
}

function sideways(event: KeyEvent): Step | undefined {
  const character = keyPressed(canvasKeymap.cursorCharacter, event);
  if (character !== undefined) {
    return (state) =>
      movedSideways(
        state,
        'character',
        forwardOf(character),
        selectsOf(character),
      );
  }
  const word = keyPressed(canvasKeymap.cursorWord, event);
  return word === undefined
    ? undefined
    : (state) =>
        movedSideways(state, 'group', forwardOf(word), selectsOf(word));
}

const toTextEnd = {
  up: cursorDocStart,
  down: cursorDocEnd,
  selectUp: selectDocStart,
  selectDown: selectDocEnd,
} as const;

function upAndDown(
  event: KeyEvent,
  layout: TypedLayout | undefined,
): Step | undefined {
  const end = keyPressed(canvasKeymap.cursorTextEnd, event);
  if (end !== undefined) {
    return commanded(toTextEnd[end]);
  }
  if (layout === undefined) {
    return undefined;
  }
  const wrapping = { columns: layout.area.wrapAt, widths: layout.widths };
  const row = keyPressed(canvasKeymap.cursorRow, event);
  if (row !== undefined) {
    return (state) => rowMoved(state, wrapping, forwardOf(row), selectsOf(row));
  }
  const start = keyPressed(canvasKeymap.rowStart, event);
  if (start !== undefined) {
    return (state) => rowEdgeMoved(state, wrapping, false, start === 'select');
  }
  const last = keyPressed(canvasKeymap.rowEnd, event);
  return last === undefined
    ? undefined
    : (state) => rowEdgeMoved(state, wrapping, true, last === 'select');
}

export function typingKeyed(
  event: KeyEvent,
  caret: Caret,
  layout: TypedLayout | undefined,
  oneLine = false,
): Keyed | undefined {
  if (keyPressed(canvasKeymap.stopTyping, event) !== undefined) {
    const { state, starts } = plainStateOf(caret);
    const { main } = state.selection;
    if (main.empty) {
      return { kind: 'stop' };
    }
    const at = offsetIn(state, starts, main.head);
    return {
      kind: 'caret',
      caret: {
        text: caret.text,
        anchor: at,
        head: at,
        ...(main.assoc !== 0 && { assoc: main.assoc }),
      },
    };
  }
  if (oneLine && keyPressed(canvasKeymap.newLine, event) !== undefined) {
    return { kind: 'stop' };
  }
  if (
    oneLine &&
    (keyPressed(canvasKeymap.indent, event) !== undefined ||
      keyPressed(canvasKeymap.moveLines, event) !== undefined)
  ) {
    return undefined;
  }
  const indent = indentFor(caret.text);
  const page = keyPressed(canvasKeymap.cursorPage, event);
  if (page !== undefined && layout !== undefined) {
    const rows = pageRowsOf(layout.area.rows);
    const forward = forwardOf(page);
    const next = editedPlainly(
      caret,
      paged(
        { columns: layout.area.wrapAt, widths: layout.widths },
        rows,
        forward,
        selectsOf(page),
      ),
      indent,
    );
    const most = Math.max(0, layout.rows.length - layout.area.rows);
    return {
      kind: 'caret',
      caret: {
        ...next,
        scroll: Math.max(
          0,
          Math.min(most, layout.scroll + (forward ? rows : -rows)),
        ),
      },
    };
  }
  const step = editing(event) ?? sideways(event) ?? upAndDown(event, layout);
  if (step === undefined) {
    return undefined;
  }
  let handled = false;
  const next = editedPlainly(
    caret,
    (state) => {
      const done = step(state);
      if (done !== undefined) {
        handled = true;
      }
      return done;
    },
    indent,
  );
  return handled ? { kind: 'caret', caret: next } : undefined;
}
