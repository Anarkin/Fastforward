import type { IDisposable, Terminal } from '@xterm/xterm';
import {
  cursorBlinkInterval,
  CursorMark,
  drawnCursor,
} from '../../../lib/page/cursor';
import type { Box } from '../../../lib/shared/geometry';
import type {
  CursorLook,
  CursorStyle,
} from '../../../lib/shared/cursorSettings';
import {
  programCursor,
  setsCursorMode,
  type ProgramCursor,
} from '../shared/programCursor';

interface CursorBuffer {
  readonly cursorX: number;
  readonly cursorY: number;
  readonly baseY: number;
  readonly viewportY: number;
  getLine(
    y: number,
  ): { getCell(x: number): { getWidth(): number } | undefined } | undefined;
}

export interface CursorCell {
  readonly column: number;
  readonly row: number;
  readonly cells: number;
}

export function cursorCellOf(
  buffer: CursorBuffer,
  columns: number,
  rows: number,
): CursorCell | undefined {
  const line = buffer.baseY + buffer.cursorY;
  const row = line - buffer.viewportY;
  if (row < 0 || row >= rows) {
    return undefined;
  }
  const column = Math.min(buffer.cursorX, columns - 1);
  const width = buffer.getLine(line)?.getCell(column)?.getWidth();
  return { column, row, cells: width === 2 ? 2 : 1 };
}

export function cellBox(
  screen: Box,
  columns: number,
  rows: number,
  { column, row, cells }: CursorCell,
): Box {
  const width = screen.width / columns;
  const height = screen.height / rows;
  return {
    left: screen.left + column * width,
    top: screen.top + row * height,
    width: width * cells,
    height,
  };
}

export function gridOf(
  rect: Box,
  canvas: { readonly width: number; readonly height: number },
  ratio: number,
): Box {
  return {
    left: rect.left,
    top: rect.top,
    width: canvas.width / ratio,
    height: canvas.height / ratio,
  };
}

export function textCanvas(screen: Element): HTMLCanvasElement | null {
  return screen.querySelector<HTMLCanvasElement>(
    'canvas:not(.xterm-link-layer)',
  );
}

export interface CursorTerminal {
  readonly parser: Pick<
    Terminal['parser'],
    'registerCsiHandler' | 'registerEscHandler'
  >;
  readonly onRender: (listener: () => void) => IDisposable;
  readonly onCursorMove: (listener: () => void) => IDisposable;
  readonly onScroll: (listener: () => void) => IDisposable;
  readonly textarea: HTMLTextAreaElement | undefined;
  readonly element: HTMLElement | undefined;
  readonly buffer: { readonly active: CursorBuffer };
  readonly rows: number;
  readonly cols: number;
  readonly options: Pick<
    Terminal['options'],
    'cursorBlink' | 'cursorInactiveStyle'
  >;
  refresh(start: number, end: number): void;
}

export const drawnByPage = (style: string): style is 'underline' | 'outline' =>
  style === 'underline' || style === 'outline';

type XtermStyle = 'block' | 'bar' | 'underline';

export function cursorOptions(look: CursorLook): {
  readonly cursorStyle: XtermStyle;
  readonly cursorWidth: number;
  readonly cursorBlink: boolean;
  readonly cursorInactiveStyle: 'none';
} {
  return {
    cursorStyle: drawnByPage(look.style) ? 'underline' : look.style,
    cursorWidth: look.width,
    cursorBlink: look.blink,
    cursorInactiveStyle: 'none',
  };
}

export class PageCursor {
  private readonly element = document.createElement('div');
  private readonly mark = new CursorMark(this.element);
  private readonly view: Window | null;
  private shown = true;
  private programStyle: CursorStyle | undefined;
  private programBlink: boolean | undefined;
  private blinker: ReturnType<typeof setInterval> | undefined;
  private blinkedOff = false;
  private readonly disposables: IDisposable[];

  constructor(
    private readonly terminal: CursorTerminal,
    private readonly look: CursorLook,
    private readonly onStyle: () => void,
  ) {
    this.element.className = 'terminal-cursor';
    this.element.setAttribute('aria-hidden', 'true');
    this.view = terminal.textarea?.ownerDocument.defaultView ?? null;
    const { parser } = terminal;
    const resetting = () => {
      this.shown = true;
      this.restyle('reset');
      return false;
    };
    this.disposables = [
      parser.registerCsiHandler({ prefix: '?', final: 'h' }, (params) => {
        if (setsCursorMode(params)) {
          this.shown = true;
        }
        return false;
      }),
      parser.registerCsiHandler({ prefix: '?', final: 'l' }, (params) => {
        if (setsCursorMode(params)) {
          this.shown = false;
        }
        return false;
      }),
      parser.registerCsiHandler(
        { intermediates: ' ', final: 'q' },
        (params) => {
          this.restyle(programCursor(params));
          return false;
        },
      ),
      parser.registerCsiHandler({ intermediates: '!', final: 'p' }, resetting),
      parser.registerEscHandler({ final: 'c' }, resetting),
      terminal.onRender(this.draw),
      terminal.onCursorMove(this.draw),
      terminal.onScroll(this.draw),
    ];
    terminal.textarea?.addEventListener('focus', this.draw);
    terminal.textarea?.addEventListener('blur', this.draw);
    this.view?.addEventListener('focus', this.draw);
    this.view?.addEventListener('blur', this.draw);
  }

  private get active(): boolean {
    const { textarea } = this.terminal;
    return (
      textarea !== undefined &&
      textarea.ownerDocument.activeElement === textarea
    );
  }

  get style(): CursorStyle {
    return this.programStyle ?? this.look.style;
  }

  private get blink(): boolean {
    return this.programBlink ?? this.terminal.options.cursorBlink ?? false;
  }

  private restyle(program: ProgramCursor): void {
    const before = this.style;
    if (program === 'reset') {
      this.programStyle = undefined;
      this.programBlink = undefined;
    } else {
      this.programStyle = program.style ?? this.programStyle;
      this.programBlink = program.blink;
    }
    if (drawnByPage(this.style) !== drawnByPage(before)) {
      this.onStyle();
    }
    this.draw();
  }

  private blinkWithoutFocus(): void {
    const { textarea } = this.terminal;
    const active = this.active;
    const focused = active && (textarea?.ownerDocument.hasFocus() ?? false);
    const blinks =
      active &&
      !focused &&
      this.blink &&
      this.shown &&
      !drawnByPage(this.style);
    if (blinks && this.blinker === undefined) {
      this.blinker = setInterval(() => {
        this.blinkedOff = !this.blinkedOff;
        this.showInactive();
      }, cursorBlinkInterval);
    } else if (!blinks && this.blinker !== undefined) {
      clearInterval(this.blinker);
      this.blinker = undefined;
      this.blinkedOff = false;
    }
    this.showInactive();
  }

  private showInactive(): void {
    const style =
      !this.active || !this.shown || drawnByPage(this.style) || this.blinkedOff
        ? 'none'
        : this.style;
    const { terminal } = this;
    if (terminal.options.cursorInactiveStyle !== style) {
      terminal.options.cursorInactiveStyle = style;
      const cell = cursorCellOf(
        terminal.buffer.active,
        terminal.cols,
        terminal.rows,
      );
      if (cell !== undefined) {
        terminal.refresh(cell.row, cell.row);
      }
    }
  }

  reset(): void {
    this.shown = true;
    this.restyle('reset');
  }

  readonly draw = (): void => {
    const { terminal } = this;
    this.blinkWithoutFocus();
    const screen = terminal.element?.querySelector('.xterm-screen') ?? null;
    const canvas = screen === null ? null : textCanvas(screen);
    const cell = cursorCellOf(
      terminal.buffer.active,
      terminal.cols,
      terminal.rows,
    );
    if (
      screen === null ||
      canvas === null ||
      cell === undefined ||
      !this.active ||
      !this.shown ||
      !drawnByPage(this.style)
    ) {
      this.mark.hide();
      return;
    }
    const ratio = devicePixelRatio;
    const rect = screen.getBoundingClientRect();
    const grid = gridOf(canvas.getBoundingClientRect(), canvas, ratio);
    this.mark.paint(
      drawnCursor({
        cell: cellBox(grid, terminal.cols, terminal.rows, cell),
        text: '',
        shape: this.style,
        thickness: this.look.width,
        ratio,
        origin: { left: rect.left, top: rect.top },
      }),
    );
    this.mark.blinkAt(JSON.stringify([cell, this.blink]), this.blink);
    if (this.element.parentElement !== screen) {
      screen.append(this.element);
    }
  };

  dispose(): void {
    clearInterval(this.blinker);
    for (const disposable of this.disposables) {
      disposable.dispose();
    }
    this.terminal.textarea?.removeEventListener('focus', this.draw);
    this.terminal.textarea?.removeEventListener('blur', this.draw);
    this.view?.removeEventListener('focus', this.draw);
    this.view?.removeEventListener('blur', this.draw);
    this.element.remove();
  }
}
