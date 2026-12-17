import {
  cursorDocEnd,
  cursorDocStart,
  selectDocEnd,
  selectDocStart,
} from '@codemirror/commands';
import {
  EditorSelection,
  type Extension,
  type SelectionRange,
} from '@codemirror/state';
import {
  surfaceEvents,
  type EditorSurface,
  type SurfaceCommand,
} from './surface';
import { movedSideways, type Sideways } from './textSteps';
import { keyPressed } from '../../../lib/page/shortcuts';
import type { RowFollower } from '../../../lib/page/rowScroll';
import { editingKeymap } from './keymap';
import { cellAt, gridOf, type Grid } from './grid';
import { revealAcross } from './reveal';
import {
  extended,
  movedRows,
  rowMoved,
  rowStart,
  selectionMoved,
} from './rowSteps';

type CursorMove = 'up' | 'down' | 'selectUp' | 'selectDown';

type SidewaysMove = 'left' | 'right' | 'selectLeft' | 'selectRight';

type Follower = (view: EditorSurface) => RowFollower | undefined;

type Command = SurfaceCommand;

function moved(
  view: EditorSurface,
  selects: boolean,
  move: (range: SelectionRange, grid: Grid) => SelectionRange,
): boolean {
  const grid = gridOf(view);
  if (grid === undefined) {
    return true;
  }
  dispatched(
    view,
    selectionMoved(view.state, selects, (range) => move(range, grid)),
  );
  return true;
}

function dispatched(view: EditorSurface, next: EditorSelection): void {
  const { selection } = view.state;
  if (!next.eq(selection, true)) {
    view.dispatch({
      selection: next,
      scrollIntoView: true,
      userEvent: 'select',
    });
  }
}

const forwards = (move: CursorMove) => move === 'down' || move === 'selectDown';

const selecting = (move: CursorMove) =>
  move === 'selectUp' || move === 'selectDown';

const byRow =
  (move: CursorMove): Command =>
  (view) => {
    const grid = gridOf(view);
    if (grid !== undefined) {
      dispatched(
        view,
        rowMoved(view.state, grid, forwards(move), selecting(move)),
      );
    }
    return true;
  };

const sideways =
  (by: Sideways, move: SidewaysMove): Command =>
  (view) => {
    const { state } = view;
    const next = movedSideways(
      state,
      by,
      move === 'right' || move === 'selectRight',
      move === 'selectLeft' || move === 'selectRight',
    );
    if (!next.eq(state.selection, true)) {
      view.dispatch({
        selection: next,
        scrollIntoView: true,
        userEvent: 'select',
      });
    }
    return true;
  };

const toRowStart =
  (how: 'move' | 'select'): Command =>
  (view) =>
    moved(view, how === 'select', (range, grid) =>
      rowStart(view.state.doc, grid, range),
    );

const toFileEnd: Readonly<Record<CursorMove, Command>> = {
  up: cursorDocStart,
  down: cursorDocEnd,
  selectUp: selectDocStart,
  selectDown: selectDocEnd,
};

export function pageRows(viewHeight: number, row: number): number {
  return row > 0 ? Math.max(1, Math.floor(viewHeight / row) - 1) : 1;
}

interface Scroller {
  readonly getBoundingClientRect: () => {
    readonly top: number;
    readonly height: number;
  };
  readonly scrollTop: number;
}

export function pageOf(scroller: Scroller, row: number): number {
  return pageRows(scroller.getBoundingClientRect().height, row);
}

export function cursorShown(
  scroller: Scroller,
  cursor: { readonly top: number; readonly height: number },
  top: number,
): boolean {
  const box = scroller.getBoundingClientRect();
  const above = cursor.top - box.top + scroller.scrollTop - top;
  return above > -1 && above + cursor.height < box.height + 1;
}

function shownAt(view: EditorSurface, grid: Grid, top: number): boolean {
  const { main } = view.state.selection;
  const cursor = cellAt(view, grid, main.head, main.assoc || 1);
  return cursorShown(view.scrollDOM, cursor, top);
}

function byPage(move: CursorMove, follower: Follower): Command {
  const forward = forwards(move);
  const selects = selecting(move);
  return (view) => {
    const grid = gridOf(view);
    if (grid === undefined) {
      return true;
    }
    const { selection } = view.state;
    const rows = pageOf(view.scrollDOM, grid.rowHeight);
    const page = rows * grid.rowHeight;
    const next = EditorSelection.create(
      selection.ranges.map((range) => {
        const reached = movedRows(
          view.state.doc,
          grid,
          range,
          forward ? rows : -rows,
        );
        return selects ? extended(range, reached) : reached;
      }),
      selection.mainIndex,
    );
    if (next.eq(selection, true)) {
      return true;
    }
    const following = follower(view);
    const kept =
      following !== undefined && shownAt(view, grid, following.aim());
    view.dispatch({
      selection: next,
      scrollIntoView: !kept,
      userEvent: 'select',
    });
    if (kept) {
      following.scrollTo(following.aim() + (forward ? page : -page), true);
      revealAcross(view, grid, next.main);
    }
    return true;
  };
}

export function cursorKeys(follower: Follower): Extension {
  const commandOf = (event: KeyboardEvent): Command | undefined => {
    const character = keyPressed(editingKeymap.cursorCharacter, event);
    if (character !== undefined) {
      return sideways('character', character);
    }
    const word = keyPressed(editingKeymap.cursorWord, event);
    if (word !== undefined) {
      return sideways('group', word);
    }
    const start = keyPressed(editingKeymap.rowStart, event);
    if (start !== undefined) {
      return toRowStart(start);
    }
    const row = keyPressed(editingKeymap.cursorRow, event);
    if (row !== undefined) {
      return byRow(row);
    }
    const page = keyPressed(editingKeymap.cursorPage, event);
    if (page !== undefined) {
      return byPage(page, follower);
    }
    const end = keyPressed(editingKeymap.cursorFileEnd, event);
    return end === undefined ? undefined : toFileEnd[end];
  };
  return surfaceEvents({
    keydown(event, view) {
      const command = commandOf(event);
      if (command === undefined) {
        return false;
      }
      event.preventDefault();
      command(view);
      return true;
    },
  });
}
