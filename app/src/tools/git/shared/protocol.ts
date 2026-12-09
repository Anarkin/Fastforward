import type { Sentence } from '../../../lib/shared/sentences';
import {
  strictSearchOptionsSchema,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';
import type { CloneView } from './clone';
import {
  changeAreas,
  linkMode,
  workingTreeHash,
  type ChangeArea,
  type FileChange,
} from '../../../lib/shared/changes';
import {
  diffSettingVariants,
  pathAskedSchema,
  textRequestsSchema,
  type DiffLayout,
  type LeftOut,
  type TextRequest,
} from '../../../components/diff/shared/protocol';
import {
  anyOf,
  count,
  decoderSchema,
  filtered,
  flag,
  kinded,
  list,
  literal,
  maybe,
  oneOf,
  optional,
  record,
  tagged,
  text,
  typed,
  type Decoded,
  type Schema,
} from '../../../lib/shared/schema';
import { isFileRev } from './fileRevs';
import { isColumnWidths } from './settings';

export const viewVersion = 1;

export {
  linkMode,
  workingTreeHash,
  type ChangeArea,
  type DiffLayout,
  type FileChange,
  type LeftOut,
  type TextRequest,
};

export const workingTreeIndex = -1;

export const maxSteps = 100;

const refKinds = ['branch', 'remote', 'tag', 'remote-tag'] as const;

export type RefKind = (typeof refKinds)[number];

export interface CommitResults {
  readonly commits: readonly CommitInfo[];
  readonly more: number;
}

export interface CommitSearch {
  readonly commits: readonly CommitInfo[];
  readonly capped: boolean;
}

export interface NavigationEntry {
  readonly hash: string;
  readonly subject: string | undefined;
}

export const commitPageSize = 100;

export const commitPagesAsked = 4;

export function pageStart(index: number): number {
  return index - (index % commitPageSize);
}

export type Tracking =
  | {
      readonly upstream: string;
      readonly ahead: number;
      readonly behind: number;
    }
  | { readonly upstream: string; readonly gone: true };

export interface RefInfo {
  readonly kind: RefKind;
  readonly name: string;
  readonly commit: string;
  readonly remote?: string;
  readonly tracking?: Tracking;
}

export interface StashInfo {
  readonly name: string;
  readonly commit: string;
  readonly message: string;
}

const checkoutTargetDecoder = tagged(
  'kind',
  kinded('branch', { name: text() }),
  kinded('remote', { name: text() }),
  kinded('tag', { name: text() }),
  kinded('commit', { hash: text() }),
);

export type CheckoutTarget = Decoded<typeof checkoutTargetDecoder>;

export interface BookmarkRef {
  readonly kind: RefKind;
  readonly name: string;
}

interface BookmarkCommit {
  readonly kind: 'commit';
  readonly name: string;
}

export type Bookmark = BookmarkRef | BookmarkCommit;

const bookmarkKinds: readonly (RefKind | 'commit')[] = [...refKinds, 'commit'];

export function isBookmark(value: unknown): value is Bookmark {
  return (
    typeof value === 'object' &&
    value !== null &&
    'kind' in value &&
    'name' in value &&
    bookmarkKinds.some((kind) => kind === value.kind) &&
    typeof value.name === 'string'
  );
}

export interface CommitInfo {
  readonly hash: string;
  readonly subject: string;
  readonly body: string;
  readonly authorName: string;
  readonly commitDate: number;
}

export const maxLanes = 12;
export const graphColors = 8;

export interface GraphLine {
  readonly from: number;
  readonly to: number;
  readonly color: number;
  readonly bottom: boolean;
  readonly dashed?: boolean;
}

export interface CrowdedCommit {
  readonly position: number;
  readonly hash: string;
  readonly lanes: number;
}

export interface GraphRow {
  readonly lane: number;
  readonly color: number;
  readonly lines: readonly GraphLine[];
  readonly merge?: 'collapsed' | 'expanded';
  readonly hidden?: number;
  readonly workingTree?: boolean;
  readonly stash?: boolean;
}

export interface RepositoryInfo {
  readonly root: string;
  readonly name: string;
  readonly folder?: string;
}

export interface WorktreeInfo {
  readonly root: string;
  readonly name: string;
  readonly folder: string;
  readonly main: boolean;
  readonly missing: boolean;
}

export interface RepositoryState {
  readonly head: string | undefined;
  readonly headCommit: string | undefined;
  readonly refs: readonly RefInfo[];
  readonly remotes?: readonly string[];
  readonly inProgress?: InProgressKind;
  readonly stashes: readonly StashInfo[];
  readonly tagRemote?: string;
}

export interface LastFetch {
  readonly succeeded?: number;
  readonly failed?: number;
}

export interface CommitDetails {
  readonly branch: string | undefined;
  readonly headCommit: string | undefined;
  readonly headMessage: string | undefined;
  readonly prefillMessage: string | undefined;
  readonly merging: boolean;
  readonly rebasing?: boolean;
  readonly stagedCount: number;
  readonly hasConflicts: boolean;
}

const directions = ['back', 'forward'] as const;

export type Direction = (typeof directions)[number];

export interface ScrollTarget {
  readonly index: number;
  readonly offset?: number;
  readonly report?: number;
}

const discardScopes = ['unstaged', 'all'] as const;

export type DiscardScope = (typeof discardScopes)[number];

const pullModes = [
  'fast-forward',
  'merge',
  'rebase',
  'rebase-autostash',
] as const;

export type PullMode = (typeof pullModes)[number];

const pushModes = ['normal', 'force-with-lease', 'force'] as const;

export type PushMode = (typeof pushModes)[number];

const inProgressKinds = ['merge', 'rebase'] as const;

export type InProgressKind = (typeof inProgressKinds)[number];

const operationSteps = ['continue', 'skip', 'abort'] as const;

export type OperationStep = (typeof operationSteps)[number];

const maxBookmarks = 1000;
const maxBookmarkName = 4096;
const mostFound = 10_000;
const maxCommitsAsked = commitPagesAsked * commitPageSize;
const maxStagedPaths = 10_000;
const maxLinePicks = 200_000;
export const maxCommitMessage = 65_536;
export const maxRefName = 512;
export const maxTagMessage = 65_536;
export const maxStashMessage = 1024;

const stashModes = ['all', 'staged'] as const;

export type StashMode = (typeof stashModes)[number];

const dirtyCheckoutActions = ['stash', 'stash-and-pop'] as const;

export type DirtyCheckoutAction = (typeof dirtyCheckoutActions)[number];

const carryCheckoutTargetDecoder = tagged(
  'kind',
  kinded('branch', { name: text({ max: maxRefName }) }),
  kinded('remote', { name: text({ max: maxRefName }) }),
  kinded('tag', { name: text({ max: maxRefName }) }),
  kinded('commit', { hash: text({ max: 64 }) }),
  kinded('newBranch', {
    name: text({ max: maxRefName }),
    commit: text({ max: 64 }),
  }),
);

export type CarryCheckoutTarget = Decoded<typeof carryCheckoutTargetDecoder>;

const bookmarkDecoder = anyOf(
  record({ kind: oneOf(refKinds), name: text({ max: maxBookmarkName }) }),
  record({ kind: literal('commit'), name: text({ max: maxBookmarkName }) }),
);

const columnWidthsSchema: Schema<readonly number[]> = {
  decode: (value) => (isColumnWidths(value) ? [...value] : undefined),
  encode: (value) => (isColumnWidths(value) ? [...value] : undefined),
};

const fileRevSchema = filtered(text(), isFileRev);

const gitWindowDecoder = tagged(
  'type',
  typed('openRepository', { root: text() }),
  typed('browseRepositories', {}),
  typed('initRepository', {}),
  typed('initInside', { folder: text() }),
  typed('openClone', {}),
  typed('closeClone', {}),
  typed('chooseCloneFolder', { folder: text() }),
  typed('checkCloneTarget', { folder: text(), name: text() }),
  typed('clone', { url: text(), folder: text(), name: text() }),
  typed('stopClone', {}),
  typed('forgetRecent', { root: text() }),
  typed('selectWorktree', { root: text() }),
  typed('preloadWorktree', { root: text() }),
  typed('setColumnWidths', { widths: columnWidthsSchema }),
  typed('setCollapseMerges', { collapse: flag() }),
  ...diffSettingVariants,
  typed('setShowAllFiles', { show: flag() }),
  typed('setAutoFetch', { on: flag() }),
);

const gitTabDecoder = tagged(
  'type',
  typed('setBookmarks', {
    root: text(),
    bookmarks: list(decoderSchema(bookmarkDecoder), {
      max: maxBookmarks,
      whole: true,
    }),
  }),
  typed('setSolo', { root: text(), solo: flag() }),
  typed('loadTree', { root: text(), hash: text() }),
  typed('showUpstream', { root: text() }),
  typed('showParent', { root: text() }),
  typed('loadFileDiff', {
    root: text(),
    hash: text(),
    path: pathAskedSchema,
    diff: count(),
  }),
  typed('loadTexts', {
    root: text(),
    hash: text(),
    diff: count(),
    texts: textRequestsSchema,
  }),
  typed('prefetchDiff', { root: text(), hash: text() }),
  typed('prefetchTexts', {
    root: text(),
    hash: text(),
    texts: textRequestsSchema,
  }),
  typed('jump', { root: text(), hash: text() }),
  typed('revealSelection', { root: text() }),
  typed('viewFile', {
    root: text(),
    path: pathAskedSchema,
    blob: optional(text()),
    rev: optional(fileRevSchema),
  }),
  typed('checkout', {
    root: text(),
    target: decoderSchema(checkoutTargetDecoder),
  }),
  typed('fetch', { root: text() }),
  typed('refresh', { root: text() }),
  typed('pull', { root: text(), mode: optional(oneOf(pullModes)) }),
  typed('push', {
    root: text(),
    mode: optional(oneOf(pushModes)),
    expectedCommit: optional(text({ max: 64 })),
    remote: optional(text({ max: 256 })),
  }),
  typed('pushTag', { root: text(), name: text() }),
  typed('pullBranch', {
    root: text(),
    name: text(),
    mode: optional(oneOf(pullModes)),
  }),
  typed('pushBranch', {
    root: text(),
    name: text(),
    mode: optional(oneOf(pushModes)),
    expectedCommit: optional(text({ max: 64 })),
    remote: optional(text({ max: 256 })),
  }),
  typed('finishOperation', {
    root: text(),
    kind: oneOf(inProgressKinds),
    step: oneOf(operationSteps),
  }),
  typed('createBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    commit: text({ max: 64 }),
    checkout: flag(),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('renameBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    to: text({ max: maxRefName }),
  }),
  typed('deleteBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    force: optional(flag()),
  }),
  typed('deleteRemoteBranch', {
    root: text(),
    remote: text({ max: maxRefName }),
    name: text({ max: maxRefName }),
  }),
  typed('createTag', {
    root: text(),
    name: text({ max: maxRefName }),
    commit: text({ max: 64 }),
    message: optional(text({ max: maxTagMessage })),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('deleteTag', {
    root: text(),
    name: text({ max: maxRefName }),
  }),
  typed('deleteRemoteTag', {
    root: text(),
    remote: text({ max: maxRefName }),
    name: text({ max: maxRefName }),
  }),
  typed('createStash', {
    root: text(),
    mode: oneOf(stashModes),
    message: optional(text({ max: maxStashMessage })),
    includeUntracked: flag(),
    keepIndex: flag(),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('applyStash', {
    root: text(),
    name: text({ max: 64 }),
    commit: text({ max: 64 }),
  }),
  typed('popStash', {
    root: text(),
    name: text({ max: 64 }),
    commit: text({ max: 64 }),
  }),
  typed('dropStash', {
    root: text(),
    name: text({ max: 64 }),
    commit: text({ max: 64 }),
  }),
  typed('stashBranch', {
    root: text(),
    name: text({ max: maxRefName }),
    stashName: text({ max: 64 }),
    stashCommit: text({ max: 64 }),
    request: optional(count({ min: 1, integer: true })),
  }),
  typed('carryCheckout', {
    root: text(),
    target: decoderSchema(carryCheckoutTargetDecoder),
    action: oneOf(dirtyCheckoutActions),
  }),
  typed('lookupHash', { root: text(), query: text() }),
  typed('searchCommits', {
    root: text(),
    query: text(),
    options: strictSearchOptionsSchema,
    limit: optional(count({ min: 1, max: mostFound, integer: true })),
  }),
  typed('stopCommitSearch', { root: text() }),
  typed('navigate', {
    root: text(),
    direction: oneOf(directions),
    steps: count({ min: 1, max: maxSteps, integer: true }),
  }),
  typed('loadCommits', {
    root: text(),
    generation: count({ integer: true }),
    start: count({ min: 0, integer: true }),
    count: count({ min: 1, max: maxCommitsAsked, integer: true }),
  }),
  typed('scrolled', {
    root: text(),
    hash: text(),
    offset: count(),
    report: count(),
  }),
  typed('toggleMerge', { root: text(), hash: text() }),
  typed('selectCommit', {
    root: text(),
    hash: maybe(text()),
    replace: optional(flag()),
    selection: optional(count()),
  }),
  typed('selectFile', {
    root: text(),
    hash: text(),
    path: maybe(pathAskedSchema),
    area: optional(oneOf(changeAreas)),
  }),
  typed('stage', {
    root: text(),
    paths: optional(
      list(pathAskedSchema, { max: maxStagedPaths, whole: true }),
    ),
  }),
  typed('unstage', {
    root: text(),
    paths: optional(
      list(pathAskedSchema, { max: maxStagedPaths, whole: true }),
    ),
  }),
  typed('stageLines', {
    root: text(),
    path: pathAskedSchema,
    area: oneOf(changeAreas),
    removed: list(count({ min: 1, integer: true }), {
      max: maxLinePicks,
      whole: true,
    }),
    added: list(count({ min: 1, integer: true }), {
      max: maxLinePicks,
      whole: true,
    }),
    oldBlob: optional(text({ max: 64 })),
    newBlob: optional(text({ max: 64 })),
  }),
  typed('discard', {
    root: text(),
    scope: optional(oneOf(discardScopes)),
    paths: optional(
      list(pathAskedSchema, { max: maxStagedPaths, whole: true }),
    ),
  }),
  typed('discardLines', {
    root: text(),
    path: pathAskedSchema,
    removed: list(count({ min: 1, integer: true }), {
      max: maxLinePicks,
      whole: true,
    }),
    added: list(count({ min: 1, integer: true }), {
      max: maxLinePicks,
      whole: true,
    }),
    oldBlob: optional(text({ max: 64 })),
    newBlob: optional(text({ max: 64 })),
  }),
  typed('loadCommitInfo', { root: text() }),
  typed('commit', {
    root: text(),
    message: text({ max: maxCommitMessage }),
    amend: flag(),
    noVerify: flag(),
  }),
);

export const gitToHostDecoder = anyOf(gitWindowDecoder, gitTabDecoder);

type WithoutRoot<T> = T extends unknown ? Omit<T, 'root'> : never;

export type TabMessage = WithoutRoot<Decoded<typeof gitTabDecoder>>;

export type GitToHost = Decoded<typeof gitToHostDecoder>;

export type GitToWebview =
  | {
      readonly type: 'layout';
      readonly columnWidths: readonly number[];
      readonly defaultColumnWidths: readonly number[];
      readonly collapseMerges: boolean;
      readonly showEntireFile: boolean;
      readonly ignoreWhitespace: boolean;
      readonly diffLayout: DiffLayout;
      readonly showAllFiles: boolean;
      readonly autoFetch: boolean;
      readonly autoFetchMinutes: number;
    }
  | { readonly type: 'bookmarks'; readonly bookmarks: readonly Bookmark[] }
  | { readonly type: 'solo'; readonly solo: boolean }
  | { readonly type: 'fetching'; readonly running: boolean }
  | { readonly type: 'pulling'; readonly running: boolean }
  | { readonly type: 'pushing'; readonly running: boolean }
  | { readonly type: 'pushingTag'; readonly names: readonly string[] }
  | { readonly type: 'pullingBranch'; readonly names: readonly string[] }
  | { readonly type: 'pushingBranch'; readonly names: readonly string[] }
  | { readonly type: 'deletingRemote'; readonly names: readonly string[] }
  | {
      readonly type: 'refResult';
      readonly root: string;
      readonly request?: number;
      readonly ok: boolean;
      readonly error?: Sentence;
    }
  | {
      readonly type: 'confirmForceDeleteBranch';
      readonly root: string;
      readonly name: string;
    }
  | {
      readonly type: 'confirmDirtyCheckout';
      readonly root: string;
      readonly target: CarryCheckoutTarget;
    }
  | ({ readonly type: 'lastFetch' } & LastFetch)
  | { readonly type: 'applyingSolo'; readonly running: boolean }
  | { readonly type: 'committing'; readonly running: boolean }
  | { readonly type: 'operating'; readonly running: boolean }
  | { readonly type: 'commitInfo'; readonly info: CommitDetails }
  | {
      readonly type: 'commitResult';
      readonly root: string;
      readonly ok: boolean;
      readonly error?: Sentence;
    }
  | {
      readonly type: 'hashLookup';
      readonly query: string;
      readonly result: CommitResults;
    }
  | {
      readonly type: 'commitSearch';
      readonly query: string;
      readonly options: SearchOptions;
      readonly limit?: number;
      readonly result: CommitSearch;
    }
  | {
      readonly type: 'navigation';
      readonly back: readonly NavigationEntry[];
      readonly forward: readonly NavigationEntry[];
    }
  | {
      readonly type: 'worktrees';
      readonly tab?: string;
      readonly worktree: string | undefined;
      readonly worktrees: readonly WorktreeInfo[] | undefined;
    }
  | { readonly type: 'recent'; readonly recent: readonly RepositoryInfo[] }
  | { readonly type: 'clone'; readonly view: CloneView | undefined }
  | { readonly type: 'cloneFolder'; readonly folder: string }
  | {
      readonly type: 'cloneTarget';
      readonly folder: string;
      readonly name: string;
      readonly problem?: Sentence;
    }
  | {
      readonly type: 'confirmInit';
      readonly folder: string;
      readonly repository: string;
    }
  | ({ readonly type: 'repository' } & RepositoryState)
  | {
      readonly type: 'commits';
      readonly generation: number;
      readonly total: number;
      readonly decorations: readonly number[];
      readonly crowded: readonly CrowdedCommit[];
      readonly start: number;
      readonly commits: readonly CommitInfo[];
      readonly graph: readonly GraphRow[];
      readonly workingTreeGraph: GraphRow;
      readonly selectedIndex: number | undefined;
      readonly keysFrom?: number;
      readonly scrollTarget: ScrollTarget | undefined;
    }
  | {
      readonly type: 'crowdedLanes';
      readonly generation: number;
      readonly crowded: readonly CrowdedCommit[];
    }
  | {
      readonly type: 'commitPage';
      readonly generation: number;
      readonly start: number;
      readonly count: number;
      readonly commits: readonly CommitInfo[];
      readonly graph: readonly GraphRow[];
    }
  | {
      readonly type: 'reveal';
      readonly hash: string;
      readonly index: number;
      readonly selection?: number;
    }
  | {
      readonly type: 'revealed';
      readonly hash: string;
      readonly index: number;
    }
  | { readonly type: 'unselect'; readonly selection?: number }
  | { readonly type: 'workingTree'; readonly files: number }
  | {
      readonly type: 'fileSelected';
      readonly hash: string;
      readonly path: string | undefined;
      readonly area?: ChangeArea;
    }
  | {
      readonly type: 'files';
      readonly hash: string;
      readonly files: readonly FileChange[];
      readonly staged?: readonly FileChange[];
      readonly all?: readonly FileChange[];
    }
  | {
      readonly type: 'diff';
      readonly hash: string;
      readonly path: string | undefined;
      readonly area?: ChangeArea;
      readonly patch: string;
      readonly leftOut?: readonly LeftOut[];
      readonly whitespaceOnly?: readonly string[];
      readonly sizes?: { readonly old: number; readonly new: number };
    }
  | {
      readonly type: 'tabSizes';
      readonly hash: string;
      readonly sizes: Readonly<Record<string, number>>;
    }
  | {
      readonly type: 'fileDiff';
      readonly hash: string;
      readonly path: string;
      readonly patch: string;
      readonly diff: number;
      readonly whitespaceOnly?: boolean;
    }
  | {
      readonly type: 'texts';
      readonly hash: string;
      readonly diff: number;
      readonly texts: readonly (TextRequest & {
        readonly text: string | undefined;
      })[];
    }
  | {
      readonly type: 'prefetchedDiff';
      readonly hash: string;
      readonly patch: string;
    }
  | {
      readonly type: 'prefetchedTexts';
      readonly hash: string;
      readonly texts: readonly (TextRequest & {
        readonly text: string | undefined;
      })[];
    }
  | {
      readonly type: 'tree';
      readonly hash: string;
      readonly paths: readonly string[];
    }
  | {
      readonly type: 'fileContent';
      readonly hash: string;
      readonly path: string;
      readonly area?: ChangeArea;
      readonly content: string;
      readonly binary: boolean;
      readonly id?: string;
      readonly link?: true;
    }
  | { readonly type: 'error'; readonly message: Sentence }
  | { readonly type: 'clearError'; readonly message: Sentence };

export type GitToWebviewOf<T extends GitToWebview['type']> = Extract<
  GitToWebview,
  { readonly type: T }
>;
