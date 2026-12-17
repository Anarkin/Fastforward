import {
  deferredChanges,
  leftOutChanges,
  patchPathBudget,
} from '../../../components/diff/shared/patchBudget';
import { comparedOf } from '../../../lib/shared/comparisons';
import {
  workingTreeHash,
  type ChangeArea,
  type FileChange,
  type LeftOut,
} from '../shared/protocol';
import { normalizeSelection, sameSelectedPaths } from '../shared/selectedPaths';
import {
  listsAlike,
  type WorkingTree,
  type WorkingTreeDiff,
} from './workingTree';
import type { TabState } from './tabState';

export function listedBefore(
  { workingTree, scanned }: TabState,
  hash: string,
):
  | (Pick<WorkingTree, 'files' | 'staged'> & {
      readonly all: readonly FileChange[];
    })
  | undefined {
  return hash === workingTreeHash &&
    workingTree?.all !== undefined &&
    scanned !== undefined &&
    listsAlike(workingTree, scanned)
    ? {
        files: workingTree.files,
        staged: workingTree.staged,
        all: workingTree.all.files,
      }
    : undefined;
}

export interface WorkingTreeSubset {
  readonly include: readonly string[];
  readonly leftOut: readonly LeftOut[];
}

export interface CommitSubset {
  readonly included: readonly FileChange[];
  readonly include: readonly string[];
  readonly overflow: readonly LeftOut[];
}

export function workingTreeSubset(
  files: readonly FileChange[],
): WorkingTreeSubset {
  const deferred = deferredChanges(files);
  const included = files.filter((file) => !deferred.has(file.path));
  return {
    include: included.flatMap((file) =>
      file.oldPath ? [file.oldPath, file.path] : [file.path],
    ),
    leftOut: leftOutChanges(files),
  };
}

export function commitSubset(files: readonly FileChange[]): CommitSubset {
  const included: FileChange[] = [];
  const overflow: LeftOut[] = [];
  let pathChars = 0;
  for (const file of files) {
    const cost = file.path.length + (file.oldPath?.length ?? 0);
    if (included.length > 0 && pathChars + cost > patchPathBudget) {
      overflow.push({ path: file.path, lines: undefined });
    } else {
      included.push(file);
      pathChars += cost;
    }
  }
  return {
    included,
    include: included.flatMap((file) =>
      file.oldPath ? [file.oldPath, file.path] : [file.path],
    ),
    overflow,
  };
}

export function pickedChanges(
  changes: ReadonlyMap<string, FileChange>,
  selectedPaths: readonly string[] | undefined,
): readonly FileChange[] | undefined {
  if (selectedPaths === undefined) {
    return undefined;
  }
  const set = new Set(selectedPaths);
  return [...changes.values()].filter((each) => set.has(each.path));
}

export function leftOutWhenSelected(change: FileChange): LeftOut[] {
  const measured = !change.uncounted || change.bytes !== undefined;
  return measured ? leftOutChanges([change]) : [];
}

export function workingTreeDiffOf(hash: string): WorkingTreeDiff | undefined {
  const compared = comparedOf(hash);
  if (
    !compared ||
    compared.from === compared.to ||
    (compared.from !== workingTreeHash && compared.to !== workingTreeHash)
  ) {
    return undefined;
  }
  return compared.to === workingTreeHash
    ? { base: compared.from, reverse: false }
    : { base: compared.to, reverse: true };
}

export function areaOf(area: ChangeArea | undefined): { area?: ChangeArea } {
  return area === undefined ? {} : { area };
}

export function pruneSelectedPaths(
  changes: ReadonlyMap<string, FileChange>,
  paths: readonly string[] | undefined,
):
  | {
      readonly path: string | undefined;
      readonly paths: readonly string[] | undefined;
    }
  | undefined {
  if (paths === undefined) {
    return undefined;
  }
  const remaining = paths.filter((each) => changes.has(each));
  if (sameSelectedPaths(remaining, paths)) {
    return undefined;
  }
  return normalizeSelection(undefined, remaining);
}
