import { laidOut } from '../../../lib/page/pixelBoxes';
import type { CellFrame } from './cellFrame';
import type { CellSurface } from './cellSurface';
import { HeldSurface } from './heldSurface';
import { RunAtlas } from './runAtlas';
import type { RowPaint } from './runText';
import type { Shape } from './shapeLayer';

export interface RowRecord extends RowPaint {
  readonly sign: unknown;
}

export interface ListView {
  readonly cells: CellSurface;
  readonly runs: RunAtlas;
  readonly scale: number;
  readonly width: number;
  readonly origin: number;
  readonly viewHeight: number;
  readonly pixelWidth: number;
  readonly pixelHeight: number;
  readonly originPixels: number;
  readonly shiftX: number;
}

export interface ShownRow<Row extends RowRecord> {
  readonly row: Row;
  readonly pinned: boolean;
}

export type Presented = 'drawn' | 'same' | 'full';

export function drawnWithRoom(frame: () => Presented | undefined): void {
  if (frame() === 'full') {
    frame();
  }
}

const tileStride = 8;

function shiftedShape(shape: Shape, originPixels: number): Shape {
  switch (shape.kind) {
    case 'rect':
    case 'rounded':
    case 'disc':
    case 'ring':
      return { ...shape, y: shape.y - originPixels };
    case 'curve':
      return {
        ...shape,
        fromY: shape.fromY - originPixels,
        toY: shape.toY - originPixels,
        ...(shape.hole !== undefined && {
          hole: { ...shape.hole, y: shape.hole.y - originPixels },
        }),
      };
    default:
      return shape satisfies never;
  }
}

function replay(row: RowPaint, originPixels: number, into: CellFrame): void {
  const { rects, tiles } = row;
  for (let at = 0; at < rects.length; at += 5) {
    into.rect(
      rects[at] ?? 0,
      (rects[at + 1] ?? 0) - originPixels,
      rects[at + 2] ?? 0,
      rects[at + 3] ?? 0,
      rects[at + 4] ?? 0,
    );
  }
  for (let at = 0; at < tiles.length; at += tileStride) {
    into.tile(
      tiles[at] ?? 0,
      (tiles[at + 1] ?? 0) - originPixels,
      tiles[at + 2] ?? 0,
      tiles[at + 3] ?? 0,
      tiles[at + 4] ?? 0,
      tiles[at + 5] ?? 0,
      tiles[at + 6] ?? 0,
      tiles[at + 7] ?? 0,
    );
  }
}

export class ListCanvas<Row extends RowRecord> {
  private readonly held: HeldSurface;
  private surface: CellSurface | undefined;
  private host: HTMLElement | undefined;
  private atlas: RunAtlas | undefined;
  private kept:
    | {
        readonly key: string;
        readonly owner: unknown;
        readonly rows: Map<string, Row>;
      }
    | undefined;
  private last:
    | {
        readonly surface: CellSurface;
        readonly key: string;
        readonly rows: readonly ShownRow<Row>[];
      }
    | undefined;
  private resetGeneration = -1;

  constructor(className: string) {
    this.held = new HeldSurface(className);
  }

  viewOf(
    host: HTMLElement,
    list: HTMLElement,
    scale: number,
    tileHeight: number,
  ): ListView | undefined {
    const reattached =
      this.host !== host ||
      (this.surface !== undefined &&
        this.surface.canvas.parentElement !== host);
    const surface = this.held.in(host);
    if (surface === undefined) {
      this.surface = undefined;
      this.atlas?.dispose();
      this.atlas = undefined;
      this.kept = undefined;
      this.last = undefined;
      this.resetGeneration = -1;
      return undefined;
    }
    if (this.surface !== surface) {
      this.surface = surface;
      this.atlas?.dispose();
      this.atlas = undefined;
      this.kept = undefined;
      this.last = undefined;
      this.resetGeneration = -1;
    } else if (reattached) {
      this.last = undefined;
    }
    this.host = host;
    if (this.atlas?.tileHeight !== tileHeight) {
      this.atlas?.dispose();
      this.atlas = new RunAtlas(surface.device, tileHeight);
      this.kept = undefined;
      this.last = undefined;
      this.resetGeneration = -1;
    }
    const spacer = (host.parentElement ?? list).getBoundingClientRect();
    const across = laidOut(spacer.left * scale);
    const box = list.getBoundingClientRect();
    const width = spacer.width;
    const origin = box.top + list.clientTop - spacer.top;
    const viewHeight = Math.min(list.clientHeight, spacer.height);
    const pixelWidth = Math.round(width * scale);
    const pixelHeight = Math.ceil(viewHeight * scale);
    host.style.display = '';
    host.style.width = `${pixelWidth / scale}px`;
    host.style.height = `${pixelHeight / scale}px`;
    host.style.marginBottom = `${-pixelHeight / scale}px`;
    const cells = this.surface;
    cells.sized(pixelWidth, pixelHeight);
    cells.texturedBy(this.atlas.texture);
    return {
      cells,
      runs: this.atlas,
      scale,
      width,
      origin,
      viewHeight,
      pixelWidth,
      pixelHeight,
      originPixels: Math.round(origin * scale),
      shiftX: across - Math.round(across),
    };
  }

  rowsFor(key: string, owner: unknown): Map<string, Row> {
    const full = `${key} ${this.atlas?.generation ?? 0}`;
    if (this.kept?.key !== full || this.kept.owner !== owner) {
      this.kept = { key: full, owner, rows: new Map() };
    }
    return this.kept.rows;
  }

  present(
    view: ListView,
    shown: readonly ShownRow<Row>[],
    frameKey: string,
    finish: (cells: CellSurface) => void = () => {},
    shapes: readonly Shape[] = [],
    shapesOrigin = 0,
    underRowShapes: readonly Shape[] = [],
  ): Presented {
    const { cells, runs, originPixels } = view;
    const key = `${frameKey} ${runs.generation}`;
    const before = this.last;
    if (
      before !== undefined &&
      before.surface === cells &&
      before.key === key &&
      before.rows.length === shown.length &&
      before.rows.every(
        (each, at) =>
          each.row === shown[at]?.row && each.pinned === shown[at]?.pinned,
      )
    ) {
      return 'same';
    }
    cells.frame.reset();
    cells.under.reset();
    this.last = { surface: cells, key, rows: [...shown] };
    const rowShapes: Shape[] = [];
    const underShapes: Shape[] = [];
    for (const each of shown) {
      replay(
        each.row,
        each.pinned ? 0 : originPixels,
        each.pinned ? cells.under : cells.frame,
      );
      if (each.row.shapes !== undefined) {
        if (each.pinned) {
          underShapes.push(...each.row.shapes);
        } else {
          for (const shape of each.row.shapes) {
            rowShapes.push(shiftedShape(shape, originPixels));
          }
        }
      }
    }
    const allShapes =
      underRowShapes.length === 0 && rowShapes.length === 0
        ? shapes
        : [...underRowShapes, ...rowShapes, ...shapes];
    finish(cells);
    if (runs.full) {
      if (runs.generation === this.resetGeneration) {
        runs.flush();
        cells.underShaped(underShapes, 0);
        cells.shaped(allShapes, shapesOrigin);
        cells.draw();
        runs.reset();
        this.kept = undefined;
        this.last = undefined;
        this.resetGeneration = -1;
        return 'drawn';
      }
      runs.reset();
      this.kept = undefined;
      this.last = undefined;
      this.resetGeneration = runs.generation;
      return 'full';
    }
    this.resetGeneration = -1;
    runs.flush();
    cells.underShaped(underShapes, 0);
    cells.shaped(allShapes, shapesOrigin);
    cells.draw();
    return 'drawn';
  }

  dispose(): void {
    this.held.dispose();
    this.atlas?.dispose();
    this.surface = undefined;
    this.host = undefined;
    this.atlas = undefined;
    this.kept = undefined;
    this.last = undefined;
    this.resetGeneration = -1;
  }
}
