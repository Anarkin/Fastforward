import { compareFiles, showFiles } from './diff';
import { stashFiles, type Stash } from './stashes';
import {
  comparePatchArgs,
  pathspecs,
  showPatchArgs,
  type PatchScope,
} from '../../../components/diff/main/args';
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
  type GitToWebviewOf,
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

export function sameFileContent(
  shown: GitToWebviewOf<'diff' | 'fileContent'> | undefined,
  next: {
    readonly hash: string;
    readonly path: string;
    readonly area: ChangeArea | undefined;
    readonly content: string;
    readonly binary: boolean;
    readonly id?: string;
    readonly link?: true;
  },
): boolean {
  return (
    shown?.type === 'fileContent' &&
    shown.hash === next.hash &&
    shown.path === next.path &&
    shown.area === next.area &&
    shown.content === next.content &&
    shown.binary === next.binary &&
    shown.id === next.id &&
    shown.link === next.link
  );
}

export function sameShownDiff(
  shown: GitToWebviewOf<'diff' | 'fileContent'> | undefined,
  next: {
    readonly hash: string;
    readonly path: string | undefined;
    readonly paths: readonly string[] | undefined;
    readonly area: ChangeArea | undefined;
    readonly patch: string;
    readonly leftOut: readonly LeftOut[] | undefined;
    readonly whitespaceOnly: readonly string[];
    readonly sizes: { readonly old: number; readonly new: number } | undefined;
  },
): boolean {
  return (
    shown?.type === 'diff' &&
    shown.hash === next.hash &&
    shown.path === next.path &&
    sameSelectedPaths(shown.paths, next.paths) &&
    shown.area === next.area &&
    shown.patch === next.patch &&
    JSON.stringify(shown.leftOut) === JSON.stringify(next.leftOut) &&
    JSON.stringify(shown.whitespaceOnly ?? []) ===
      JSON.stringify(next.whitespaceOnly) &&
    JSON.stringify(shown.sizes) === JSON.stringify(next.sizes)
  );
}

export function budgetedCommands(
  hash: string,
  stash:
    | { readonly commit: string; readonly untracked?: string | undefined }
    | undefined,
  scope: PatchScope,
): string[][] {
  const compared = comparedOf(hash);
  const commands = compared
    ? [comparePatchArgs(compared.from, compared.to, scope)]
    : stash
      ? [
          showPatchArgs(stash.commit, scope),
          ...(stash.untracked === undefined
            ? []
            : [showPatchArgs(stash.untracked, scope)]),
        ]
      : [showPatchArgs(hash, scope)];
  return commands.map((args) => [...args, ...pathspecs(scope)]);
}

export function sameShownFiles(
  shown: GitToWebviewOf<'files'> | undefined,
  hash: string,
  files: readonly FileChange[],
  staged: readonly FileChange[] | undefined,
  all: readonly FileChange[] | undefined,
): boolean {
  return (
    shown?.hash === hash &&
    JSON.stringify([shown.files, shown.staged, shown.all]) ===
      JSON.stringify([files, staged, all])
  );
}

export function openFileDiffs(
  fileDiffs: ReadonlyMap<string, GitToWebviewOf<'fileDiff'>> | undefined,
  hash: string,
  changes: ReadonlyMap<string, FileChange>,
  selectedPaths: readonly string[] | undefined,
): GitToWebviewOf<'fileDiff'>[] {
  return [...(fileDiffs?.values() ?? [])].filter(
    (sent) =>
      sent.hash === hash &&
      changes.has(sent.path) &&
      (selectedPaths === undefined || selectedPaths.includes(sent.path)),
  );
}

export function commitFilesOf(
  gitPath: string,
  root: string,
  hash: string,
  stash: Stash | undefined,
  signal: AbortSignal,
): Promise<FileChange[]> {
  const compared = comparedOf(hash);
  return compared
    ? compareFiles(gitPath, root, compared.from, compared.to, signal)
    : stash
      ? stashFiles(gitPath, root, stash, signal)
      : showFiles(gitPath, root, hash, signal);
}
