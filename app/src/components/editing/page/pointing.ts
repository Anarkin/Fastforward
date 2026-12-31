import { widthsFor } from '../../../lib/page/textWidths';
import {
  columnsReached,
  reachEvery,
  rowsReached,
} from '../../../lib/page/dragReach';
import {
  EditorSelection,
  type EditorState,
  type Extension,
  type SelectionRange,
} from '@codemirror/state';
import {
  surfaceEvents,
  surfacePlugin,
  type EditorSurface,
  type SurfacePart,
  type SurfaceUpdate,
} from './surface';
import { charAtColumn, columnAt } from '../../../lib/page/columns';
import { clicked, released } from '../../../lib/shared/keymap';
import { editingKeymap } from './keymap';
import { pointerHeld } from './occurrences';
import { gridOf, type Grid } from './grid';
import { rowsOf } from './rowSteps';
import { wordRangeAt } from './textSteps';
import {
  charAt,
  columnIn,
  rowHolding,
} from '../../../components/cells/page/textPlaces';
import { grippedReach } from '../../../components/cells/page/textSelection';

export interface Pointed {
  readonly pos: number;
  readonly assoc: -1 | 1;
  readonly line: number;
  readonly row: number;
  readonly column: number;
}

function pointedAt(
  view: EditorSurface,
  grid: Grid,
  x: number,
  y: number,
): Pointed {
  const { doc } = view.state;
  const height = y - view.documentTop;
  const block = view.lineBlockAtHeight(height);
  const line = doc.lineAt(block.from);
  const rows = rowsOf(grid, line);
  const index = Math.min(
    rows.length - 1,
    Math.max(0, Math.floor((height - block.top) / grid.rowHeight)),
  );
  const row = rows[index];
  const column = Math.max(0, (x - grid.left) / grid.advance);
  const char =
    row === undefined ? 0 : charAt(grid.widths, line.text, row, column);
  return {
    pos: line.from + char,
    assoc:
      row !== undefined && char === row.to && index < rows.length - 1 ? -1 : 1,
    line: line.number,
    row: index,
    column,
  };
}

export function blockBetween(
  state: EditorState,
  grid: Pick<Grid, 'widths'> & { readonly columns?: number | undefined },
  from: Pick<Pointed, 'line' | 'column'> & { readonly row?: number },
  to: Pick<Pointed, 'line' | 'column'> & { readonly row?: number },
): SelectionRange[] {
  const ranges: SelectionRange[] = [];
  if (grid.columns !== undefined) {
    const fromRow = from.row ?? 0;
    const toRow = to.row ?? 0;
    const forward =
      from.line < to.line || (from.line === to.line && fromRow <= toRow);
    const firstLine = forward ? from.line : to.line;
    const firstRow = forward ? fromRow : toRow;
    const lastLine = forward ? to.line : from.line;
    const lastRow = forward ? toRow : fromRow;
    const singleRow = firstLine === lastLine && firstRow === lastRow;
    for (let number = firstLine; number <= lastLine; number++) {
      const line = state.doc.line(number);
      const rows = rowsOf({ columns: grid.columns, widths: grid.widths }, line);
      const start =
        number === firstLine ? Math.min(firstRow, rows.length - 1) : 0;
      const end =
        number === lastLine
          ? Math.min(lastRow, rows.length - 1)
          : rows.length - 1;
      for (let at = start; at <= end; at++) {
        const row = rows[at];
        if (row === undefined) {
          continue;
        }
        const anchor = charAt(grid.widths, line.text, row, from.column);
        const head = charAt(grid.widths, line.text, row, to.column);
        const reached = columnIn(grid.widths, line.text, row, row.to);
        if (
          anchor !== head ||
          singleRow ||
          (reached >= Math.min(from.column, to.column) &&
            Math.max(from.column, to.column) >= row.indent)
        ) {
          ranges.push(
            anchor === head
              ? EditorSelection.cursor(
                  line.from + head,
                  head === row.to && at < rows.length - 1 ? -1 : 1,
                )
              : EditorSelection.range(line.from + anchor, line.from + head),
          );
        }
      }
    }
    return ranges;
  }
  const first = Math.min(from.line, to.line);
  const last = Math.max(from.line, to.line);
  for (let number = first; number <= last; number++) {
    const line = state.doc.line(number);
    const widths = widthsFor(line.text, grid.widths);
    const charOf = (column: number) =>
      charAtColumn(line.text, 0, line.length, 0, column, widths);
    const anchor = charOf(from.column);
    const head = charOf(to.column);
    const reached = columnAt(line.text, line.length, 0, widths);
    if (
      anchor !== head ||
      first === last ||
      reached >= Math.min(from.column, to.column)
    ) {
      ranges.push(EditorSelection.range(line.from + anchor, line.from + head));
    }
  }
  return ranges;
}

type Grip =
  | {
      readonly kind: 'range';
      readonly anchor: number;
      readonly others: readonly SelectionRange[];
    }
  | {
      readonly kind: 'words' | 'lines';
      readonly from: number;
      readonly to: number;
    }
  | { readonly kind: 'block'; readonly from: Pointed };

interface Reaching {
  readonly getBoundingClientRect: () => {
    readonly top: number;
    readonly bottom: number;
    readonly left: number;
  };
  readonly clientWidth: number;
}

export function edgesReached(
  pointer: { readonly x: number; readonly y: number },
  scroller: Reaching,
  gutter: number,
  {
    row,
    column,
  }: { readonly row: number; readonly column: number | undefined },
): { readonly rows: number; readonly columns: number } {
  const area = scroller.getBoundingClientRect();
  return {
    rows: rowsReached(pointer.y, area.top, area.bottom, row),
    columns:
      column === undefined
        ? 0
        : columnsReached(
            pointer.x,
            area.left + gutter,
            area.left + scroller.clientWidth,
            column,
          ),
  };
}

function lineRange(state: EditorState, pos: number): SelectionRange {
  const line = state.doc.lineAt(pos);
  return EditorSelection.range(
    line.from,
    Math.min(state.doc.length, line.to + 1),
  );
}

class Pointing implements SurfacePart {
  private grip: Grip | undefined;
  private holding = false;
  private heldButton = false;
  private pointer = { x: 0, y: 0 };
  private reaching: ReturnType<typeof setInterval> | undefined;
  private reachRows = 0;
  private reachColumns = 0;

  constructor(private readonly view: EditorSurface) {}

  update(update: SurfaceUpdate): void {
    if (!update.docChanged || this.grip === undefined) {
      return;
    }
    const { grip } = this;
    if (grip.kind === 'range') {
      this.grip = {
        kind: 'range',
        anchor: update.changes.mapPos(grip.anchor),
        others: grip.others.map((range) => range.map(update.changes)),
      };
    } else if (grip.kind === 'block') {
      const pos = update.changes.mapPos(grip.from.pos);
      const line = update.state.doc.lineAt(pos);
      const grid = gridOf(this.view);
      const row =
        grid?.columns === undefined
          ? 0
          : rowHolding(rowsOf(grid, line), pos - line.from, grip.from.assoc);
      this.grip = {
        kind: 'block',
        from: {
          ...grip.from,
          pos,
          line: line.number,
          row,
        },
      };
    } else {
      this.grip = {
        kind: grip.kind,
        from: update.changes.mapPos(grip.from),
        to: update.changes.mapPos(grip.to),
      };
    }
  }

  destroy(): void {
    this.holding = false;
    this.up();
  }

  private under(): Pointed | undefined {
    const grid = gridOf(this.view);
    return grid === undefined
      ? undefined
      : pointedAt(this.view, grid, this.pointer.x, this.pointer.y);
  }

  private select(
    ranges: readonly SelectionRange[],
    main = ranges.length - 1,
  ): void {
    if (ranges.length > 0) {
      this.view.dispatch({
        selection: EditorSelection.create(ranges, main),
        userEvent: 'select.pointer',
      });
    }
  }

  pressed(press: MouseEvent): boolean {
    if (press.button !== 0) {
      return false;
    }
    this.pointer = { x: press.clientX, y: press.clientY };
    const under = this.under();
    if (under === undefined) {
      return false;
    }
    press.preventDefault();
    this.view.focus();
    clearInterval(this.reaching);
    this.reaching = undefined;
    this.reachRows = 0;
    this.reachColumns = 0;
    this.heldButton = !released(press);
    if (!this.holding) {
      this.holding = true;
      this.view.dispatch({ effects: pointerHeld.of(true) });
    }
    const { state } = this.view;
    const { selection } = state;
    if (clicked(editingKeymap.columnSelection, press) !== undefined) {
      this.grip = { kind: 'block', from: under };
      this.select([EditorSelection.cursor(under.pos, under.assoc)]);
    } else if (press.detail >= 3) {
      const line = lineRange(state, under.pos);
      this.grip = { kind: 'lines', from: line.from, to: line.to };
      this.select([line]);
    } else if (press.detail === 2) {
      const word = wordRangeAt(state, under.pos);
      this.grip = { kind: 'words', from: word.from, to: word.to };
      this.select([word]);
    } else if (clicked(editingKeymap.selectText, press) === 'extend') {
      this.grip = {
        kind: 'range',
        anchor: selection.main.anchor,
        others: selection.ranges.filter((range) => range !== selection.main),
      };
      this.select([
        ...this.grip.others,
        EditorSelection.range(selection.main.anchor, under.pos),
      ]);
    } else if (clicked(editingKeymap.addCursor, press) !== undefined) {
      const others = selection.ranges.filter(
        (range) => !(range.from <= under.pos && under.pos <= range.to),
      );
      if (others.length < selection.ranges.length && others.length > 0) {
        this.select(others);
        this.up();
        return true;
      }
      this.grip = { kind: 'range', anchor: under.pos, others };
      this.select([...others, EditorSelection.cursor(under.pos, under.assoc)]);
    } else {
      this.grip = { kind: 'range', anchor: under.pos, others: [] };
      this.select([EditorSelection.cursor(under.pos, under.assoc)]);
    }
    const page = this.view.dom.ownerDocument;
    page.addEventListener('mousemove', this.moved);
    page.addEventListener('mouseup', this.up);
    page.defaultView?.addEventListener('blur', this.up);
    return true;
  }

  private dragged(): void {
    const { grip } = this;
    const under = this.under();
    if (grip === undefined || under === undefined) {
      return;
    }
    const { state } = this.view;
    if (grip.kind === 'block') {
      const grid = gridOf(this.view);
      if (grid !== undefined) {
        this.select(blockBetween(state, grid, grip.from, under));
      }
    } else if (grip.kind === 'range') {
      this.select([
        ...grip.others,
        EditorSelection.range(grip.anchor, under.pos),
      ]);
    } else {
      const reached =
        grip.kind === 'words'
          ? wordRangeAt(state, under.pos)
          : lineRange(state, under.pos);
      const { anchor, focus } = grippedReach(
        { first: grip.from, last: grip.to },
        { first: reached.from, last: reached.to },
        (one, other) => one < other,
      );
      this.select([EditorSelection.range(anchor, focus)]);
    }
  }

  private readonly moved = (pointer: MouseEvent) => {
    if (!this.holding) {
      return;
    }
    if (this.heldButton && released(pointer)) {
      this.up();
      return;
    }
    this.pointer = { x: pointer.clientX, y: pointer.clientY };
    this.dragged();
    const { view } = this;
    const scroller = view.scrollDOM;
    const grid = gridOf(view);
    const row = grid?.rowHeight ?? 0;
    const column = grid?.advance ?? 0;
    const { rows, columns } = edgesReached(
      { x: pointer.clientX, y: pointer.clientY },
      scroller,
      parseFloat(getComputedStyle(view.contentDOM).marginLeft) || 0,
      { row, column: view.lineWrapping ? undefined : column },
    );
    if (rows === 0 && columns === 0) {
      clearInterval(this.reaching);
      this.reaching = undefined;
      this.reachRows = 0;
      this.reachColumns = 0;
    } else {
      this.reachRows = rows;
      this.reachColumns = columns;
      this.reaching ??= setInterval(() => {
        const currentGrid = gridOf(this.view);
        const rowHeight = currentGrid?.rowHeight ?? 0;
        const columnWidth = currentGrid?.advance ?? 0;
        this.view.scrollDOM.scrollBy(
          this.reachColumns * columnWidth,
          this.reachRows * rowHeight,
        );
        this.dragged();
      }, reachEvery);
    }
  };

  private readonly up = () => {
    this.grip = undefined;
    this.heldButton = false;
    clearInterval(this.reaching);
    this.reaching = undefined;
    this.reachRows = 0;
    this.reachColumns = 0;
    const page = this.view.dom.ownerDocument;
    page.removeEventListener('mousemove', this.moved);
    page.removeEventListener('mouseup', this.up);
    page.defaultView?.removeEventListener('blur', this.up);
    if (this.holding) {
      this.holding = false;
      this.view.dispatch({ effects: pointerHeld.of(false) });
    }
  };
}

const pointing = surfacePlugin((view) => new Pointing(view));

export const editorPointing: Extension = [
  pointing,
  surfaceEvents({
    mousedown: (press, view) => view.plugin(pointing)?.pressed(press) ?? false,
    dragstart: () => true,
  }),
];
