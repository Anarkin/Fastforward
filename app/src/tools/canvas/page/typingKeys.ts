import {
  cursorDocEnd,
  cursorDocStart,
  indentLess,
  indentMore,
  insertNewlineAndIndent,
  moveLineDown,
  moveLineUp,
  selectAll,
  selectDocEnd,
  selectDocStart,
} from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type StateCommand,
  type Transaction,
} from '@codemirror/state';
import { keyPressed, type KeyEvent } from '../../../lib/page/shortcuts';
import { keptOf } from '../../../components/editing/page/plainText';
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

const lineFeedsOnly = EditorState.lineSeparator.of('\n');

function stateOf(caret: Caret): EditorState {
  return EditorState.create({
    doc: caret.text,
    selection: EditorSelection.create([
      EditorSelection.range(
        caret.anchor,
        caret.head,
        caret.goalColumn,
        undefined,
        caret.assoc,
      ),
    ]),
    extensions: [
      lineFeedsOnly,
      indentUnit.of(/^\t/m.test(caret.text) ? '\t' : '    '),
    ],
  });
}

function caretOf(state: EditorState): Caret {
  const { main } = state.selection;
  return {
    text: state.doc.toString(),
    anchor: main.anchor,
    head: main.head,
    ...keptOf(main),
  };
}

type Step = (state: EditorState) => EditorState | undefined;

const selected =
  (move: (state: EditorState) => EditorSelection): Step =>
  (state) =>
    state.update({ selection: move(state) }).state;

const commanded =
  (command: StateCommand): Step =>
  (state) => {
    let next: EditorState | undefined;
    command({
      state,
      dispatch: (transaction: Transaction) => {
        next = transaction.state;
      },
    });
    return next ?? state;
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
  ).state;
};

const deletedBy =
  (forward: boolean, word: boolean): Step =>
  (state) =>
    (word ? groupDeleted : characterDeleted)(state, forward)?.state ?? state;

function paged(
  wrapping: Wrapping,
  rows: number,
  forward: boolean,
  selects: boolean,
): Step {
  return (state) => {
    const { selection } = state;
    return state.update({
      selection: EditorSelection.create(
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
      ),
    }).state;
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
    return commanded(lines < 0 ? moveLineUp : moveLineDown);
  }
  return keyPressed(canvasKeymap.selectAllText, event) === undefined
    ? undefined
    : commanded(selectAll);
}

function sideways(event: KeyEvent): Step | undefined {
  const character = keyPressed(canvasKeymap.cursorCharacter, event);
  if (character !== undefined) {
    return selected((state) =>
      movedSideways(
        state,
        'character',
        forwardOf(character),
        selectsOf(character),
      ),
    );
  }
  const word = keyPressed(canvasKeymap.cursorWord, event);
  return word === undefined
    ? undefined
    : selected((state) =>
        movedSideways(state, 'group', forwardOf(word), selectsOf(word)),
      );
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
    return selected((state) =>
      rowMoved(state, wrapping, forwardOf(row), selectsOf(row)),
    );
  }
  const start = keyPressed(canvasKeymap.rowStart, event);
  if (start !== undefined) {
    return selected((state) =>
      rowEdgeMoved(state, wrapping, false, start === 'select'),
    );
  }
  const last = keyPressed(canvasKeymap.rowEnd, event);
  return last === undefined
    ? undefined
    : selected((state) =>
        rowEdgeMoved(state, wrapping, true, last === 'select'),
      );
}

const collapsed: Step = (state) =>
  state.update({
    selection: EditorSelection.cursor(
      state.selection.main.head,
      state.selection.main.assoc,
    ),
  }).state;

export function typingKeyed(
  event: KeyEvent,
  caret: Caret,
  layout: TypedLayout | undefined,
  oneLine = false,
): Keyed | undefined {
  const state = stateOf(caret);
  if (keyPressed(canvasKeymap.stopTyping, event) !== undefined) {
    return state.selection.main.empty
      ? { kind: 'stop' }
      : { kind: 'caret', caret: caretOf(collapsed(state) ?? state) };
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
  const page = keyPressed(canvasKeymap.cursorPage, event);
  if (page !== undefined && layout !== undefined) {
    const rows = pageRowsOf(layout.area.rows);
    const forward = forwardOf(page);
    const next = paged(
      { columns: layout.area.wrapAt, widths: layout.widths },
      rows,
      forward,
      selectsOf(page),
    )(state);
    const most = Math.max(0, layout.rows.length - layout.area.rows);
    return {
      kind: 'caret',
      caret: {
        ...caretOf(next ?? state),
        scroll: Math.max(
          0,
          Math.min(most, layout.scroll + (forward ? rows : -rows)),
        ),
      },
    };
  }
  const step = editing(event) ?? sideways(event) ?? upAndDown(event, layout);
  const next = step?.(state);
  return next === undefined
    ? undefined
    : { kind: 'caret', caret: caretOf(next) };
}
