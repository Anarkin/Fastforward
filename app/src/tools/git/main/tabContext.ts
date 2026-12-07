import type { ReadPatch } from './patchBudget';
import type { Refs } from './refReads';
import { UntrackedPatches } from './workingTreePatch';
import type { Fetched } from './fetches';
import type { RepositoryAt, Notify } from './operations';
import type { GitToWebview } from '../shared/protocol';
import type { ToWebviewOf } from '../../../shell/shared/protocol';
import type { Page } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type { TabState } from './tabState';
import type { Changed } from './watch';
import type { Watcher } from './watchFolders';

export type Running = 'fetching' | 'pulling' | 'pushing' | 'applyingSolo';

export type RunningOn = 'pushingTag' | 'pullingBranch' | 'pushingBranch';

export interface TabWork extends TabState {
  preloading: Promise<void> | undefined;
  loadingHistory: Promise<void> | undefined;
  readingHistory: AbortController | undefined;
  refreshing: boolean;
  refreshAgain: Map<Session | undefined, Context>;
  changedAgain: Changed;
  refreshedAgain: PromiseWithResolvers<void> | undefined;
  loadsAgain: Refresh[];
  refreshError: Sentence | undefined;
  isRepository: boolean | undefined;
  refused: boolean;
  selection: number | undefined;
  navigating: Promise<void>;
  movingHead: Promise<void>;
  running: Record<Running, number>;
  runningOn: Record<RunningOn, Map<string, number>>;
  diffRequest: number;
  filesOwed: boolean;
  diffOwed: boolean;
  loadingFiles: AbortController;
  loadingDiff: AbortController;
  loadingSelection: AbortController;
  prefetching: Prefetching | undefined;
  readonly closed: AbortController;
  untrackedPatches: UntrackedPatches;
  indexPaths: readonly string[] | undefined;
  refsRead: number;
  repositoryShown: number;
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

export interface Fetching {
  readonly fetched: Promise<Fetched>;
  readonly interactive: boolean;
}

export interface Refresh {
  readonly run: () => Promise<void>;
  readonly done: PromiseWithResolvers<void>;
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
