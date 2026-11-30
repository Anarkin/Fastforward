import type { Terminal } from '@xterm/headless';

interface Line {
  readonly isWrapped: boolean;
  translateToString(trimRight: boolean): string;
  getCell(column: number):
    | {
        getWidth(): number;
        getChars(): string;
      }
    | undefined;
}

interface Screen {
  readonly type: 'normal' | 'alternate';
  readonly length: number;
  readonly baseY: number;
  readonly cursorX: number;
  readonly cursorY: number;
  getLine(row: number): Line | undefined;
}

type Resizable = Pick<Terminal, 'cols' | 'resize'> & {
  readonly options: { readonly reflowCursorLine?: boolean | undefined };
  readonly buffer: { readonly active: Screen };
};

function lineStart(screen: Screen, row: number): number {
  let start = row;
  while (start > 0 && screen.getLine(start)?.isWrapped === true) {
    start -= 1;
  }
  return start;
}

function lastLineStart(screen: Screen): number {
  let row = screen.length - 1;
  while (row > 0 && screen.getLine(row)?.translateToString(true) === '') {
    row -= 1;
  }
  return lineStart(screen, row);
}

function linesBelow(screen: Screen, start: number): number {
  let lines = 0;
  for (
    let row = lastLineStart(screen);
    row > start;
    row = lineStart(screen, row - 1)
  ) {
    lines += 1;
  }
  return lines;
}

function lineAbove(screen: Screen, lines: number): number {
  let row = lastLineStart(screen);
  for (let above = 0; above < lines && row > 0; above += 1) {
    row = lineStart(screen, row - 1);
  }
  return row;
}

function cellsWrapped(screen: Screen, row: number, columns: number): number {
  const last = screen.getLine(row)?.getCell(columns - 1);
  const next = screen.getLine(row + 1)?.getCell(0);
  return last?.getChars() === '' &&
    last.getWidth() === 1 &&
    next?.getWidth() === 2
    ? columns - 1
    : columns;
}

function moveCursor(terminal: Resizable, column: number, row: number): void {
  const core: unknown = Reflect.get(terminal, '_core');
  const buffer: unknown =
    typeof core === 'object' && core !== null
      ? Reflect.get(core, 'buffer')
      : undefined;
  if (typeof buffer === 'object' && buffer !== null) {
    Reflect.set(buffer, 'x', column);
    Reflect.set(buffer, 'y', row);
  }
}

export function resizeKeepingCursor(
  terminal: Resizable,
  columns: number,
  rows: number,
): void {
  const screen = terminal.buffer.active;
  if (
    terminal.options.reflowCursorLine !== true ||
    columns === terminal.cols ||
    screen.type !== 'normal'
  ) {
    terminal.resize(columns, rows);
    return;
  }
  const cursorRow = screen.baseY + screen.cursorY;
  const start = lineStart(screen, cursorRow);
  if (start > lastLineStart(screen)) {
    terminal.resize(columns, rows);
    return;
  }
  let cells = screen.cursorX;
  for (let row = start; row < cursorRow; row += 1) {
    cells += cellsWrapped(screen, row, terminal.cols);
  }
  const below = linesBelow(screen, start);
  terminal.resize(columns, rows);
  let row = lineAbove(screen, below);
  let wrapped = cellsWrapped(screen, row, columns);
  while (cells >= wrapped && screen.getLine(row + 1)?.isWrapped === true) {
    cells -= wrapped;
    row += 1;
    wrapped = cellsWrapped(screen, row, columns);
  }
  const shown = row - screen.baseY;
  if (shown >= 0 && shown < rows) {
    moveCursor(terminal, Math.min(cells, columns - 1), shown);
  }
}
