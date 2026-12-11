import type { PaintObject } from '../shared/objects';

interface HistorySnapshot {
  readonly objects: readonly PaintObject[];
  readonly revision: number;
  readonly selectedId?: string | undefined;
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
): HistoryState {
  return {
    past: [],
    present: { objects, revision },
    future: [],
    nextRevision: Math.max(revision, savedRevision) + 1,
  };
}

export function commitHistory(
  history: HistoryState,
  objects: readonly PaintObject[],
  selectedId?: string,
): HistoryState {
  const past =
    history.past.length >= maxPaintHistory
      ? [
          ...history.past.slice(history.past.length - maxPaintHistory + 1),
          history.present,
        ]
      : [...history.past, history.present];
  return {
    past,
    present: { objects, revision: history.nextRevision, selectedId },
    future: [],
    nextRevision: history.nextRevision + 1,
  };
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
