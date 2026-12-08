import { isObject } from '../lib/main/json';
import { realTimer, type Timer } from '../lib/main/timer';
import type { Bounds } from './windowPlacement';

const placeSaveWait = 500;

export const placesKey = 'windowPlaces';
export const boundsKey = 'windowBounds';
export const maximizedKey = 'windowMaximized';

export interface Place {
  readonly bounds: Bounds;
  readonly maximized: boolean;
}

export interface SavedPlace {
  readonly bounds: unknown;
  readonly maximized: boolean;
}

export function savedPlace(
  get: (key: string) => unknown,
  window: string,
  first: boolean,
): SavedPlace {
  const places = get(placesKey);
  if (isObject(places)) {
    const saved = places[window];
    return isObject(saved)
      ? { bounds: saved.bounds, maximized: saved.maximized === true }
      : { bounds: undefined, maximized: false };
  }
  return first
    ? { bounds: get(boundsKey), maximized: get(maximizedKey) === true }
    : { bounds: undefined, maximized: false };
}

export function withPlaces(
  saved: unknown,
  updates: ReadonlyMap<string, Place>,
  kept: readonly string[],
): Record<string, unknown> {
  const places = isObject(saved) ? saved : {};
  return Object.fromEntries(
    kept.flatMap((id) => {
      const updated = updates.get(id);
      if (updated !== undefined) {
        return [[id, updated]];
      }
      const other = places[id];
      return other === undefined ? [] : [[id, other]];
    }),
  );
}

export class PlaceSaver {
  private readonly pending = new Set<string>();
  private stop: (() => void) | undefined;

  constructor(
    private readonly save: (ids: readonly string[]) => void,
    private readonly timer: Timer = realTimer,
    private readonly wait = placeSaveWait,
  ) {}

  changed(id: string): void {
    this.pending.add(id);
    this.stop?.();
    this.stop = this.timer(() => {
      this.stop = undefined;
      const ids = [...this.pending];
      this.pending.clear();
      if (ids.length > 0) {
        this.save(ids);
      }
    }, this.wait);
  }

  forget(id: string): void {
    this.pending.delete(id);
    if (this.pending.size === 0) {
      this.stop?.();
      this.stop = undefined;
    }
  }
}
