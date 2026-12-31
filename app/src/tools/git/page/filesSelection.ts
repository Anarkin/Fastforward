import type { ChangeArea, FileChange } from '../shared/protocol';
import { normalizeSelection, selectedSet } from '../shared/selectedPaths';
import { areaKey } from './changesRows';
import { changesKey, treeRowOf, type FilesRow } from './filesRows';
import { fileRowKey } from './treeLayout';

export type FileClickMode = 'toggle' | 'range' | 'addRange';

export interface SelectionAnchor {
  readonly area: ChangeArea | undefined;
  readonly path: string;
}

export interface MultiFileSelection {
  readonly area: ChangeArea | undefined;
  readonly path: string | undefined;
  readonly paths: readonly string[] | undefined;
}

export interface SelectionOutcome extends MultiFileSelection {
  readonly anchor: SelectionAnchor | undefined;
  readonly focusKey: string;
}

function visibleChangedPaths(
  rows: readonly FilesRow[],
  area: ChangeArea | undefined,
): string[] {
  const result: string[] = [];
  for (const row of rows) {
    if (row.area !== area) {
      continue;
    }
    const tree = treeRowOf(row);
    if (tree?.kind === 'file' && tree.change !== undefined) {
      result.push(tree.path);
    }
  }
  return result;
}

function orderedPaths(
  visible: readonly string[],
  picked: ReadonlySet<string>,
): string[] {
  const seen = new Set(visible);
  return [
    ...visible.filter((path) => picked.has(path)),
    ...[...picked].filter((path) => !seen.has(path)),
  ];
}

function changedSelection(
  current: MultiFileSelection,
  area: ChangeArea | undefined,
  allowed: ReadonlySet<string>,
): Set<string> {
  if (current.area !== area) {
    return new Set();
  }
  const kept = new Set<string>();
  for (const path of selectedSet(current.path, current.paths)) {
    if (allowed.has(path)) {
      kept.add(path);
    }
  }
  return kept;
}

export function clickSelection(
  rows: readonly FilesRow[],
  index: number,
  mode: FileClickMode,
  current: MultiFileSelection,
  anchor: SelectionAnchor | undefined,
  sectionFiles?: readonly FileChange[],
): SelectionOutcome | undefined {
  const row = rows[index];
  const tree = treeRowOf(row);
  if (row === undefined || tree?.kind !== 'file' || tree.change === undefined) {
    return undefined;
  }
  const { area } = row;
  const visible = visibleChangedPaths(rows, area);
  const allowed =
    sectionFiles === undefined
      ? new Set(visible)
      : new Set(sectionFiles.map((file) => file.path));
  const currentSet = changedSelection(current, area, allowed);
  const clickedAnchor: SelectionAnchor = { area, path: tree.path };
  if (mode === 'toggle') {
    if (current.area !== area || currentSet.size === 0) {
      return {
        area,
        path: tree.path,
        paths: undefined,
        anchor: clickedAnchor,
        focusKey: areaKey(area, fileRowKey(tree.path)),
      };
    }
    const next = new Set(currentSet);
    if (!next.delete(tree.path)) {
      next.add(tree.path);
    }
    if (next.size === 0) {
      return {
        area,
        path: undefined,
        paths: undefined,
        anchor: undefined,
        focusKey: areaKey(area, changesKey),
      };
    }
    const ordered = orderedPaths(visible, next);
    const normalized = normalizeSelection(undefined, ordered);
    const focusedPath =
      normalized.path ?? (next.has(tree.path) ? tree.path : ordered[0]);
    return {
      area,
      ...normalized,
      anchor: clickedAnchor,
      focusKey: areaKey(area, fileRowKey(focusedPath)),
    };
  }
  const effectiveAnchor =
    anchor?.area === area
      ? anchor
      : current.area === area && current.path !== undefined
        ? { area, path: current.path }
        : undefined;
  const from =
    effectiveAnchor === undefined ? -1 : visible.indexOf(effectiveAnchor.path);
  const to = visible.indexOf(tree.path);
  if (from === -1 || to === -1 || effectiveAnchor === undefined) {
    return {
      area,
      path: tree.path,
      paths: undefined,
      anchor: clickedAnchor,
      focusKey: areaKey(area, fileRowKey(tree.path)),
    };
  }
  const slice = visible.slice(Math.min(from, to), Math.max(from, to) + 1);
  const next =
    mode === 'addRange' ? new Set([...currentSet, ...slice]) : new Set(slice);
  const ordered = orderedPaths(visible, next);
  const normalized = normalizeSelection(undefined, ordered);
  return {
    area,
    ...normalized,
    anchor: effectiveAnchor,
    focusKey: areaKey(area, fileRowKey(tree.path)),
  };
}

function folderFiles(
  sectionFiles: readonly FileChange[],
  folderPath: string,
): string[] {
  const trimmed = folderPath.replace(/\/+$/, '');
  const prefix = `${trimmed}/`;
  return sectionFiles
    .filter((file) => file.path === trimmed || file.path.startsWith(prefix))
    .map((file) => file.path);
}

export function folderClickSelection(
  area: ChangeArea | undefined,
  folderPath: string,
  sectionFiles: readonly FileChange[],
  mode: FileClickMode | undefined,
  current: MultiFileSelection,
  allChangedFiles: readonly FileChange[] = sectionFiles,
): SelectionOutcome | undefined {
  if (mode === 'range' || mode === 'addRange') {
    return undefined;
  }
  const paths = folderFiles(sectionFiles, folderPath);
  if (paths.length === 0) {
    return undefined;
  }
  if (mode === undefined) {
    const normalized = normalizeSelection(undefined, paths);
    return {
      area,
      ...normalized,
      anchor: { area, path: paths[0] },
      focusKey: areaKey(area, fileRowKey(paths[0])),
    };
  }
  const allowed = new Set(allChangedFiles.map((file) => file.path));
  const currentSet = changedSelection(current, area, allowed);
  if (current.area !== area || currentSet.size === 0) {
    const normalized = normalizeSelection(undefined, paths);
    return {
      area,
      ...normalized,
      anchor: { area, path: paths[0] },
      focusKey: areaKey(area, fileRowKey(paths[0])),
    };
  }
  const allSelected = paths.every((path) => currentSet.has(path));
  const next = new Set(currentSet);
  for (const path of paths) {
    if (allSelected) {
      next.delete(path);
    } else {
      next.add(path);
    }
  }
  if (next.size === 0) {
    return {
      area,
      path: undefined,
      paths: undefined,
      anchor: undefined,
      focusKey: areaKey(area, changesKey),
    };
  }
  const ordered = orderedPaths(
    sectionFiles.map((file) => file.path),
    next,
  );
  const normalized = normalizeSelection(undefined, ordered);
  const focusedPath = normalized.path ?? (allSelected ? ordered[0] : paths[0]);
  return {
    area,
    ...normalized,
    anchor: { area, path: paths[0] },
    focusKey: areaKey(area, fileRowKey(focusedPath)),
  };
}

export function allSectionPaths(
  sides: readonly {
    readonly area: ChangeArea | undefined;
    readonly files: readonly FileChange[];
  }[],
  activeArea: ChangeArea | undefined,
  workingTree: boolean,
):
  | { readonly area: ChangeArea | undefined; readonly paths: readonly string[] }
  | undefined {
  if (!workingTree) {
    const only = sides.find((side) => side.area === undefined);
    return only === undefined || only.files.length === 0
      ? undefined
      : { area: undefined, paths: only.files.map((file) => file.path) };
  }
  if (activeArea === 'staged' || activeArea === 'unstaged') {
    const chosen = sides.find((side) => side.area === activeArea);
    return chosen === undefined || chosen.files.length === 0
      ? undefined
      : { area: activeArea, paths: chosen.files.map((file) => file.path) };
  }
  const unstaged = sides.find((side) => side.area === 'unstaged');
  if (unstaged !== undefined && unstaged.files.length > 0) {
    return {
      area: 'unstaged',
      paths: unstaged.files.map((file) => file.path),
    };
  }
  const staged = sides.find((side) => side.area === 'staged');
  if (staged !== undefined && staged.files.length > 0) {
    return {
      area: 'staged',
      paths: staged.files.map((file) => file.path),
    };
  }
  return undefined;
}
