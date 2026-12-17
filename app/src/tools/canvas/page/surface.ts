import type { NodeFile } from '../shared/protocol';
import { groundUnder } from '../../../components/cells/page/cellLook';
import type { CellSurface } from '../../../components/cells/page/cellSurface';
import { HeldSurface } from '../../../components/cells/page/heldSurface';
import {
  cellMetricsOf,
  lookWithin,
  probedRow,
  type CellFont,
} from '../../../components/cells/page/cellLook';
import {
  over,
  packedOf,
  parsedColor,
  type Rgba,
} from '../../../components/cells/page/cellColors';
import {
  drawPieces,
  paletteOf,
  type TextDrawing,
  type TextLook,
} from '../../../components/cells/page/textCells';
import {
  atlasKey,
  dotBoxOf,
  nudgeOf,
} from '../../../components/cells/page/cellView';
import { gpuGeneration } from '../../../components/cells/page/gpuDevice';
import type { CellTable } from '../../../lib/page/cellTable';
import { attachSeenProbe } from '../../../lib/page/seenProbes';
import {
  CursorMark,
  drawnCursor,
  pageCursorLook,
} from '../../../lib/page/cursor';
import { fontDotLook } from '../../../lib/page/dotLook';
import { lineHeightOf } from '../../../lib/page/lineHeight';
import {
  elementWidths,
  fontOf,
  spacingOf,
  type TextWidths,
} from '../../../lib/page/textWidths';
import type { Board } from '../shared/board';
import {
  boundsOf,
  labelKind,
  linkKind,
  lineKind,
  markKind,
  screenOf,
  type TypedNode,
  type ColorsOf,
} from './boardScreen';
import { unitOf, type GridBox, type Unit } from './grid';
import { arrowRects, lineRects, strokeOf } from './lineRects';
import { drawTexts } from './drawnTexts';
import { cornerRects } from './gridDots';
import type { Size } from '../../../lib/shared/geometry';
import { originOf, type Origin } from './pan';
import type { Cell } from './routes';
import type { RowMarks } from './finds';
import { armKindOf, type Screen } from './screen';
import { chosenRows, screenRows } from './seenScreen';

export interface SeenBoard {
  readonly rows: readonly string[];
  readonly chosen: readonly string[];
  readonly column: number;
  readonly row: number;
  readonly origin: Origin;
  readonly shift: { readonly x: number; readonly y: number };
  readonly advance: number;
  readonly rowHeight: number;
  readonly stroke: number;
  readonly pieces: readonly {
    readonly row: number;
    readonly kinds: readonly (readonly [string, string])[];
  }[];
}

export const probeRowClass = 'board-probe-row';

const colorKinds = [1, 2, 3, 4, 5, 6].map(
  (preset) => [`color-${preset}`, `board-color-${preset}`] as const,
);

const gridKind = 'grid';

const marqueeKind = 'marquee';

const chosenKind = 'chosen';

const lookKinds = [
  [gridKind, 'board-grid'],
  [marqueeKind, 'board-marquee'],
  [chosenKind, 'board-chosen'],
  [lineKind, 'board-line'],
  [labelKind, 'board-label'],
  [markKind, 'board-mark'],
  [linkKind, 'board-link'],
  ...colorKinds,
] as const;

const withinPixel = 0.01;

export interface Drawn {
  readonly origin: Origin;
  readonly cell: Size;
  readonly view: Size;
  readonly unit: Unit;
  readonly left: number;
  readonly top: number;
  readonly widths: TextWidths;
  readonly edgeAt: (cell: Cell) => string | undefined;
  readonly edgeLabelAt: (cell: Cell) => string | undefined;
}

export interface Shown {
  readonly selected: ReadonlySet<string>;
  readonly marquee?: GridBox | undefined;
  readonly typing?: TypedNode | undefined;
  readonly marks?: readonly Cell[];
  readonly whitespace?: boolean;
  readonly grid?: boolean;
  readonly colorsOf?: ColorsOf | undefined;
  readonly titles?: ReadonlyMap<string, string> | undefined;
  readonly files?: Readonly<Record<string, NodeFile>> | undefined;
  readonly scrolls?: ReadonlyMap<string, number> | undefined;
  readonly sought?: string | undefined;
  readonly findMarks?: ((id: string) => RowMarks | undefined) | undefined;
}

interface CellPlace {
  readonly shift: { readonly x: number; readonly y: number };
  readonly advance: number;
  readonly rowHeight: number;
  readonly ratio: number;
}

const noneShown: Shown = { selected: new Set() };

interface Measured {
  readonly unit: Unit;
  readonly widths: TextWidths;
  readonly font: CellFont;
}

export class BoardSurface {
  private readonly held = new HeldSurface('board-canvas');
  private look: { readonly key: string; readonly look: TextLook } | undefined;
  private readonly computed = new Map<string, string>();
  private cursor: CursorMark | undefined;
  private caretState:
    | {
        readonly at: Screen['carets'][number];
        readonly column: number;
        readonly row: number;
        readonly place: CellPlace;
      }
    | undefined;

  constructor(
    private readonly host: HTMLElement,
    private readonly body: HTMLElement,
    private readonly probe: HTMLElement,
    private readonly unitProbe: HTMLElement,
  ) {
    body.addEventListener('focus', this.refocused);
    body.addEventListener('blur', this.refocused);
  }

  private readonly refocused = () => {
    this.renderCursor();
  };

  private unitNow(table: CellTable, ratio: number): Unit | undefined {
    const widths = elementWidths(this.unitProbe, table);
    return widths === undefined
      ? undefined
      : unitOf(widths.char, lineHeightOf(this.unitProbe, 18, ratio));
  }

  private measured(table: CellTable, unit: Unit): Measured | undefined {
    const widths = elementWidths(this.probe, table);
    if (widths === undefined) {
      return undefined;
    }
    const font = {
      char: widths.char,
      family: fontOf(this.probe),
      spacing: spacingOf(this.probe),
    };
    return {
      unit,
      widths,
      font,
    };
  }

  private lookOf(key: string, ground: Rgba): TextLook {
    if (this.look?.key !== key) {
      const row = probedRow(this.host, probeRowClass);
      const look = lookWithin(row, ground, lookKinds);
      row.remove();
      this.look = { key, look };
    }
    return this.look.look;
  }

  private computedColor(css: string): string {
    let color = this.computed.get(css);
    if (color === undefined) {
      const row = probedRow(this.host, probeRowClass);
      row.style.color = css;
      color = getComputedStyle(row).color;
      row.remove();
      this.computed.set(css, color);
    }
    return color;
  }

  draw(
    board: Board,
    table: CellTable,
    panned: Origin | undefined,
    shown: Shown = noneShown,
  ): Drawn | undefined {
    const cells = this.held.in(this.host);
    if (cells === undefined) {
      return undefined;
    }
    const ratio = devicePixelRatio;
    const unitShown = this.unitNow(table, ratio);
    const measured =
      unitShown === undefined ? undefined : this.measured(table, unitShown);
    if (measured === undefined) {
      return undefined;
    }
    const { body, host } = this;
    const box = body.getBoundingClientRect();
    const nudge = nudgeOf(box.left, box.top, ratio);
    const pixelWidth =
      Math.floor(box.right * ratio + withinPixel) -
      Math.round((box.left + nudge.left) * ratio);
    const pixelHeight =
      Math.floor(box.bottom * ratio + withinPixel) -
      Math.round((box.top + nudge.top) * ratio);
    host.style.left = `${nudge.left}px`;
    host.style.top = `${nudge.top}px`;
    host.style.width = `${pixelWidth / ratio}px`;
    host.style.height = `${pixelHeight / ratio}px`;
    cells.sized(pixelWidth, pixelHeight);
    const metrics = cellMetricsOf(
      host,
      measured.font,
      ratio,
      nudge.shift,
      probeRowClass,
    );
    const ground = groundUnder(body);
    const scheme = matchMedia('(prefers-color-scheme: dark)').matches;
    const look = this.lookOf(`${ground.join(',')}|${scheme}`, ground);
    cells.grounded(ground);
    const tiles = cells.measured(
      atlasKey(measured.font, metrics, ratio, gpuGeneration()),
      metrics,
    );
    const { advance, rowHeight } = metrics;
    const { widths, unit } = measured;
    const origin = panned ?? originOf(boundsOf(board, unit));
    const across = Math.round(origin.column * advance);
    const down = Math.round(origin.row * rowHeight);
    const column = Math.floor(across / advance);
    const row = Math.floor(down / rowHeight);
    const shift = { x: across - column * advance, y: down - row * rowHeight };
    const screen = screenOf({
      board,
      unit,
      view: {
        column,
        row,
        columns: Math.ceil((pixelWidth + shift.x) / advance),
        rows: Math.ceil((pixelHeight + shift.y) / rowHeight),
      },
      widths,
      selected: shown.selected,
      typing: shown.typing,
      marks: shown.marks,
      colorsOf: shown.colorsOf,
      titles: shown.titles,
      files: shown.files,
      scrolls: shown.scrolls,
      sought: shown.sought,
      findMarks: shown.findMarks,
    });
    const kinds = new Map(look.kinds);
    for (const kind of [
      ...screen.kinds,
      ...screen.armKinds,
      ...screen.texts.map((block) => block.kind),
    ]) {
      if (kind?.startsWith('#') === true && !kinds.has(kind)) {
        kinds.set(kind, this.computedColor(kind));
      }
    }
    const drawing: TextDrawing = {
      tiles,
      frame: cells.frame,
      palette: paletteOf({ ...look, kinds }),
      widths,
      blanks: shown.whitespace === true,
      first: 0,
      left: -shift.x,
      limit: screen.columns,
      dot: dotBoxOf(
        fontDotLook(measured.font.family, widths.char, 1 / ratio),
        ratio,
        rowHeight,
      ),
    };
    const chosen = over(ground, parsedColor(kinds.get(chosenKind) ?? ''));
    const chosenDrawing: TextDrawing = {
      ...drawing,
      palette: paletteOf({ ...look, kinds, ground: chosen }),
    };
    const emitFrame = () => {
      cells.frame.reset();
      cells.under.reset();
      tiles.within(Infinity);
      if (shown.grid === true) {
        drawDots(cells, screen, shift, {
          advance,
          rowHeight,
          ratio,
          kinds,
          ground,
        });
      }
      drawChosen(
        cells,
        screen,
        shift,
        { advance, rowHeight },
        packedOf(chosen),
      );
      drawText(drawing, chosenDrawing, screen, rowHeight, shift.y);
      drawTexts(screen, drawing, chosenDrawing, rowHeight, shift.y);
      drawLines(cells, screen, shift, {
        advance,
        rowHeight,
        ratio,
        kinds,
        ground,
      });
      if (shown.marquee !== undefined) {
        drawMarquee(cells, screen, shift, shown.marquee, {
          advance,
          rowHeight,
          ratio,
          kinds,
          ground,
        });
      }
    };
    emitFrame();
    if (tiles.full) {
      tiles.reset();
      emitFrame();
    }
    cells.draw();
    this.drawCursor(screen, { shift, advance, rowHeight, ratio });
    attachSeenProbe(host, 'seenBoard', () => ({
      rows: screenRows(screen),
      chosen: chosenRows(screen),
      column: screen.column,
      row: screen.row,
      origin,
      shift,
      advance,
      rowHeight,
      stroke: strokeOf(ratio),
      pieces: screen.texts.flatMap((block) =>
        block.rows.flatMap((line, at) => {
          const pieces = block.segmentsOf?.(line.row);
          return pieces === undefined
            ? []
            : [
                {
                  row: block.row + at,
                  kinds: pieces.map(
                    (piece) => [piece.text, piece.kind ?? ''] as const,
                  ),
                },
              ];
        }),
      ),
    }));
    return {
      origin,
      cell: { width: advance / ratio, height: rowHeight / ratio },
      view: { width: body.clientWidth, height: body.clientHeight },
      unit,
      left: box.left + nudge.left,
      top: box.top + nudge.top,
      widths,
      edgeAt: (cell) => {
        const inColumns = cell.column - screen.column;
        const inRows = cell.row - screen.row;
        return inColumns < 0 ||
          inRows < 0 ||
          inColumns >= screen.columns ||
          inRows >= screen.rows
          ? undefined
          : screen.edges[inRows * screen.columns + inColumns];
      },
      edgeLabelAt: (cell) => {
        const inColumns = cell.column - screen.column;
        const inRows = cell.row - screen.row;
        return inColumns < 0 ||
          inRows < 0 ||
          inColumns >= screen.columns ||
          inRows >= screen.rows
          ? undefined
          : screen.edgeLabels[inRows * screen.columns + inColumns];
      },
    };
  }

  private drawCursor(screen: Screen, place: CellPlace): void {
    const [at] = screen.carets;
    this.caretState =
      at === undefined
        ? undefined
        : { at, column: screen.column, row: screen.row, place };
    this.renderCursor();
  }

  private renderCursor(): void {
    const state = this.caretState;
    if (
      state === undefined ||
      this.body.ownerDocument.activeElement !== this.body
    ) {
      this.cursor?.hide();
      this.cursor = undefined;
      return;
    }
    const {
      at,
      column,
      row,
      place: { shift, advance, rowHeight, ratio },
    } = state;
    const down = at.row - row;
    const look = pageCursorLook();
    const start = Math.round((at.start - column) * advance - shift.x);
    const cell = {
      left: (start + Math.round((at.column - at.start) * advance)) / ratio,
      top: (down * rowHeight - shift.y) / ratio,
      width: (at.cells * advance) / ratio,
      height: rowHeight / ratio,
    };
    const drawn = drawnCursor({
      cell,
      text: at.under,
      font: getComputedStyle(this.probe).font,
      shape: look.style,
      thickness: look.width,
      ratio,
      origin: { left: 0, top: 0 },
    });
    if (this.cursor === undefined) {
      const element = document.createElement('div');
      element.className = 'board-cursor';
      this.host.append(element);
      this.cursor = new CursorMark(element);
    }
    this.cursor.paint(drawn);
    this.cursor.blinkAt(`${at.column},${at.row},${at.cells}`, look.blink);
  }

  dispose(): void {
    this.body.removeEventListener('focus', this.refocused);
    this.body.removeEventListener('blur', this.refocused);
    this.caretState = undefined;
    this.cursor?.hide();
    this.cursor = undefined;
    attachSeenProbe(this.host, 'seenBoard', undefined);
    this.held.dispose();
  }
}

function drawChosen(
  cells: CellSurface,
  screen: Screen,
  shift: { readonly x: number; readonly y: number },
  {
    advance,
    rowHeight,
  }: { readonly advance: number; readonly rowHeight: number },
  color: number,
): void {
  for (let at = 0; at < screen.columns * screen.rows; at++) {
    if (screen.chosen[at] !== 1) {
      continue;
    }
    cells.frame.rect(
      (at % screen.columns) * advance - shift.x,
      Math.floor(at / screen.columns) * rowHeight - shift.y,
      advance,
      rowHeight,
      color,
    );
  }
}

function drawText(
  drawing: TextDrawing,
  chosenDrawing: TextDrawing,
  screen: Screen,
  rowHeight: number,
  above: number,
) {
  for (let row = 0; row < screen.rows; row++) {
    const y = row * rowHeight - above;
    let column = 0;
    while (column < screen.columns) {
      const at = row * screen.columns + column;
      const glyph = screen.glyphs[at];
      if (glyph === undefined || glyph === '') {
        column++;
        continue;
      }
      const kind = screen.kinds[at];
      const chosen = screen.chosen[at];
      const start = column;
      let text = '';
      while (column < screen.columns) {
        const next = row * screen.columns + column;
        const each = screen.glyphs[next];
        if (
          each === undefined ||
          (each !== '' &&
            (screen.kinds[next] !== kind || screen.chosen[next] !== chosen))
        ) {
          break;
        }
        text += each;
        column++;
      }
      drawPieces(
        chosen === 1 ? chosenDrawing : drawing,
        [{ text, kind }],
        start,
        y,
      );
    }
  }
}

interface LineLook {
  readonly advance: number;
  readonly rowHeight: number;
  readonly ratio: number;
  readonly kinds: ReadonlyMap<string, string>;
  readonly ground: Rgba;
}

function drawDots(
  cells: CellSurface,
  screen: Screen,
  shift: { readonly x: number; readonly y: number },
  { advance, rowHeight, ratio, kinds, ground }: LineLook,
): void {
  const css = kinds.get(gridKind);
  if (css === undefined) {
    return;
  }
  const color = packedOf(over(ground, parsedColor(css)));
  const stroke = strokeOf(ratio);
  for (const { x, y, width, height } of cornerRects(screen, {
    advance,
    rowHeight,
    stroke,
    shift,
  })) {
    cells.frame.rect(x, y, width, height, color);
  }
}

function drawMarquee(
  cells: CellSurface,
  screen: Screen,
  shift: { readonly x: number; readonly y: number },
  area: GridBox,
  { advance, rowHeight, ratio, kinds, ground }: LineLook,
): void {
  const color = packedOf(
    over(ground, parsedColor(kinds.get(marqueeKind) ?? '')),
  );
  const stroke = strokeOf(ratio);
  const left = (area.column - screen.column) * advance - shift.x;
  const top = (area.row - screen.row) * rowHeight - shift.y;
  const width = area.columns * advance;
  const height = area.rows * rowHeight;
  cells.frame.rect(left, top, width, stroke, color);
  cells.frame.rect(left, top + height - stroke, width, stroke, color);
  cells.frame.rect(left, top, stroke, height, color);
  cells.frame.rect(left + width - stroke, top, stroke, height, color);
}

const heavyStroke = 3;

function drawLines(
  cells: CellSurface,
  screen: Screen,
  shift: { readonly x: number; readonly y: number },
  { advance, rowHeight, ratio, kinds, ground }: LineLook,
): void {
  const stroke = strokeOf(ratio);
  const packed = new Map<string | undefined, number>();
  const colorOf = (kind: string | undefined) => {
    let color = packed.get(kind);
    if (color === undefined) {
      const css = kinds.get(kind ?? lineKind) ?? kinds.get(lineKind) ?? '';
      color = packedOf(over(ground, parsedColor(css)));
      packed.set(kind, color);
    }
    return color;
  };
  for (let row = 0; row < screen.rows; row++) {
    for (let column = 0; column < screen.columns; column++) {
      const at = row * screen.columns + column;
      const bits = screen.lines[at] ?? 0;
      const way = screen.arrows[at];
      if (bits === 0 && way === undefined) {
        continue;
      }
      const area = {
        x: column * advance - shift.x,
        y: row * rowHeight - shift.y,
        width: advance,
        height: rowHeight,
      };
      if (way !== undefined) {
        const color = colorOf(armKindOf(screen, at, way));
        for (const each of arrowRects(area, way, stroke)) {
          cells.frame.rect(each.x, each.y, each.width, each.height, color);
        }
        continue;
      }
      const upright = screen.heavy[at] === 1 ? heavyStroke * stroke : stroke;
      for (const arm of lineRects(area, bits, stroke, upright)) {
        const color = colorOf(armKindOf(screen, at, arm.way));
        cells.frame.rect(arm.x, arm.y, arm.width, arm.height, color);
      }
    }
  }
}
