import { gitErrorText } from '../../../lib/main/errorText';
import { hasDotGit } from './gitDir';
import { extendedHistory } from './history';
import type { Commits } from './commits';
import type { Refs } from './refReads';
import type { Changed } from './watch';
import {
  uncommittedCount,
  workingTreeFiles,
  type WorkingTree,
} from './workingTree';
import type { Log } from '../../../lib/main/log';
import { fingerprint } from './refs';
import { shownCommit, workingTreeSide } from '../../../lib/shared/comparisons';
import { workingTreeHash } from '../shared/protocol';
import { plainOf } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import type { GitStorage } from './storage';
import {
  forgetHistory,
  historyLoaded,
  loadHistory,
  refsKeepHistory,
  stashesKeepHistory,
  takeRefs,
  tipsInGitOrder,
} from './tabHistory';
import {
  type TabWork,
  type ReadRefs,
  type Session,
  type Context,
  noteUntrackedPaths,
  nothing,
} from './tabContext';
import { allSettled } from './allSettled';
import type { Diffs } from './diffs';
import type { TreePaths } from './treePaths';
import type { HistoryPages } from './historyPages';

export interface RefreshesHost {
  readonly live: (session: Session) => Session | undefined;
  readonly refsOf: (context: Context) => Promise<ReadRefs>;
  readonly sendRepository: (
    context: Context,
    refs: Promise<ReadRefs>,
  ) => Promise<void>;
}

const everything: Changed = { refs: true, workingTree: true };

function toAll(contexts: readonly Context[]): Context | undefined {
  const [first] = contexts;
  if (!first || contexts.length === 1) {
    return first;
  }
  return {
    ...first,
    post: (message) => {
      for (const context of contexts) {
        context.post(message);
      }
    },
  };
}

interface Refresh {
  readonly run: () => Promise<void>;
  readonly done: PromiseWithResolvers<void>;
}

interface RefreshQueue {
  readonly refreshAgain: Map<Session | undefined, Context>;
  changedAgain: Changed;
  refreshedAgain: PromiseWithResolvers<void> | undefined;
  readonly loadsAgain: Refresh[];
}

export class Refreshes {
  private readonly queues = new WeakMap<TabWork, RefreshQueue>();

  constructor(
    private readonly log: Log,
    private readonly storage: GitStorage,
    private readonly diffs: Diffs,
    private readonly treePaths: TreePaths,
    private readonly historyPages: HistoryPages,
    private readonly host: RefreshesHost,
  ) {}

  private queueOf(tab: TabWork): RefreshQueue {
    let queue = this.queues.get(tab);
    if (queue === undefined) {
      queue = {
        refreshAgain: new Map(),
        changedAgain: nothing,
        refreshedAgain: undefined,
        loadsAgain: [],
      };
      this.queues.set(tab, queue);
    }
    return queue;
  }

  async refresh(
    context: Context,
    load?: () => Promise<void>,
    change: Changed = everything,
  ): Promise<void> {
    const { tab } = context;
    try {
      await this.queueRefresh(context, load, change);
    } catch (error) {
      tab.refreshError = gitErrorText(error);
      throw error;
    }
    if (tab.refreshError !== undefined) {
      context.post({ type: 'clearError', message: tab.refreshError });
      tab.refreshError = undefined;
    }
  }

  private async requireDotGit(root: string): Promise<void> {
    if (!(await hasDotGit(root))) {
      throw new Error(plainOf(strings.messages.notRepository(root)));
    }
  }

  private queueRefresh(
    context: Context,
    load: (() => Promise<void>) | undefined,
    change: Changed,
  ): Promise<void> {
    const { tab } = context;
    const run = load
      ? async () => {
          await this.requireDotGit(context.root);
          await load();
        }
      : () => this.refreshOnce(context, change);
    if (!tab.refreshing) {
      const done = Promise.withResolvers<void>();
      tab.refreshing = true;
      void this.runRefreshes(tab, { run, done });
      return done.promise;
    }
    const queue = this.queueOf(tab);
    if (load) {
      const done = Promise.withResolvers<void>();
      queue.loadsAgain.push({ run, done });
      return done.promise;
    }
    queue.refreshAgain.set(context.session, context);
    queue.changedAgain = {
      refs: queue.changedAgain.refs || change.refs,
      workingTree: queue.changedAgain.workingTree || change.workingTree,
    };
    queue.refreshedAgain ??= Promise.withResolvers();
    return queue.refreshedAgain.promise;
  }

  private async runRefreshes(tab: TabWork, first: Refresh): Promise<void> {
    let next: Refresh | undefined = first;
    while (next) {
      try {
        await next.run();
        next.done.resolve();
      } catch (error) {
        next.done.reject(error);
      }
      next =
        this.queues.get(tab)?.loadsAgain.shift() ?? this.queuedRefresh(tab);
    }
    tab.refreshing = false;
  }

  private queuedRefresh(tab: TabWork): Refresh | undefined {
    const queue = this.queues.get(tab);
    if (queue === undefined) {
      return undefined;
    }
    const pages = new Map<Session | undefined, Context>();
    for (const [session, context] of queue.refreshAgain) {
      const page =
        session === undefined
          ? undefined
          : (this.host.live(session) ?? session);
      pages.set(page, pages.get(page) ?? context);
    }
    const again = toAll([...pages.values()]);
    const done = queue.refreshedAgain;
    if (!again || !done) {
      return undefined;
    }
    const change = queue.changedAgain;
    queue.refreshAgain.clear();
    queue.changedAgain = nothing;
    queue.refreshedAgain = undefined;
    return { run: () => this.refreshOnce(again, change), done };
  }

  private async refreshOnce(
    context: Context,
    { refs, workingTree }: Changed,
  ): Promise<void> {
    await this.requireDotGit(context.root);
    if (refs) {
      context.tab.indexPaths = undefined;
    }
    await allSettled([
      workingTree ? this.refreshWorkingTree(context) : Promise.resolve(),
      refs || context.tab.shownStale
        ? this.refreshHistory(context)
        : Promise.resolve(),
    ]);
  }

  refreshWorkingTreeWith(
    context: Context,
    beforeDiff?: (workingTree: WorkingTree) => void,
  ): Promise<void> {
    return this.refresh(context, () => {
      context.tab.indexPaths = undefined;
      return this.refreshWorkingTree(context, beforeDiff);
    });
  }

  private async refreshWorkingTree(
    context: Context,
    beforeDiff?: (workingTree: WorkingTree) => void,
  ): Promise<void> {
    const measured = context.tab.hash === workingTreeHash;
    const workingTree = await this.sendWorkingTree(context, measured);
    beforeDiff?.(workingTree);
    const { hash } = context.tab;
    const unmeasured = hash === workingTreeHash && !measured;
    if (hash !== undefined && workingTreeSide(hash) && !unmeasured) {
      await this.diffs.sendCommit(context, workingTree);
      if (
        context.tab.shown.tree?.hash === hash &&
        shownCommit(hash) === undefined
      ) {
        await this.treePaths.sendTree(context, hash, workingTree);
      }
    }
  }

  private async refreshHistory(context: Context): Promise<void> {
    await this.reconcileHistory(context, await this.host.refsOf(context), true);
  }

  async reconcileHistory(
    context: Context,
    refs: ReadRefs,
    sendRepository = false,
  ): Promise<void> {
    const { tab } = context;
    const {
      head,
      refs: listed,
      remotes,
      inProgress,
      stashes,
      dates,
      shallow,
    } = refs;
    if (shallow !== tab.shallow) {
      forgetHistory(tab);
    }
    if (
      fingerprint(head, listed, stashes, remotes, inProgress) ===
      tab.fingerprint
    ) {
      if (tab.shownStale) {
        await this.historyPages.sendShownHistory(context, { keepPlace: true });
      }
      return;
    }
    const known = Promise.resolve(refs);
    const meta = { remotes, inProgress };
    const solo = this.storage.soloOf(context.root);
    const postRepository = () =>
      sendRepository ? this.host.sendRepository(context, known) : undefined;
    if (refsKeepHistory(tab, head, listed, solo, stashes, dates)) {
      this.log.info(strings.log.refsKept);
      const layOut = tab.shownStale || tab.headCommit !== head?.commit;
      takeRefs(tab, head, listed, stashes, dates, meta);
      await Promise.all([
        postRepository(),
        this.historyPages.sendShownHistory(context, {
          keepPlace: true,
          layOut,
        }),
      ]);
      return;
    }
    const extended = historyLoaded(tab)
      ? await this.extendedHistory(context, refs, solo)
      : undefined;
    if (extended && this.storage.soloOf(context.root) === solo) {
      this.log.info(
        strings.log.refsExtended(extended.length - tab.fullHistory.length),
      );
      loadHistory(tab, extended, head, listed, stashes, dates, false, meta);
      await Promise.all([
        postRepository(),
        this.historyPages.sendShownHistory(context, { keepPlace: true }),
      ]);
      return;
    }
    this.log.info(strings.log.refsReloaded);
    await Promise.all([
      postRepository(),
      this.historyPages.sendCommits(context, known, true),
    ]);
  }

  private async extendedHistory(
    context: Context,
    { head, refs, stashes, dates }: Refs,
    solo: boolean,
  ): Promise<Commits | undefined> {
    const { tab, gitPath, root } = context;
    if (!stashesKeepHistory(tab, stashes, solo)) {
      return undefined;
    }
    const older = tab.fullHistory;
    const extended = await extendedHistory(
      gitPath,
      root,
      older,
      tab.heads,
      tipsInGitOrder(head, refs, solo, stashes, dates),
      solo ? [] : stashes.map((stash) => stash.commit),
      dates,
      { signal: tab.closed.signal },
    ).catch((error: unknown) => {
      if (tab.closed.signal.aborted) {
        return undefined;
      }
      throw error;
    });
    return tab.fullHistory === older ? extended : undefined;
  }

  async sendWorkingTree(
    context: Context,
    measured = false,
  ): Promise<WorkingTree> {
    const scan = ++context.tab.untrackedScan;
    const workingTree = await workingTreeFiles(
      context.gitPath,
      context.root,
      undefined,
      undefined,
      undefined,
      measured,
    );
    context.tab.scanned = workingTree;
    noteUntrackedPaths(context.tab, scan, workingTree.listedUntracked);
    context.post({ type: 'workingTree', files: uncommittedCount(workingTree) });
    return workingTree;
  }
}
