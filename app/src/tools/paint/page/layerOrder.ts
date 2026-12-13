import type { PaintObject } from '../shared/objects';

export function reordered(
  objects: readonly PaintObject[],
  id: string,
  to: number,
): readonly PaintObject[] {
  const from = objects.findIndex((each) => each.id === id);
  if (from === -1 || from === Math.min(to, objects.length - 1)) {
    return objects;
  }
  return objects.toSpliced(from, 1).toSpliced(to, 0, objects[from]);
}

export function gapAt(middles: readonly number[], y: number): number {
  return middles.filter((middle) => middle < y).length;
}

export function droppedIndex(
  count: number,
  from: number,
  gap: number,
): number | undefined {
  const shownAt = count - 1 - from;
  if (gap === shownAt || gap === shownAt + 1) {
    return undefined;
  }
  return count - 1 - (gap > shownAt ? gap - 1 : gap);
}
