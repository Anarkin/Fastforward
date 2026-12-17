import type {
  ContextMenuItem,
  OpenMenu,
} from '../../../lib/page/contextMenuItem';
import { wholePath } from '../../../lib/page/pathLooks';
import type { PathMenuAsk } from '../../../lib/page/pathMenu';
import { strings } from '../../../lib/shared/strings';
import {
  maxStagedPaths,
  workingTreeHash,
  type ChangeArea,
  type ConflictSide,
  type FileChange,
  type InProgressKind,
} from '../shared/protocol';
import {
  discardAllCounts,
  discardFilesCounts,
  discardFolderCounts,
  type DiscardAsk,
} from './discardAsk';
import type { FileRowLook } from './fileRowLooks';

export interface FilesMenuContext {
  readonly hash: string | undefined;
  readonly root: string | undefined;
  readonly files: readonly FileChange[];
  readonly staged: readonly FileChange[] | undefined;
  readonly filtering?: boolean | undefined;
  readonly filteredFiles?: readonly FileChange[] | undefined;
  readonly filteredStaged?: readonly FileChange[] | undefined;
  readonly inProgress: InProgressKind | undefined;
  readonly selectedArea?: ChangeArea | undefined;
  readonly selectedPaths?: readonly string[] | undefined;
  readonly stage: (paths?: readonly string[]) => void;
  readonly unstage: (paths?: readonly string[]) => void;
  readonly resolveConflict: (path: string, side: ConflictSide) => void;
  readonly askDiscard: (ask: DiscardAsk) => void;
  readonly showMenu: (menu: OpenMenu) => void;
  readonly openPathMenu: (ask: PathMenuAsk, area?: ChangeArea) => void;
}

function headerItems(
  look: Extract<FileRowLook, { readonly kind: 'header' }>,
  { files, staged, inProgress, stage, unstage, askDiscard }: FilesMenuContext,
): ContextMenuItem[] {
  const stagedCount = staged?.length ?? 0;
  const unstagedCount = files.length;
  if (look.area === undefined) {
    const allCounts = discardAllCounts(files, staged, 'all');
    return [
      {
        label: strings.files.stageAll,
        disabled: unstagedCount === 0,
        onClick: () => stage(),
      },
      {
        label: strings.files.unstageAll,
        disabled: stagedCount === 0,
        onClick: () => unstage(),
      },
      { separator: true },
      {
        label: strings.files.discardAll,
        disabled:
          inProgress !== undefined ||
          allCounts.trackedCount + allCounts.untrackedCount === 0,
        onClick: () => askDiscard({ kind: 'all', scope: 'all', ...allCounts }),
      },
    ];
  }
  if (look.area === 'staged') {
    return [
      {
        label: strings.files.unstageAll,
        disabled: stagedCount === 0,
        onClick: () => unstage(),
      },
    ];
  }
  const unstagedCounts = discardAllCounts(files, staged, 'unstaged');
  return [
    {
      label: strings.files.stageAll,
      disabled: unstagedCount === 0,
      onClick: () => stage(),
    },
    { separator: true },
    {
      label: strings.files.discardAll,
      disabled:
        unstagedCounts.trackedCount + unstagedCounts.untrackedCount === 0,
      onClick: () =>
        askDiscard({ kind: 'all', scope: 'unstaged', ...unstagedCounts }),
    },
  ];
}

function matchedFolderPaths(
  sectionFiles: readonly FileChange[],
  folder: string,
): string[] {
  const trimmed = folder.replace(/\/+$/, '');
  const prefix = `${trimmed}/`;
  return sectionFiles
    .filter((file) => file.path === trimmed || file.path.startsWith(prefix))
    .map((file) => file.path);
}

function rowActions(
  look: Exclude<FileRowLook, { readonly kind: 'header' }>,
  {
    hash,
    files,
    staged,
    filtering,
    filteredFiles,
    filteredStaged,
    inProgress,
    stage,
    unstage,
    resolveConflict,
    askDiscard,
  }: FilesMenuContext,
): ContextMenuItem[] {
  if (hash !== workingTreeHash) {
    return [];
  }
  const changed =
    look.kind === 'file' ? look.change !== undefined : look.changed;
  if (!changed) {
    return [];
  }
  if (look.area === 'unstaged') {
    if (look.kind === 'file' && look.change?.conflict === true) {
      const canTakeSide =
        look.change.submodule !== true && !look.path.endsWith('/');
      return [
        {
          label: strings.files.markResolved,
          onClick: () => stage([look.path]),
        },
        { separator: true },
        {
          label:
            inProgress === 'rebase'
              ? strings.files.useOursRebase
              : strings.files.useOurs,
          disabled: !canTakeSide,
          ...(canTakeSide && {
            onClick: () => resolveConflict(look.path, 'ours'),
          }),
        },
        {
          label:
            inProgress === 'rebase'
              ? strings.files.useTheirsRebase
              : strings.files.useTheirs,
          disabled: !canTakeSide,
          ...(canTakeSide && {
            onClick: () => resolveConflict(look.path, 'theirs'),
          }),
        },
        { separator: true },
        {
          label: strings.files.discard,
          disabled: true,
        },
      ];
    }
    if (look.kind === 'folder' && filtering === true) {
      const visible = filteredFiles ?? files;
      const matched = matchedFolderPaths(visible, look.path);
      const canStage = matched.length > 0 && matched.length <= maxStagedPaths;
      const discardable = discardFilesCounts(visible, matched);
      const canDiscard =
        discardable.paths.length > 0 &&
        discardable.paths.length <= maxStagedPaths;
      return [
        {
          label: strings.files.stage,
          disabled: !canStage,
          ...(canStage && { onClick: () => stage(matched) }),
        },
        { separator: true },
        {
          label: strings.files.discard,
          disabled: !canDiscard,
          ...(canDiscard && {
            onClick: () => askDiscard({ kind: 'files', ...discardable }),
          }),
        },
      ];
    }
    const actions: ContextMenuItem[] = [
      {
        label: strings.files.stage,
        onClick: () => stage([look.path]),
      },
      { separator: true },
    ];
    if (look.kind === 'file') {
      const canDiscard =
        look.change !== undefined &&
        look.change.submodule !== true &&
        !look.path.endsWith('/');
      actions.push({
        label: strings.files.discard,
        disabled: !canDiscard,
        onClick: () =>
          askDiscard({
            kind: 'file',
            path: look.path,
            untracked: look.change?.status === 'U',
          }),
      });
    } else {
      const counts = discardFolderCounts(files, look.path);
      actions.push({
        label: strings.files.discard,
        disabled: counts.trackedCount + counts.untrackedCount === 0,
        onClick: () =>
          askDiscard({ kind: 'folder', path: look.path, ...counts }),
      });
    }
    return actions;
  }
  if (look.area === 'staged') {
    if (look.kind === 'folder' && filtering === true) {
      const matched = matchedFolderPaths(
        filteredStaged ?? staged ?? [],
        look.path,
      );
      const canUnstage = matched.length > 0 && matched.length <= maxStagedPaths;
      return [
        {
          label: strings.files.unstage,
          disabled: !canUnstage,
          ...(canUnstage && { onClick: () => unstage(matched) }),
        },
      ];
    }
    return [
      {
        label: strings.files.unstage,
        onClick: () => unstage([look.path]),
      },
    ];
  }
  return [];
}

export interface FilesMenuPart {
  readonly whole: string;
  readonly file: boolean;
}

export function openFilesRowMenu(
  look: FileRowLook | undefined,
  at: { readonly x: number; readonly y: number },
  context: FilesMenuContext,
  part?: FilesMenuPart,
): boolean {
  if (look === undefined) {
    return false;
  }
  if (look.kind === 'header') {
    if (context.hash !== workingTreeHash) {
      return false;
    }
    context.showMenu({
      x: at.x,
      y: at.y,
      items: headerItems(look, context),
    });
    return true;
  }
  if (
    look.kind === 'file' &&
    context.hash === workingTreeHash &&
    context.selectedPaths !== undefined &&
    context.selectedPaths.length >= 2 &&
    look.area === context.selectedArea &&
    context.selectedPaths.includes(look.path)
  ) {
    const selected = context.selectedPaths;
    if (look.area === 'unstaged') {
      const discardable = discardFilesCounts(context.files, selected);
      context.showMenu({
        x: at.x,
        y: at.y,
        items: [
          {
            label: strings.files.stageFiles(selected.length),
            onClick: () => context.stage(selected),
          },
          { separator: true },
          {
            label:
              discardable.paths.length === 1
                ? strings.files.discard
                : strings.files.discardFiles(
                    discardable.paths.length > 0
                      ? discardable.paths.length
                      : selected.length,
                  ),
            disabled: discardable.paths.length === 0,
            onClick: () =>
              context.askDiscard({ kind: 'files', ...discardable }),
          },
        ],
      });
      return true;
    }
    if (look.area === 'staged') {
      context.showMenu({
        x: at.x,
        y: at.y,
        items: [
          {
            label: strings.files.unstageFiles(selected.length),
            onClick: () => context.unstage(selected),
          },
        ],
      });
      return true;
    }
  }
  const fullPath =
    context.root === undefined ? look.path : wholePath(context.root, look.path);
  const actions = rowActions(look, context);
  const targetPath =
    actions.length === 0 && part !== undefined ? part.whole : fullPath;
  const targetIsFile =
    actions.length === 0 && part !== undefined
      ? part.file
      : look.kind === 'file';
  context.openPathMenu(
    {
      path: targetPath,
      file: targetIsFile,
      at,
      ...(actions.length > 0 && {
        within: (pathItems) => [
          ...actions,
          { separator: true },
          { label: strings.files.pathMenu, submenu: pathItems },
        ],
      }),
    },
    look.area,
  );
  return true;
}
