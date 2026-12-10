import {
  indentLess,
  indentMore,
  insertNewlineAndIndent,
  moveLineDown,
  moveLineUp,
  redo,
  simplifySelection,
  toggleComment,
  undo,
} from '@codemirror/commands';
import { indentUnit } from '@codemirror/language';
import {
  EditorSelection,
  EditorState,
  type Extension,
} from '@codemirror/state';
import {
  surfaceEvents,
  type EditorSurface,
  type SurfaceCommand,
} from './surface';
import { keyPressed } from '../../../lib/page/shortcuts';
import { editingKeymap } from './keymap';
import { nextOccurrence, occurrenceStepping } from './nextOccurrence';
import { gridOf } from './grid';
import { cursorsOnLines } from './rowSteps';

type Command = SurfaceCommand;

const indentOrInsert: Command = (view) => {
  const { state } = view;
  if (state.readOnly) {
    return false;
  }
  if (state.selection.ranges.some((range) => !range.empty)) {
    return indentMore(view);
  }
  const unit = state.facet(indentUnit);
  view.dispatch(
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
      return moved < 0 ? moveLineUp : moveLineDown;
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
