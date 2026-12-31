import { onPixel } from '../../../lib/page/pixelBoxes';
import { laidOut } from '../../../lib/page/pixelBoxes';
import type { ScreenRow } from './lines';
import type { DotLook } from '../../../lib/page/dotLook';
import { cellMetricsOf, type CellFont } from './cellLook';
import {
  cellPainting,
  paintRows,
  rowKey,
  type CellPainting,
  type ShownRows,
} from './cellPainting';
import { seenDots, seenGlyphs } from './seen';
import { CellSelecting } from './cellSelecting';
import { CellSurface } from './cellSurface';
import type { CellMetrics, GlyphTiles } from './glyphTiles';
import { asciiJob, rowsJob, type RowAhead } from './glyphWarmth';
import { IdleWork, pageIdling, type IdleJob } from './idleWork';
import { poolOf, type Pool } from './surfacePool';
import { paletteOf, textStyles, type DotBox, type TextLook } from './textCells';
import {
  keptOnShow,
  selectedText,
  textEnd,
  type KeptText,
  type TextSelection,
} from './textSelection';
import { heldRows, unitUnder } from './cellPointing';
import { SignTips, characterTipOf, type TipOf } from './signTips';
import { attachSeenProbe } from '../../../lib/page/seenProbes';
import { registerTipUnder } from '../../../lib/page/tips';

export type { KeptText, SelectionShape, TextSelection } from './textSelection';
export type { TipOf } from './signTips';
export { ordered } from './textSelection';

const scrollingBudget = 2;

const restingBudget = 50;

const scrollingWithin = 100;

export const mostCanvas = 8192;

const pools = new WeakMap<GPUDevice, Pool<CellSurface>>();

function surfacesOf(device: GPUDevice): Pool<CellSurface> {
  let pool = pools.get(device);
  if (pool === undefined) {
    pool = poolOf(
      () => new CellSurface(device),
      (surface) => surface.canvas.remove(),
      (surface) => surface.dispose(),
    );
    pools.set(device, pool);
    const created = pool;
    void device.lost.then(() => {
      if (pools.get(device) === created) {
        pools.delete(device);
      }
      created.dispose();
    });
  }
  return pool;
}

export interface CellViewFont {
  readonly font: CellFont;
  readonly dotLook: DotLook | undefined;
}

export interface CellViewEvents {
  readonly chosen: (copy: string | undefined) => void;
  readonly move: (rows: number) => void;
  readonly began?: (() => void) | undefined;
  readonly kept?: ((kept: KeptText | undefined) => void) | undefined;
  readonly copiedWhole?: (() => void) | undefined;
}

export interface CellPlace {
  readonly origin: () => { readonly left: number; readonly top: number };
  readonly area: () => DOMRect | undefined;
  readonly tipFrom?: HTMLElement;
}

export interface CellLooks {
  readonly rowClass: string;
  readonly textClass?: string | undefined;
  readonly lookOf: (rows: Element) => TextLook;
  readonly pressedAs: (press: MouseEvent) => 'start' | 'extend' | undefined;
}

export interface Warming {
  readonly job: (painting: CellPainting, shown: ShownRows) => IdleJob;
}

export interface CellSize {
  readonly width: number;
  readonly height: number;
  readonly clip: number;
}

export interface CellViewShown {
  readonly shown: ShownRows;
  readonly columns: number;
  readonly ahead: readonly RowAhead[];
  readonly held: readonly ScreenRow[] | (() => readonly ScreenRow[]);
  readonly partial?: boolean;
  readonly unread?: boolean;
  readonly contentVersion?: string | undefined;
  readonly kept?: KeptText | undefined;
  readonly warming?: Warming | undefined;
  readonly events: CellViewEvents;
  readonly size?: CellSize | undefined;
  readonly tipOf?: TipOf | undefined;
}

const noRows: readonly ScreenRow[] = [];

export const viewKey = (
  { font, dotLook }: CellViewFont,
  ratio: number,
  generation: number,
): string =>
  `${font.family}|${font.char}|${font.spacing}|${dotLook?.dot ?? ''}|${dotLook?.start ?? ''}|${ratio}|${generation}`;

export const atlasKey = (
  font: CellFont,
  metrics: Pick<CellMetrics, 'rowHeight' | 'baseline' | 'shift'>,
  ratio: number,
  generation: number,
): string =>
  `${font.family}|${font.char}|${font.spacing}|${metrics.rowHeight}|${metrics.baseline}|${ratio}|${generation}|${metrics.shift}`;

export function dotBoxOf(
  dotLook: DotLook | undefined,
  ratio: number,
  rowHeight: number,
): DotBox {
  const size = Math.max(1, Math.round((dotLook?.dot ?? 0) * ratio));
  return {
    size,
    left: Math.round((dotLook?.start ?? 0) * ratio),
    top: Math.floor((rowHeight - size) / 2 + onPixel),
    hairline: Math.max(1, Math.floor(ratio + onPixel)),
    gap: Math.max(2, Math.round(2 * ratio)),
  };
}

export interface Nudge {
  readonly shift: number;
  readonly left: number;
  readonly top: number;
}

export function nudgeOf(left: number, top: number, ratio: number): Nudge {
  const across = laidOut(left * ratio);
  const down = laidOut(top * ratio);
  return {
    shift: across - Math.round(across),
    left: (Math.round(across) - across) / ratio,
    top: (Math.round(down) - down) / ratio,
  };
}

export function paintedAgain(
  whole: boolean,
  filled: boolean,
  refills: number,
): { readonly again: boolean; readonly refills: number } {
  if (whole || (filled && refills > 0)) {
    return { again: false, refills: 0 };
  }
  return { again: true, refills: filled ? refills + 1 : 0 };
}

export function rasterBudget(
  sinceRowsChanged: number,
  rowsChanged: boolean,
  before: number,
): number {
  if (!rowsChanged) {
    return before;
  }
  return sinceRowsChanged < scrollingWithin ? scrollingBudget : restingBudget;
}

export class CellView {
  readonly key: string;
  private readonly pool: Pool<CellSurface>;
  private readonly surface: CellSurface;
  private readonly ratio = devicePixelRatio;
  private nudge: Nudge | undefined;
  private tiles: GlyphTiles;
  private painting: CellPainting;
  private readonly scheme = matchMedia('(prefers-color-scheme: dark)');
  private readonly signTips: SignTips;
  private readonly stopTips: () => void;
  private readonly idle: IdleWork;
  private readonly selecting: CellSelecting;
  private held: CellViewShown['held'] = noRows;
  private partial = false;
  private unread = false;
  private contentVersion: string | undefined;
  private restored = false;
  private events: CellViewEvents | undefined;
  private shown: ShownRows | undefined;
  private tipOf: TipOf = characterTipOf;
  private warmed: Warming | undefined;
  private columns = 0;
  private size: CellSize | undefined;
  private again = 0;
  private refills = 0;
  private rowsAt = 0;
  private firstRow: string | undefined;
  private budget = restingBudget;

  constructor(
    device: GPUDevice,
    private readonly generation: number,
    private readonly host: HTMLElement,
    private readonly rows: Element,
    private readonly looked: CellViewFont,
    private readonly looks: CellLooks,
    private readonly place: CellPlace = {
      origin: () =>
        rows.parentElement?.getBoundingClientRect() ?? { left: 0, top: 0 },
      area: () => rows.parentElement?.getBoundingClientRect(),
    },
  ) {
    this.key = viewKey(looked, this.ratio, generation);
    this.pool = surfacesOf(device);
    this.surface = this.pool.taken();
    const { canvas } = this.surface;
    host.append(canvas);
    const { tiles, painting } = this.placed(this.nudged());
    this.tiles = tiles;
    this.painting = painting;
    this.scheme.addEventListener('change', this.relook);
    canvas.addEventListener('transitionend', this.relook);
    this.signTips = new SignTips(host.ownerDocument);
    this.stopTips = registerTipUnder(place.tipFrom ?? host, this.tipUnder);
    this.idle = new IdleWork(
      pageIdling(),
      (slice) => this.tiles.within(slice),
      () => this.tiles.flush(),
    );
    attachSeenProbe(host, 'seenGlyphs', (cluster: string) =>
      seenGlyphs(
        this.surface.frame,
        this.tiles,
        cluster,
        this.shown?.first ?? 0,
        this.shown?.left,
        this.shown?.tops,
      ),
    );
    attachSeenProbe(host, 'seenDots', () =>
      seenDots(
        this.painting,
        this.shown?.first ?? 0,
        this.shown?.left,
        this.shown?.tops,
      ),
    );
    this.selecting = new CellSelecting(host, canvas, {
      shown: () => this.shown,
      held: () => this.heldRows(),
      partial: () => this.partial,
      unread: () => this.unread,
      cell: () => this.tiles.metrics,
      area: this.place.area,
      pressedAs: this.looks.pressedAs,
      changed: this.paint,
      began: () => this.events?.began?.(),
      chosen: (copy) => this.events?.chosen(copy),
      kept: (kept) => this.events?.kept?.(kept),
      move: (by) => this.events?.move(by),
      copiedWhole: () => this.events?.copiedWhole?.(),
    });
    this.warm();
  }

  private nudged(): Nudge {
    const { left, top } = this.place.origin();
    return nudgeOf(left, top, this.ratio);
  }

  private placed(nudge: Nudge): {
    readonly tiles: GlyphTiles;
    readonly painting: CellPainting;
  } {
    const { surface, rows, looked, ratio } = this;
    this.nudge = nudge;
    surface.canvas.style.left = `${nudge.left}px`;
    surface.canvas.style.top = `${nudge.top}px`;
    const look = this.looks.lookOf(rows);
    const metrics = cellMetricsOf(
      rows,
      looked.font,
      ratio,
      nudge.shift,
      this.looks.rowClass,
      this.looks.textClass,
    );
    const tiles = surface.measured(
      atlasKey(looked.font, metrics, ratio, this.generation),
      metrics,
    );
    surface.grounded(look.ground);
    return {
      tiles,
      painting: cellPainting(
        tiles,
        surface.frame,
        paletteOf(look),
        dotBoxOf(looked.dotLook, ratio, tiles.metrics.rowHeight),
        surface.under,
      ),
    };
  }

  private replaced(): void {
    const nudge = this.nudged();
    const before = this.nudge;
    if (
      before !== undefined &&
      before.shift === nudge.shift &&
      before.left === nudge.left &&
      before.top === nudge.top
    ) {
      return;
    }
    if (before?.shift === nudge.shift) {
      this.nudge = nudge;
      this.surface.canvas.style.left = `${nudge.left}px`;
      this.surface.canvas.style.top = `${nudge.top}px`;
      return;
    }
    const { tiles, painting } = this.placed(nudge);
    this.tiles = tiles;
    this.painting = painting;
    this.idle.clear();
    this.warmed = undefined;
    this.warm();
  }

  private warm(): void {
    this.idle.put(
      'letters',
      asciiJob(
        this.tiles,
        textStyles({ tiles: this.tiles, palette: this.painting.palette }),
      ),
    );
  }

  private heldRows(): readonly ScreenRow[] {
    return typeof this.held === 'function' ? this.held() : this.held;
  }

  get selection(): TextSelection | undefined {
    return this.selecting.selection;
  }

  clearSelection(): void {
    this.selecting.clear();
  }

  refocusDrag(): void {
    this.selecting.refocusDrag();
  }

  selectAll(selection: TextSelection, text: string | undefined): void {
    this.selecting.selectAll(selection, text);
  }

  selectHeld(): void {
    const rows = heldRows(this.heldRows());
    const first = rows[0];
    const last = rows.at(-1);
    if (first === undefined || last === undefined) {
      return;
    }
    const selection = {
      anchor: { start: first.start, char: 0 },
      focus: { start: last.start, char: textEnd(last.text) },
    };
    this.selecting.selectAll(selection, selectedText(selection, rows));
  }

  show({
    shown,
    columns,
    ahead,
    held,
    partial = false,
    unread = false,
    contentVersion,
    kept,
    warming,
    events,
    size,
    tipOf = characterTipOf,
  }: CellViewShown): void {
    this.replaced();
    this.shown = shown;
    this.tipOf = tipOf;
    this.columns = columns;
    this.size = size;
    this.held = held;
    this.partial = partial;
    this.unread = unread;
    this.events = events;
    const versionChanged =
      this.contentVersion !== undefined &&
      contentVersion !== undefined &&
      this.contentVersion !== contentVersion;
    if (contentVersion !== undefined) {
      this.contentVersion = contentVersion;
    }
    const hadSelection = this.selecting.selection !== undefined;
    this.selecting.rowsChanged(versionChanged);
    if (versionChanged && !hadSelection) {
      this.restored = false;
    }
    if (!this.restored) {
      const { settled, restored } = keptOnShow(
        kept,
        heldRows(this.heldRows()),
        partial,
        shown.shape?.text,
      );
      if (restored !== undefined) {
        this.selecting.restore(restored);
      }
      this.restored = settled;
    }
    this.paint();
    this.idle.put(
      'rows',
      rowsJob(
        this.painting,
        { ...shown, selection: this.selecting.selection },
        ahead,
      ),
    );
    if (warming !== undefined && warming !== this.warmed) {
      this.warmed = warming;
      this.idle.put('file', warming.job(this.painting, shown));
    }
  }

  private readonly relook = () => {
    const look = this.looks.lookOf(this.rows);
    this.surface.grounded(look.ground);
    this.painting.palette = paletteOf(look);
    this.painting.kept.clear();
    this.idle.clear();
    this.warmed = undefined;
    this.warm();
    this.paint();
  };

  private budgetFor({ rows }: ShownRows): number {
    const [first] = rows;
    const firstRow = first === undefined ? undefined : rowKey(first);
    const now = performance.now();
    const changed = firstRow !== this.firstRow;
    this.budget = rasterBudget(now - this.rowsAt, changed, this.budget);
    if (changed) {
      this.rowsAt = now;
      this.firstRow = firstRow;
    }
    return this.budget;
  }

  private readonly paint = () => {
    cancelAnimationFrame(this.again);
    const { shown, surface, tiles } = this;
    if (shown === undefined) {
      return;
    }
    const { advance, rowHeight } = tiles.metrics;
    surface.sized(
      this.size?.width ?? this.columns * advance,
      this.size?.height ?? shown.rows.length * rowHeight,
    );
    surface.clipped(this.size?.clip ?? 0);
    const budget = this.budgetFor(shown);
    const frameShown = { ...shown, selection: this.selecting.selection };
    let whole = paintRows(this.painting, frameShown, budget);
    if (!whole && tiles.full && this.refills === 0) {
      tiles.reset();
      this.warm();
      this.refills = 1;
      whole = paintRows(this.painting, frameShown, budget);
    }
    surface.draw();
    const filled = tiles.full;
    if (filled) {
      tiles.reset();
      this.warm();
    }
    const next = paintedAgain(whole, filled, this.refills);
    this.refills = next.refills;
    if (next.again) {
      this.again = requestAnimationFrame(this.paint);
    }
  };

  private readonly tipUnder = (x: number, y: number): Element | undefined =>
    this.signTipAt(x, y);

  private signTipAt(x: number, y: number): Element | undefined {
    const { shown } = this;
    const { canvas } = this.surface;
    const box = canvas.getBoundingClientRect();
    const scale = box.width > 0 ? canvas.width / box.width : 1;
    const { advance, rowHeight } = this.tiles.metrics;
    const unit =
      shown === undefined
        ? undefined
        : unitUnder(
            shown,
            advance,
            rowHeight,
            (x - box.left) * scale,
            (y - box.top) * scale,
          );
    if (unit === undefined) {
      this.signTips.clear();
      return undefined;
    }
    return this.signTips.at(
      unit.key,
      this.tipOf(unit.row, unit.from, unit.text),
      {
        left: box.left + unit.left / scale,
        top: box.top + unit.top / scale,
        width: unit.width / scale,
        height: unit.height / scale,
      },
    );
  }

  dispose(): void {
    this.signTips.clear();
    this.stopTips();
    attachSeenProbe(this.host, 'seenGlyphs', undefined);
    attachSeenProbe(this.host, 'seenDots', undefined);
    this.selecting.dispose();
    this.idle.clear();
    cancelAnimationFrame(this.again);
    this.scheme.removeEventListener('change', this.relook);
    this.surface.canvas.removeEventListener('transitionend', this.relook);
    this.pool.givenBack(this.surface);
  }
}
