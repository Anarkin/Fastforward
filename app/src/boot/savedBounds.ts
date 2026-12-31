import type { Bounds } from './windowPlacement';

interface NormalBounds {
  getNormalBounds(): Bounds;
}

const scaledGrowth = 16;

export function keptBounds(
  window: NormalBounds,
  made: Bounds,
): {
  readonly moved: () => void;
  readonly resize: () => boolean;
  readonly resized: () => void;
  readonly bounds: () => Bounds;
} {
  let bounds = made;
  return {
    moved: () => {
      const moved = window.getNormalBounds();
      bounds =
        Math.abs(moved.width - bounds.width) <= scaledGrowth &&
        Math.abs(moved.height - bounds.height) <= scaledGrowth
          ? { ...bounds, x: moved.x, y: moved.y }
          : moved;
    },
    resize: () => {
      const next = window.getNormalBounds();
      if (
        Math.abs(next.width - bounds.width) <= scaledGrowth &&
        Math.abs(next.height - bounds.height) <= scaledGrowth
      ) {
        return false;
      }
      bounds = next;
      return true;
    },
    resized: () => {
      bounds = window.getNormalBounds();
    },
    bounds: () => bounds,
  };
}
