import type { Size } from '../../../lib/shared/geometry';
import type { PaintCanvas, PaintScene } from '../shared/canvas';
import type { PaintObject } from '../shared/objects';
import { createHistory, type HistoryState } from './history';
import type { Source, TabEntry } from './state';

export const emptyObjects: readonly PaintObject[] = [];

export function historyOf(entry: TabEntry | undefined): HistoryState {
  return entry?.history ?? createHistory(emptyObjects, 0);
}

export function currentTabObjects(state: Source): readonly PaintObject[] {
  if (state.tab === undefined) {
    return emptyObjects;
  }
  return state.tabs.get(state.tab)?.history?.present.objects ?? emptyObjects;
}

export function currentTabScene(state: Source): PaintScene {
  const { objects, canvas } = historyOf(
    state.tab === undefined ? undefined : state.tabs.get(state.tab),
  ).present;
  return { objects, ...(canvas !== undefined && { canvas }) };
}

export function canvasSizeOf(entry: TabEntry | undefined): Size | undefined {
  return entry?.history?.present.canvas ?? entry?.dimensions;
}

export function currentTabCanvasSize(state: Source): Size | undefined {
  return state.tab === undefined
    ? undefined
    : canvasSizeOf(state.tabs.get(state.tab));
}

export function currentTabAssetKey(state: Source): string {
  return [
    ...new Set(
      currentTabObjects(state)
        .filter((each) => each.type === 'image')
        .map((each) => each.assetId),
    ),
  ]
    .toSorted()
    .join('\n');
}

export function currentTabArea(state: Source): PaintCanvas | undefined {
  return currentTabScene(state).canvas;
}

export function currentTabRevision(state: Source): number {
  if (state.tab === undefined) {
    return 0;
  }
  return state.tabs.get(state.tab)?.history?.present.revision ?? 0;
}

export function isCurrentTabDirty(state: Source): boolean {
  if (state.unsaved) {
    return true;
  }
  if (state.tab === undefined) {
    return false;
  }
  const entry = state.tabs.get(state.tab);
  if (entry?.draftDirty === true) {
    return true;
  }
  const revision = entry?.history?.present.revision ?? 0;
  const savedRevision = entry?.savedRevision ?? 0;
  return revision !== savedRevision;
}
