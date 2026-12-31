import type { PatternSearch } from '../../../lib/main/patternSearch';
import type { ReadPatch } from './patchBudget';
import type { Refs } from './refReads';
import { UntrackedPatches } from './workingTreePatch';
import type { RepositoryAt, Notify } from './operations';
import type { GitToWebview } from '../shared/protocol';
import type { ToWebviewOf } from '../../../shell/shared/protocol';
import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type { TabState } from './tabState';
import type { Changed } from './watch';
import type { Watcher } from './watchFolders';

export type Running =
  | 'fetching'
  | 'pulling'
  | 'pushing'
  | 'applyingSolo'
  | 'committing'
  | 'operating';

export type RunningOn =
  'pushingTag' | 'pullingBranch' | 'pushingBranch' | 'deletingRemote';

export interface TabWork extends TabState {
  preloading: Promise<void> | undefined;
  loadingHistory: Promise<void> | undefined;
  readingHistory: AbortController | undefined;
  refreshing: boolean;
  refreshError: Sentence | undefined;
  isRepository: boolean | undefined;
  refused: boolean;
  selection: number | undefined;
  running: Record<Running, number>;
  runningOn: Record<RunningOn, Map<string, number>>;
  filesOwed: boolean;
  diffOwed: boolean;
  loadingFiles: AbortController;
  loadingDiff: AbortController;
  loadingSelection: AbortController;
  prefetching: Prefetching | undefined;
  readonly closed: AbortController;
  untrackedPatches: UntrackedPatches;
  indexPaths: readonly string[] | undefined;
  indexScan: number;
  indexScanApplied: number;
  untrackedPaths: readonly string[] | undefined;
  untrackedScan: number;
  untrackedScanApplied: number;
}

interface Prefetching {
  readonly hash: string;
  readonly controller: AbortController;
}

export interface ReadRefs extends Refs {
  readonly read: number;
}

export type GitPost = GitToWebview | ToWebviewOf<'notice'>;

export interface Session {
  readonly page: Page;
  readonly post: (message: GitPost) => void;
  readonly disposed: boolean;
  watcher: Watcher | undefined;
  watching: AbortController | undefined;
}

export type Fetched =
  | { readonly failed: false; readonly changed: boolean }
  | { readonly failed: true; readonly error: unknown };

export type FolderPurpose = 'init' | 'clone' | 'worktree';

export interface GitHost {
  readonly viewedFiles: string;
  chooseFolders(): Promise<readonly string[]>;
  chooseFolder(
    purpose: FolderPurpose,
    from?: string,
  ): Promise<string | undefined>;
  clipboardText(): Promise<string>;
  trashItem(file: string): Promise<void>;
  readonly patterns?: PatternSearch;
}

export interface Fetching {
  readonly fetched: Promise<Fetched>;
  readonly interactive: boolean;
}

export interface EarlyPatch {
  readonly patch: Promise<ReadPatch | undefined>;
  readonly loading: AbortController;
  readonly ignoreWhitespace: boolean;
}

export interface Fetchable extends RepositoryAt {
  readonly repository: string;
}

export interface Context extends Fetchable {
  readonly tab: TabWork;
  readonly session: Session | undefined;
  readonly post: (message: GitPost) => void;
}

type IndexState = Pick<
  TabWork,
  'indexPaths' | 'indexScan' | 'indexScanApplied'
>;

export function clearIndexPaths(tab: IndexState): void {
  tab.indexScan += 1;
  tab.indexScanApplied = tab.indexScan;
  tab.indexPaths = undefined;
}

export function noteIndexPaths(
  tab: IndexState,
  scan: number,
  paths: readonly string[],
): void {
  if (scan >= tab.indexScanApplied) {
    tab.indexScanApplied = scan;
    tab.indexPaths = paths;
  }
}

type UntrackedState = Pick<
  TabWork,
  'untrackedPaths' | 'untrackedScan' | 'untrackedScanApplied'
>;

export function clearUntrackedPaths(tab: UntrackedState): void {
  tab.untrackedScan += 1;
  tab.untrackedScanApplied = tab.untrackedScan;
  tab.untrackedPaths = undefined;
}

export function noteUntrackedPaths(
  tab: UntrackedState,
  scan: number,
  paths: readonly string[],
): void {
  if (scan >= tab.untrackedScanApplied) {
    tab.untrackedScanApplied = scan;
    tab.untrackedPaths = paths;
  }
}

export function abortLoading(tab: TabWork): void {
  tab.loadingFiles.abort();
  tab.loadingDiff.abort();
  tab.loadingSelection.abort();
  tab.loadingSelection = new AbortController();
  tab.filesOwed = false;
  tab.diffOwed = false;
}

export async function whileRunning<T>(
  context: Context,
  type: Running,
  work: () => Promise<T>,
): Promise<T> {
  const count = context.tab.running[type];
  context.tab.running[type] = count + 1;
  if (count === 0) {
    context.post({ type, running: true });
  }
  try {
    return await work();
  } finally {
    const left = context.tab.running[type] - 1;
    context.tab.running[type] = left;
    if (left === 0) {
      context.post({ type, running: false });
    }
  }
}

export function notInHistory(context: Context, hash: string): void {
  context.post({
    type: 'error',
    message: strings.commits.notInHistory(hash),
  });
}

export const nothing: Changed = { refs: false, workingTree: false };

export const refsAlone: Changed = { refs: true, workingTree: false };

export interface GitCore {
  readonly context: (
    session: Session,
    root?: string,
    live?: boolean,
  ) => Promise<Context | undefined>;
  readonly run: (
    failed: string,
    session: Session,
    action: () => Promise<void>,
    root?: string,
  ) => Promise<void>;
  readonly live: (session: Session) => Session | undefined;
  readonly page: () => Session | undefined;
  readonly sessionShowing: (root: string) => Session | undefined;
  readonly sessionShowingRepository: (
    repository: string,
  ) => Session | undefined;
  readonly isActiveIn: (session: Session, root: string) => boolean;
  readonly hasRepository: (root: string) => boolean;
  readonly notify: (context: Context) => Notify;
  readonly noticesOf: (session: Session, repository: string) => Notify;
  readonly refsOf: (context: Context) => Promise<ReadRefs>;
  readonly sendRepository: (
    context: Context,
    refs: Promise<ReadRefs>,
  ) => Promise<void>;
  readonly rememberSelection: (context: Context) => void;
  readonly save: (saving: Promise<void>) => void;
}

export class OpeningFailed {
  constructor(
    readonly root: string,
    readonly error: unknown,
  ) {}
}
