import type { Terminal } from '@xterm/xterm';
import type { CellRange } from '../shared/protocol';
import { cursorCellOf, textCanvas, type CursorCell } from './pageCursor';

type SeenTerminal = Pick<
  Terminal,
  'buffer' | 'cols' | 'rows' | 'element' | 'getSelectionPosition'
>;

export interface SeenScreen {
  readonly rows: readonly (readonly string[])[];
  readonly selection: CellRange | undefined;
  readonly cursor: CursorCell | undefined;
  readonly left: number;
  readonly top: number;
  readonly advance: number;
  readonly rowHeight: number;
}

declare global {
  interface HTMLElement {
    seenScreen?: (() => SeenScreen | undefined) | undefined;
  }
}

const restOfCluster = '';

export function seenScreen(terminal: SeenTerminal): SeenScreen | undefined {
  const { cols, rows, element } = terminal;
  const canvas = element === undefined ? null : textCanvas(element);
  if (canvas === null) {
    return undefined;
  }
  const buffer = terminal.buffer.active;
  const { left, top, width, height } = canvas.getBoundingClientRect();
  const selected = terminal.getSelectionPosition();
  const shown = ({ x, y }: { readonly x: number; readonly y: number }) => ({
    x,
    y: y - buffer.viewportY,
  });
  return {
    rows: Array.from({ length: rows }, (_row, row) => {
      const line = buffer.getLine(buffer.viewportY + row);
      return Array.from({ length: cols }, (_cell, column) => {
        const cell = line?.getCell(column);
        return cell?.getWidth() === 0 ? restOfCluster : cell?.getChars() || ' ';
      });
    }),
    selection: selected && {
      start: shown(selected.start),
      end: shown(selected.end),
    },
    cursor: cursorCellOf(buffer, cols, rows),
    left,
    top,
    advance: width / cols,
    rowHeight: height / rows,
  };
}
