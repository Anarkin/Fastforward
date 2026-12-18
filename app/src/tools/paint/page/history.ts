import type { PaintCanvas, PaintScene } from '../shared/canvas';
import type { PaintObject } from '../shared/objects';

interface HistorySnapshot extends PaintScene {
  readonly revision: number;
  readonly selectedId?: string | undefined;
  readonly merges?: string | undefined;
}

export interface HistoryState {
  readonly past: readonly HistorySnapshot[];
  readonly present: HistorySnapshot;
  readonly future: readonly HistorySnapshot[];
  readonly nextRevision: number;
}

const maxPaintHistory = 100;

export function createHistory(
  objects: readonly PaintObject[] = [],
  revision = 0,
  savedRevision = 0,
  canvas?: PaintCanvas,
): HistoryState {
  return {
    past: [],
    present: { objects, canvas, revision },
    future: [],
    nextRevision: Math.max(revision, savedRevision) + 1,
  };
}

export function commitScene(
  history: HistoryState,
  { objects, canvas }: PaintScene,
  selectedId?: string,
  merges?: string,
): HistoryState {
  const merged = merges !== undefined && history.present.merges === merges;
  const past = merged
    ? history.past
    : history.past.length >= maxPaintHistory
      ? [
          ...history.past.slice(history.past.length - maxPaintHistory + 1),
          history.present,
        ]
      : [...history.past, history.present];
  return {
    past,
    present: {
      objects,
      canvas,
      revision: history.nextRevision,
      selectedId,
      ...(merges !== undefined && { merges }),
    },
    future: [],
    nextRevision: history.nextRevision + 1,
  };
}

export function commitHistory(
  history: HistoryState,
  objects: readonly PaintObject[],
  selectedId?: string,
  merges?: string,
): HistoryState {
  return commitScene(
    history,
    { objects, canvas: history.present.canvas },
    selectedId,
    merges,
  );
}

export function replacePresent(
  history: HistoryState,
  objects: readonly PaintObject[],
): HistoryState {
  return {
    ...history,
    present: { ...history.present, objects },
  };
}

export function breakMerge(history: HistoryState): HistoryState {
  if (history.present.merges === undefined) {
    return history;
  }
  const { merges: _merges, ...present } = history.present;
  return { ...history, present };
}

export function undoHistory(history: HistoryState): HistoryState {
  if (history.past.length === 0) {
    return history;
  }
  const previous = history.past[history.past.length - 1];
  return {
    ...history,
    past: history.past.slice(0, -1),
    present: previous,
    future: [history.present, ...history.future],
  };
}

export function redoHistory(history: HistoryState): HistoryState {
  if (history.future.length === 0) {
    return history;
  }
  const [next, ...rest] = history.future;
  return {
    ...history,
    past: [...history.past, history.present],
    present: next,
    future: rest,
  };
}
