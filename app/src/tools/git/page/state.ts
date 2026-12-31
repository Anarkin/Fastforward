import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import type { Search, SearchOptions } from '../../../lib/shared/searchOptions';
import type { CloneAsk, CloneView } from '../shared/clone';
import type {
  Bookmark,
  ChangeArea,
  CheckoutTarget,
  ConflictSide,
  Direction,
  GitToWebview,
  GitToWebviewOf,
  InProgressKind,
  LastFetch,
  OperationStep,
  PullMode,
  RefInfo,
  RepositoryInfo,
  TextRequest,
  WorktreeInfo,
} from '../shared/protocol';
import type { ColumnName } from './activeColumn';
import type { ChosenFolder, CloneTarget } from './cloneForm';
import type { ViewedSource } from '../../../components/diff/page/viewedSource';
import type { RefGroup } from './refIndex';
import type { FilterFolds, Folders, ViewFolders } from './viewFolders';
import type { MovedCursor } from './filesCursor';
import type { CommitDraft } from './commitDraft';
import type { DiscardAsk } from './discardAsk';
import type { PushAsk, RemoteAsk } from './remoteAsk';
import { refDefaults, type RefActions, type RefSource } from './refSlice';
import { emptyTabView, type TabAction, type TabView } from './shownTab';
import {
  diffDefaults,
  type DiffActions,
  type DiffSource,
} from '../../../components/diff/page/slice';
import type { KeptFocus } from '../../../lib/page/viewFocus';

export type MenuTarget =
  Bookmark | { readonly kind: 'stash'; readonly commit: string };

type FoundCommits = Pick<
  TabView,
  'commitSearch' | 'hashLookup' | 'searchGeneration' | 'searchSolo'
>;

export interface KeptPin {
  readonly hash: string;
  readonly byKey: boolean;
}

export interface Cloning {
  readonly view: CloneView | undefined;
  readonly form: number;
  readonly folder: ChosenFolder | undefined;
  readonly target: CloneTarget | undefined;
}

export interface WorktreeState {
  readonly commitsHidden?: true;
  readonly activeColumn?: ColumnName;
  readonly fileFilter?: Search;
  readonly commitFilter?: Search;
  readonly foundCommits?: FoundCommits;
  readonly folders?: ViewFolders;
  readonly fileFolds?: FilterFolds;
  readonly fileCursor?: MovedCursor;
  readonly pinnedMessage?: KeptPin;
  readonly commitDraft?: CommitDraft;
}

export interface GitSource extends DiffSource, RefSource {
  readonly tab: TabView;
  readonly worktrees: readonly WorktreeInfo[] | undefined;
  readonly bookmarks: readonly Bookmark[];
  readonly columnWidths: readonly number[];
  readonly defaultColumnWidths: readonly number[];
  readonly collapseMerges: boolean;
  readonly showAllFiles: boolean;
  readonly autoFetch: boolean;
  readonly autoFetchMinutes: number;
  readonly solo: boolean;
  readonly recent: readonly RepositoryInfo[];
  readonly initAsked: GitToWebviewOf<'confirmInit'> | undefined;
  readonly discardAsked: DiscardAsk | undefined;
  readonly remoteAsked: RemoteAsk | undefined;
  readonly clone: Cloning;
  readonly commitOpen: boolean;
  readonly lastFetch: LastFetch;
  readonly worktreeStates: ReadonlyMap<string, WorktreeState>;
  readonly focuses: ReadonlyMap<string, KeptFocus>;
  readonly filesScrolls: ReadonlyMap<string, number>;
}

export interface GitCollections {
  readonly bookmarked: ReadonlySet<string>;
  readonly tagsOnRemote: ReadonlySet<string>;
  readonly elsewhere: ReadonlySet<string>;
  readonly refsByCommit: ReadonlyMap<string, readonly RefInfo[]>;
  readonly stashCommits: ReadonlySet<string>;
  readonly refIndex: readonly RefGroup[];
}

export interface GitActions extends DiffActions, RefActions {
  readonly receive: (message: GitToWebview) => void;
  readonly flushKept: () => void;
  readonly releaseTab: (tab: string) => string | undefined;
  readonly dispatch: (action: TabAction) => void;
  readonly changeBookmarks: (bookmarks: readonly Bookmark[]) => void;
  readonly pull: (mode?: PullMode) => void;
  readonly push: (ask?: PushAsk) => void;
  readonly pullBranch: (name: string, mode?: PullMode) => void;
  readonly pushBranch: (name: string, ask?: PushAsk) => void;
  readonly pushTag: (name: string) => void;
  readonly finishOperation: (kind: InProgressKind, step: OperationStep) => void;
  readonly changeShowAllFiles: (show: boolean) => void;
  readonly changeCollapseMerges: (collapse: boolean) => void;
  readonly changeAutoFetch: (on: boolean) => void;
  readonly changeSolo: (solo: boolean) => void;
  readonly resizeColumns: (widths: readonly number[]) => void;
  readonly resetColumn: (index: number) => void;
  readonly forgetRecent: (root: string) => void;
  readonly answerInit: (confirmed: boolean) => void;
  readonly askDiscard: (ask: DiscardAsk) => void;
  readonly answerDiscard: (confirmed: boolean) => void;
  readonly askRemote: (ask: RemoteAsk) => void;
  readonly answerRemote: (confirmed: boolean) => void;
  readonly closeClone: () => void;
  readonly selectCommit: (
    next: string | undefined,
    replace?: boolean,
    repeat?: boolean,
  ) => void;
  readonly compareCommit: (added: string) => void;
  readonly selectFile: (path: string | undefined, area?: ChangeArea) => void;
  readonly selectFiles: (paths: readonly string[], area?: ChangeArea) => void;
  readonly navigate: (direction: Direction, steps: number) => void;
  readonly jump: (hash: string | undefined) => void;
  readonly revealSelection: () => void;
  readonly showUpstream: () => void;
  readonly showParent: () => void;
  readonly lookupHash: (query: string) => () => void;
  readonly searchCommits: (
    query: string,
    options: SearchOptions,
    limit?: number,
  ) => () => void;
  readonly fetch: () => void;
  readonly refresh: () => void;
  readonly toggleMerge: (hash: string) => void;
  readonly scrolled: (
    root: string | undefined,
    hash: string,
    offset: number,
    report: number,
  ) => void;
  readonly loadCommits: (
    start: number,
    count: number,
    generation: number,
  ) => void;
  readonly loadFileDiff: (path: string) => void;
  readonly loadTexts: (requests: readonly TextRequest[]) => void;
  readonly viewFile: (source: ViewedSource) => void;
  readonly requestTree: (hash: string) => void;
  readonly openRepository: (root: string) => void;
  readonly browseRepositories: () => void;
  readonly openClone: () => void;
  readonly initRepository: () => void;
  readonly checkCloneTarget: (folder: string, name: string) => () => void;
  readonly chooseCloneFolder: (folder: string) => void;
  readonly startClone: (ask: CloneAsk) => void;
  readonly stopClone: () => void;
  readonly selectWorktree: (root: string) => void;
  readonly preloadWorktree: (root: string) => void;
  readonly activateColumn: (column: ColumnName) => void;
  readonly filterFiles: (
    filter: string | undefined,
    options?: SearchOptions,
  ) => void;
  readonly filterCommits: (
    filter: string | undefined,
    options?: SearchOptions,
  ) => void;
  readonly toggleFolder: (kind: keyof Folders, folder: string) => void;
  readonly replaceFolders: (folders: Folders) => void;
  readonly foldFilesWhileFiltering: (folds: FilterFolds) => void;
  readonly moveFilesCursor: (cursor: MovedCursor | undefined) => void;
  readonly pinMessage: (pin: KeptPin | undefined) => void;
  readonly filesScrollOf: (view: string) => number | undefined;
  readonly keepFilesScroll: (view: string, offset: number) => void;
  readonly toggleCommits: () => void;
  readonly checkout: (target: CheckoutTarget) => void;
  readonly stage: (paths?: readonly string[]) => void;
  readonly unstage: (paths?: readonly string[]) => void;
  readonly resolveConflict: (path: string, side: ConflictSide) => void;
  readonly stageLines: (ask: {
    readonly path: string;
    readonly area: ChangeArea;
    readonly removed: readonly number[];
    readonly added: readonly number[];
    readonly oldBlob?: string | undefined;
    readonly newBlob?: string | undefined;
  }) => void;
  readonly openCommit: () => void;
  readonly closeCommit: () => void;
  readonly setCommitMessage: (message: string) => void;
  readonly setCommitAmend: (amend: boolean) => void;
  readonly setCommitNoVerify: (noVerify: boolean) => void;
  readonly submitCommit: () => void;
  readonly toggleBookmark: (bookmark: Bookmark) => void;
  readonly menuItems: (target: MenuTarget) => ContextMenuItem[];
  readonly keptFocusOf: (scope: string) => KeptFocus | undefined;
  readonly keepFocus: (scope: string, focus: KeptFocus | undefined) => void;
}

export const gitDefaults: GitSource = {
  ...diffDefaults,
  ...refDefaults,
  tab: emptyTabView,
  worktrees: undefined,
  bookmarks: [],
  columnWidths: [],
  defaultColumnWidths: [],
  collapseMerges: false,
  showAllFiles: false,
  autoFetch: false,
  autoFetchMinutes: 0,
  solo: false,
  recent: [],
  initAsked: undefined,
  discardAsked: undefined,
  remoteAsked: undefined,
  clone: { view: undefined, form: 0, folder: undefined, target: undefined },
  commitOpen: false,
  lastFetch: {},
  worktreeStates: new Map(),
  focuses: new Map(),
  filesScrolls: new Map(),
};

export function updateWorktreeState(
  states: ReadonlyMap<string, WorktreeState>,
  root: string | undefined,
  update: (existing: WorktreeState) => WorktreeState,
): ReadonlyMap<string, WorktreeState> {
  if (root === undefined) {
    return states;
  }
  const existing = states.get(root) ?? {};
  const next = update(existing);
  if (next === existing) {
    return states;
  }
  const copy = new Map(states);
  if (Object.keys(next).length === 0) {
    copy.delete(root);
  } else {
    copy.set(root, next);
  }
  return copy;
}

export type GitData = GitSource & GitCollections;

export type GitState = GitData & GitActions;
