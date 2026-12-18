import {
  namedFile,
  namedFolder,
  type Line,
} from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { DiscardScope, FileChange, TabMessage } from '../shared/protocol';

export type DiscardAsk =
  | {
      readonly kind: 'file';
      readonly path: string;
      readonly untracked: boolean;
    }
  | {
      readonly kind: 'folder';
      readonly path: string;
      readonly trackedCount: number;
      readonly untrackedCount: number;
    }
  | {
      readonly kind: 'files';
      readonly paths: readonly string[];
      readonly trackedCount: number;
      readonly untrackedCount: number;
    }
  | {
      readonly kind: 'all';
      readonly scope: DiscardScope;
      readonly trackedCount: number;
      readonly untrackedCount: number;
    }
  | {
      readonly kind: 'lines';
      readonly label: 'line' | 'selection' | 'hunk';
      readonly path: string;
      readonly removed: readonly number[];
      readonly added: readonly number[];
      readonly oldBlob?: string | undefined;
      readonly newBlob?: string | undefined;
    };

export interface DiscardCounts {
  readonly trackedCount: number;
  readonly untrackedCount: number;
}

function canDiscardChange(file: FileChange): boolean {
  return (
    file.conflict !== true &&
    file.submodule !== true &&
    !file.path.endsWith('/')
  );
}

export function discardFolderCounts(
  files: readonly FileChange[],
  folder: string,
): DiscardCounts {
  const trimmed = folder.replace(/\/+$/, '');
  const prefix = `${trimmed}/`;
  let trackedCount = 0;
  let untrackedCount = 0;
  for (const file of files) {
    if (
      !canDiscardChange(file) ||
      (file.path !== trimmed && !file.path.startsWith(prefix))
    ) {
      continue;
    }
    if (file.status === 'U') {
      untrackedCount++;
    } else {
      trackedCount++;
    }
  }
  return { trackedCount, untrackedCount };
}

export function discardFilesCounts(
  files: readonly FileChange[],
  paths: readonly string[],
): DiscardCounts & { readonly paths: readonly string[] } {
  const wanted = new Set(paths);
  const discardable: string[] = [];
  let trackedCount = 0;
  let untrackedCount = 0;
  for (const file of files) {
    if (!wanted.has(file.path) || !canDiscardChange(file)) {
      continue;
    }
    discardable.push(file.path);
    if (file.status === 'U') {
      untrackedCount++;
    } else {
      trackedCount++;
    }
  }
  return { paths: discardable, trackedCount, untrackedCount };
}

export function discardAllCounts(
  files: readonly FileChange[],
  staged: readonly FileChange[] | undefined,
  scope: DiscardScope,
): DiscardCounts {
  if (scope === 'unstaged') {
    let trackedCount = 0;
    let untrackedCount = 0;
    for (const file of files) {
      if (!canDiscardChange(file)) {
        continue;
      }
      if (file.status === 'U') {
        untrackedCount++;
      } else {
        trackedCount++;
      }
    }
    return { trackedCount, untrackedCount };
  }
  const tracked = new Set<string>();
  const untracked = new Set<string>();
  for (const file of staged ?? []) {
    if (canDiscardChange(file)) {
      tracked.add(file.path);
    }
  }
  for (const file of files) {
    if (!canDiscardChange(file)) {
      continue;
    }
    if (file.status === 'U' && !tracked.has(file.path)) {
      untracked.add(file.path);
    } else {
      tracked.add(file.path);
    }
  }
  return { trackedCount: tracked.size, untrackedCount: untracked.size };
}

export interface DiscardConfirm {
  readonly title: string;
  readonly message: string;
  readonly lines: readonly Line[];
  readonly confirm: string;
}

function unstagedCountMessage(
  trackedCount: number,
  untrackedCount: number,
  bin: string,
): string {
  if (trackedCount > 0 && untrackedCount > 0) {
    return strings.discard.mixedCount(trackedCount, untrackedCount, bin);
  }
  if (untrackedCount > 0) {
    return strings.discard.untrackedCount(untrackedCount, bin);
  }
  return strings.discard.trackedCount(trackedCount);
}

export function discardConfirmContent(
  ask: DiscardAsk,
  platform: string | undefined,
): DiscardConfirm {
  const bin = strings.commander.bin(platform);
  switch (ask.kind) {
    case 'file':
      return {
        title: ask.untracked
          ? strings.discard.titleUntracked
          : strings.discard.title,
        message: ask.untracked
          ? strings.discard.untrackedFile(bin)
          : strings.discard.file,
        lines: [namedFile(ask.path)],
        confirm: strings.discard.confirm,
      };
    case 'folder':
      return {
        title: strings.discard.title,
        message: unstagedCountMessage(
          ask.trackedCount,
          ask.untrackedCount,
          bin,
        ),
        lines: [namedFolder(ask.path)],
        confirm: strings.discard.confirm,
      };
    case 'files':
      return {
        title: strings.discard.title,
        message: unstagedCountMessage(
          ask.trackedCount,
          ask.untrackedCount,
          bin,
        ),
        lines:
          ask.paths.length <= 5 ? ask.paths.map((path) => namedFile(path)) : [],
        confirm: strings.discard.confirm,
      };
    case 'all':
      return {
        title:
          ask.scope === 'all'
            ? strings.discard.titleAll
            : strings.discard.titleAllUnstaged,
        message:
          ask.scope === 'all'
            ? strings.discard.allChanges(
                ask.trackedCount,
                ask.untrackedCount,
                bin,
              )
            : unstagedCountMessage(ask.trackedCount, ask.untrackedCount, bin),
        lines: [],
        confirm: strings.discard.confirmAll,
      };
    case 'lines':
      return {
        title:
          ask.label === 'line'
            ? strings.discard.titleLine
            : ask.label === 'selection'
              ? strings.discard.titleSelection
              : strings.discard.titleHunk,
        message:
          ask.label === 'line'
            ? strings.discard.line
            : ask.label === 'selection'
              ? strings.discard.selection
              : strings.discard.hunk,
        lines: [namedFile(ask.path)],
        confirm: strings.discard.confirm,
      };
    default:
      return ask satisfies never;
  }
}

export function discardAskMessage(ask: DiscardAsk): TabMessage {
  switch (ask.kind) {
    case 'file':
      return { type: 'discard', paths: [ask.path] };
    case 'folder':
      return { type: 'discard', paths: [ask.path], folder: true };
    case 'files':
      return { type: 'discard', paths: ask.paths };
    case 'all':
      return { type: 'discard', scope: ask.scope };
    case 'lines':
      return {
        type: 'discardLines',
        path: ask.path,
        removed: ask.removed,
        added: ask.added,
        ...(ask.oldBlob === undefined ? {} : { oldBlob: ask.oldBlob }),
        ...(ask.newBlob === undefined ? {} : { newBlob: ask.newBlob }),
      };
    default:
      return ask satisfies never;
  }
}
