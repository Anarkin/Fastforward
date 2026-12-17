import { strings } from '../../../lib/shared/strings';
import {
  maxStagedPaths,
  workingTreeHash,
  type ChangeArea,
  type FileChange,
} from '../shared/protocol';
import type { FileRowLook } from './fileRowLooks';

export const dragThresholdPx = 5;

const edgeZonePx = 28;

const maxEdgeScrollPx = 14;

export interface FilesDragPayload {
  readonly sourceArea: ChangeArea;
  readonly targetArea: ChangeArea;
  readonly paths: readonly string[];
  readonly label: string;
}

export interface FilesDragContext {
  readonly hash: string | undefined;
  readonly busy: boolean;
  readonly selectionArea: ChangeArea | undefined;
  readonly selectedPaths: readonly string[] | undefined;
  readonly filtering: boolean;
  readonly sectionFiles: readonly FileChange[];
}

export function dragPayloadForRow(
  look: FileRowLook | undefined,
  {
    hash,
    busy,
    selectionArea,
    selectedPaths,
    filtering,
    sectionFiles,
  }: FilesDragContext,
): FilesDragPayload | undefined {
  if (
    look === undefined ||
    hash !== workingTreeHash ||
    busy ||
    look.kind === 'header' ||
    (look.area !== 'staged' && look.area !== 'unstaged')
  ) {
    return undefined;
  }
  const sourceArea = look.area;
  const targetArea: ChangeArea =
    sourceArea === 'unstaged' ? 'staged' : 'unstaged';
  if (look.kind === 'file') {
    if (look.change === undefined) {
      return undefined;
    }
    if (
      selectionArea === sourceArea &&
      selectedPaths !== undefined &&
      selectedPaths.length >= 2 &&
      selectedPaths.includes(look.path)
    ) {
      return {
        sourceArea,
        targetArea,
        paths: [...selectedPaths],
        label: strings.files.dragFiles(selectedPaths.length),
      };
    }
    return {
      sourceArea,
      targetArea,
      paths: [look.path],
      label: look.name,
    };
  }
  if (!look.changed) {
    return undefined;
  }
  if (filtering) {
    const trimmed = look.path.replace(/\/+$/, '');
    const prefix = `${trimmed}/`;
    const matched = sectionFiles
      .filter((file) => file.path === trimmed || file.path.startsWith(prefix))
      .map((file) => file.path);
    if (matched.length === 0 || matched.length > maxStagedPaths) {
      return undefined;
    }
    return {
      sourceArea,
      targetArea,
      paths: matched,
      label: look.name,
    };
  }
  return {
    sourceArea,
    targetArea,
    paths: [look.path],
    label: look.name,
  };
}

export function dropTargetAt(
  expectedTarget: ChangeArea,
  hoveredArea: ChangeArea | undefined,
  overFloatingZone: boolean,
): ChangeArea | undefined {
  if (overFloatingZone || hoveredArea === expectedTarget) {
    return expectedTarget;
  }
  return undefined;
}

export function visibleDropAreas(
  hits: readonly {
    readonly index: number;
    readonly top: number;
    readonly height: number;
    readonly pinned: boolean;
  }[],
  viewportHeight: number,
  areaOf: (index: number) => ChangeArea | undefined,
): (ChangeArea | undefined)[] {
  const pinnedBottom = hits.reduce(
    (bottom, row) =>
      row.pinned ? Math.max(bottom, row.top + row.height) : bottom,
    0,
  );
  return hits
    .filter((row) =>
      row.pinned
        ? row.top + row.height > 0 && row.top < viewportHeight
        : row.top + row.height > pinnedBottom && row.top < viewportHeight,
    )
    .map((row) => areaOf(row.index));
}

export function needsFloatingDropZone(
  targetArea: ChangeArea,
  visibleAreas: readonly (ChangeArea | undefined)[],
): boolean {
  return !visibleAreas.includes(targetArea);
}

export function emptySpaceArea(
  relativeX: number,
  relativeY: number,
  width: number,
  height: number,
  lastRowBottom: number | undefined,
  lastRowArea: ChangeArea | undefined,
): ChangeArea | undefined {
  if (
    lastRowBottom === undefined ||
    lastRowArea !== 'unstaged' ||
    relativeX < 0 ||
    relativeX > width ||
    relativeY < lastRowBottom ||
    relativeY > height
  ) {
    return undefined;
  }
  return 'unstaged';
}

export function edgeScrollStep(
  relativeY: number,
  height: number,
  overFloatingZone = false,
): number {
  if (overFloatingZone || height <= 0) {
    return 0;
  }
  if (relativeY < edgeZonePx) {
    const factor = Math.min(
      1,
      Math.max(0, (edgeZonePx - relativeY) / edgeZonePx),
    );
    return -Math.ceil(factor * maxEdgeScrollPx);
  }
  if (relativeY > height - edgeZonePx) {
    const factor = Math.min(
      1,
      Math.max(0, (relativeY - (height - edgeZonePx)) / edgeZonePx),
    );
    return Math.ceil(factor * maxEdgeScrollPx);
  }
  return 0;
}
