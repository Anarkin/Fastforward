import {
  indentLess,
  indentMore,
  insertNewlineAndIndent,
  redo,
  simplifySelection,
  toggleComment,
  undo,
} from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type ChangeSpec,
  type Extension,
  type SelectionRange,
  type StateCommand,
} from '@codemirror/state';
import {
  surfaceEvents,
  type EditorSurface,
  type SurfaceCommand,
} from './surface';
import { currentCellTable } from '../../../lib/page/cellTable';
import { columnAt } from '../../../lib/page/columns';
import { keyPressed } from '../../../lib/page/shortcuts';
import {
  cellWidthsOf,
  widthsFor,
  withTabSize,
} from '../../../lib/page/textWidths';
import { editingKeymap } from './keymap';
import { drawnTabSize } from './indent';
import { nextOccurrence, occurrenceStepping } from './nextOccurrence';
import { gridOf } from './grid';
import { cursorsOnLines } from './rowSteps';

type Command = SurfaceCommand;

interface LineBlock {
  readonly from: number;
  to: number;
  readonly ranges: SelectionRange[];
}

function selectedLineBlocks(state: EditorState): LineBlock[] {
  const blocks: LineBlock[] = [];
  let upto = -1;
  for (const range of state.selection.ranges) {
    const startLine = state.doc.lineAt(range.from);
    let endLine = state.doc.lineAt(range.to);
    if (!range.empty && range.to === endLine.from) {
      endLine = state.doc.lineAt(range.to - 1);
    }
    if (upto >= startLine.number) {
      const prev = blocks.at(-1);
      if (prev !== undefined) {
        prev.to = endLine.to;
        prev.ranges.push(range);
      }
    } else {
      blocks.push({ from: startLine.from, to: endLine.to, ranges: [range] });
    }
    upto = endLine.number + 1;
  }
  return blocks;
}

function moveLines(
  { state, dispatch }: Parameters<StateCommand>[0],
  forward: boolean,
): boolean {
  if (state.readOnly) {
    return false;
  }
  const changes: ChangeSpec[] = [];
  const ranges: SelectionRange[] = [];
  for (const block of selectedLineBlocks(state)) {
    if (forward ? block.to === state.doc.length : block.from === 0) {
      ranges.push(...block.ranges);
      continue;
    }
    const nextLine = state.doc.lineAt(forward ? block.to + 1 : block.from - 1);
    const size = nextLine.length + 1;
    if (forward) {
      changes.push(
        { from: block.to, to: nextLine.to },
        { from: block.from, insert: nextLine.text + state.lineBreak },
      );
      for (const range of block.ranges) {
        ranges.push(
          EditorSelection.range(
            Math.min(state.doc.length, range.anchor + size),
            Math.min(state.doc.length, range.head + size),
          ),
        );
      }
    } else {
      changes.push(
        { from: nextLine.from, to: block.from },
        { from: block.to, insert: state.lineBreak + nextLine.text },
      );
      for (const range of block.ranges) {
        ranges.push(
          EditorSelection.range(range.anchor - size, range.head - size),
        );
      }
    }
  }
  if (changes.length === 0) {
    return false;
  }
  dispatch(
    state.update({
      changes,
      scrollIntoView: true,
      selection: EditorSelection.create(
        ranges,
        Math.min(state.selection.mainIndex, ranges.length - 1),
      ),
      userEvent: 'move.line',
    }),
  );
  return true;
}

export const moveLinesUp: StateCommand = (target) => moveLines(target, false);

export const moveLinesDown: StateCommand = (target) => moveLines(target, true);

const indentOrInsert: Command = (view) => {
  const { state } = view;
  if (state.readOnly) {
    return false;
  }
  if (state.selection.ranges.some((range) => !range.empty)) {
    return indentMore(view);
  }
  const unit = state.facet(indentUnit);
  const baseWidths =
    gridOf(view)?.widths ??
    withTabSize(cellWidthsOf(currentCellTable()), drawnTabSize(state));
  view.dispatch(
    state.changeByRange((range) => {
      const line = state.doc.lineAt(range.head);
      const column = columnAt(
        line.text,
        range.head - line.from,
        0,
        widthsFor(line.text, baseWidths),
      );
      const inserted =
        unit === '\t' ? '\t' : ' '.repeat(unit.length - (column % unit.length));
      return {
        changes: { from: range.head, insert: inserted },
        range: EditorSelection.cursor(range.head + inserted.length),
      };
    }),
    { userEvent: 'input.indent', scrollIntoView: true },
  );
  return true;
};

const cursorOnLine =
  (by: number): Command =>
  (view) => {
    const grid = gridOf(view);
    const selection =
      grid && cursorsOnLines(view.state.doc, grid, view.state.selection, by);
    if (selection === undefined) {
      return false;
    }
    view.dispatch({ selection, scrollIntoView: true, userEvent: 'select' });
    return true;
  };

const selectNextOccurrence: Command = (view) => {
  const next = nextOccurrence(view.state);
  if (next === undefined) {
    return false;
  }
  view.dispatch(next);
  return true;
};

export interface SurfaceKeyActions {
  readonly find?: () => void;
  readonly replace?: () => void;
  readonly close?: () => void;
  readonly onKeyDown?: (event: KeyboardEvent, view: EditorSurface) => boolean;
}

export function escapeCloses(selection: EditorSelection): boolean {
  return selection.ranges.length === 1 && selection.main.empty;
}

const tabLeavesFor = 2000;

export function editorKeys(actions: SurfaceKeyActions): Extension {
  let tabLeavesUntil = 0;
  const commandOf = (event: KeyboardEvent): Command | undefined => {
    const indent = keyPressed(editingKeymap.indent, event);
    if (indent !== undefined) {
      return Date.now() < tabLeavesUntil
        ? undefined
        : indent > 0
          ? indentOrInsert
          : indentLess;
    }
    const moved = keyPressed(editingKeymap.moveLines, event);
    if (moved !== undefined) {
      return moved < 0 ? moveLinesUp : moveLinesDown;
    }
    const rows = keyPressed(editingKeymap.cursorRows, event);
    if (rows !== undefined) {
      return cursorOnLine(rows);
    }
    if (keyPressed(editingKeymap.undo, event) !== undefined) {
      return undo;
    }
    if (keyPressed(editingKeymap.redo, event) !== undefined) {
      return redo;
    }
    if (keyPressed(editingKeymap.newLine, event) !== undefined) {
      return insertNewlineAndIndent;
    }
    if (keyPressed(editingKeymap.comment, event) !== undefined) {
      return toggleComment;
    }
    if (keyPressed(editingKeymap.nextOccurrence, event) !== undefined) {
      return selectNextOccurrence;
    }
    if (keyPressed(editingKeymap.tabLeaves, event) !== undefined) {
      return () => {
        tabLeavesUntil = Date.now() + tabLeavesFor;
        return true;
      };
    }
    if (keyPressed(editingKeymap.singleCursor, event) !== undefined) {
      return (view) => {
        if (!escapeCloses(view.state.selection)) {
          return simplifySelection(view);
        }
        if (actions.close !== undefined) {
          actions.close();
          return true;
        }
        return false;
      };
    }
    const action =
      keyPressed(editingKeymap.find, event) !== undefined
        ? actions.find
        : keyPressed(editingKeymap.replace, event) !== undefined
          ? actions.replace
          : undefined;
    return action === undefined
      ? undefined
      : () => {
          action();
          return true;
        };
  };
  return [
    EditorState.allowMultipleSelections.of(true),
    occurrenceStepping,
    surfaceEvents({
      keydown(event, view) {
        const command = commandOf(event);
        if (command !== undefined && command(view)) {
          event.preventDefault();
          return true;
        }
        if (actions.onKeyDown?.(event, view) === true) {
          event.preventDefault();
          return true;
        }
        return false;
      },
    }),
  ];
}
