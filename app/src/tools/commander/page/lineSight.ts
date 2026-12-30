import type { Box } from '../../../lib/shared/geometry';
import type { CutCell, LinePointed } from './lineRecords';

export interface PointerPlaces {
  readonly gitLeft: number;
  readonly gitSize: number;
  readonly check?: {
    readonly left: number;
    readonly top: number;
    readonly size: number;
  };
  readonly name: Box;
  readonly extension?: Box | undefined;
  readonly size: Box;
  readonly date: Box;
}

const mostInks = 1000;

export class LineSight {
  pointed: LinePointed | undefined;
  places: PointerPlaces | undefined;
  private readonly inks = new Map<number, string>();
  private readonly cuts = new Map<number, readonly CutCell[]>();
  private cutsKey: string | undefined;
  private drawing: () => void = () => {};

  drawWith(draw: () => void): void {
    this.drawing = draw;
  }

  stopDrawing(draw: () => void): void {
    if (this.drawing === draw) {
      this.drawing = () => {};
    }
  }

  redraw(): void {
    this.drawing();
  }

  point(now: LinePointed | undefined): void {
    const before = this.pointed;
    if (before?.index !== now?.index || before?.overCheck !== now?.overCheck) {
      this.pointed = now;
      this.drawing();
    }
  }

  place(places: PointerPlaces): void {
    this.places = places;
  }

  cutsFor(key: string): void {
    if (this.cutsKey !== key) {
      this.cutsKey = key;
      this.cuts.clear();
    }
  }

  recordedCut(index: number, parts: readonly CutCell[]): void {
    if (parts.length === 0) {
      this.cuts.delete(index);
      return;
    }
    this.cuts.set(index, parts);
    if (this.cuts.size > mostInks) {
      const [oldest] = this.cuts.keys();
      if (oldest !== undefined) {
        this.cuts.delete(oldest);
      }
    }
  }

  cutOf(index: number): readonly CutCell[] | undefined {
    return this.cuts.get(index);
  }

  inked(index: number, ink: string): void {
    this.inks.set(index, ink);
    if (this.inks.size > mostInks) {
      const [oldest] = this.inks.keys();
      if (oldest !== undefined) {
        this.inks.delete(oldest);
      }
    }
  }

  inkOf(index: number): string | undefined {
    return this.inks.get(index);
  }
}
