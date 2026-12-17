import type { IMarker, Terminal } from '@xterm/headless';
import type { CellRange } from '../shared/protocol';

export interface Place {
  readonly top: number | undefined;
  readonly selection: CellRange | undefined;
}

interface KeptSelection {
  readonly start: IMarker | undefined;
  readonly startX: number;
  readonly end: IMarker | undefined;
  readonly endX: number;
}

export class ScreenPlace {
  private top: IMarker | undefined;
  private selection: KeptSelection | undefined;
  private rows: number;

  constructor(private readonly terminal: Terminal) {
    this.rows = terminal.rows;
    terminal.buffer.onBufferChange(() => this.forget());
    terminal.onResize(({ cols, rows }) => {
      if (rows !== this.rows) {
        this.rows = rows;
        this.unselect();
        return;
      }
      const { selection } = this;
      if (selection === undefined) {
        return;
      }
      const startDisposed =
        selection.start === undefined || selection.start.isDisposed;
      const startX = startDisposed ? 0 : selection.startX;
      const startY = startDisposed ? 0 : Math.max(selection.start.line, 0);
      if (
        startX > cols ||
        selection.endX > cols ||
        selection.end === undefined ||
        selection.end.isDisposed ||
        (selection.end.line - startY) * cols + selection.endX - startX <= 0
      ) {
        this.unselect();
      }
    });
    terminal.parser.registerEscHandler({ final: 'c' }, () => {
      this.forget();
      return false;
    });
  }

  scrolled(top: number | undefined): void {
    this.top?.dispose();
    this.top = top === undefined ? undefined : this.markerAt(top);
  }

  selected(selection: CellRange | undefined): void {
    this.unselect();
    if (selection === undefined) {
      return;
    }
    const startX = this.columnOf(selection.start.x);
    const endX = this.columnOf(selection.end.x);
    const start = this.markerAt(selection.start.y);
    const end = this.markerAt(selection.end.y);
    if (
      start === undefined ||
      end === undefined ||
      end.line < start.line ||
      (end.line === start.line && endX <= startX)
    ) {
      start?.dispose();
      end?.dispose();
      return;
    }
    this.selection = { start, startX, end, endX };
  }

  place(): Place {
    const { top, selection } = this;
    const end = selection?.end;
    const start = selection?.start;
    const startX =
      start === undefined || start.isDisposed ? 0 : (selection?.startX ?? 0);
    const startY =
      start === undefined || start.isDisposed ? 0 : Math.max(start.line, 0);
    const endX = selection?.endX ?? 0;
    const endY = end === undefined || end.isDisposed ? -1 : end.line;
    const valid =
      end !== undefined &&
      !end.isDisposed &&
      (endY > startY || (endY === startY && endX > startX));
    return {
      top: top === undefined ? undefined : Math.max(top.line, 0),
      selection: valid
        ? {
            start: { x: startX, y: startY },
            end: { x: endX, y: endY },
          }
        : undefined,
    };
  }

  private forget(): void {
    this.scrolled(undefined);
    this.unselect();
  }

  private unselect(): void {
    this.selection?.start?.dispose();
    this.selection?.end?.dispose();
    this.selection = undefined;
  }

  private markerAt(line: number): IMarker | undefined {
    const buffer = this.terminal.buffer.active;
    const at = Math.min(Math.max(line, 0), buffer.length - 1);
    return this.terminal.registerMarker(at - buffer.baseY - buffer.cursorY);
  }

  private columnOf(column: number): number {
    return Math.min(Math.max(column, 0), this.terminal.cols);
  }
}
