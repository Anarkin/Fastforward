import { logCommits } from './commitLog';
import { listHistory, listRecentHistory, recentTips } from './history';
import type { Commits } from './commits';
import type { Refs } from './refReads';
import type { Log } from '../../../lib/main/log';
import { commitPageSize, type GitToWebviewOf } from '../shared/protocol';
import type { ShellAccess } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { GitStorage } from './storage';
import { stillThere, unselect } from './tabState';
import {
  forgetHistory,
  historyLoaded,
  loadHistory,
  tipsInGitOrder,
} from './tabHistory';
import { commitsMessage, firstPage, layOutHistory } from './tabLayout';
import { keepSubjects } from './tabSteps';
import { abortLoading, type TabWork, type Context } from './tabContext';

export interface HistoryPagesHost {
  readonly rememberSelection: (context: Context) => void;
  readonly bookmarkedOf: (repository: string) => Set<string>;
  readonly sendNavigation: (
    context: Context,
    current?: string,
  ) => Promise<void>;
}

export class HistoryPages {
  private readonly inFlight = new WeakMap<TabWork, Promise<void>>();

  constructor(
    private readonly log: Log,
    private readonly storage: GitStorage,
    private readonly shell: () => ShellAccess,
    private readonly host: HistoryPagesHost,
  ) {}

  async sendCommits(
    context: Context,
    refs: Promise<Refs>,
    keepPlace = false,
  ): Promise<void> {
    const { tab } = context;
    const early = tab.shown.commits === undefined;
    const needsFull = !historyLoaded(tab);
    const loading = new AbortController();
    const reading = new AbortController();
    tab.readingHistory = reading;
    const loaded = Promise.withResolvers<void>();
    if (needsFull) {
      tab.loadingHistory = loaded.promise;
    }
    try {
      const read = await refs;
      if (tab.closed.signal.aborted || reading.signal.aborted) {
        return;
      }
      const { head, refs: listed, stashes } = read;
      if (early && read.commitGraph) {
        void this.shell().track(
          this.sendRecentHistory(
            context,
            read,
            AbortSignal.any([
              tab.closed.signal,
              reading.signal,
              loading.signal,
            ]),
          ),
        );
      }
      const solo = this.storage.soloOf(context.root);
      const fullHistory = await this.listFullHistory(
        context,
        solo,
        stashes.map((stash) => stash.commit),
        tipsInGitOrder(head, listed, solo, stashes),
        AbortSignal.any([tab.closed.signal, reading.signal]),
      ).catch((error: unknown) => {
        if (tab.closed.signal.aborted || reading.signal.aborted) {
          return undefined;
        }
        throw error;
      });
      if (fullHistory === undefined) {
        return;
      }
      loading.abort();
      loadHistory(tab, fullHistory, head, listed, stashes, read.dates, false, {
        remotes: read.remotes,
        inProgress: read.inProgress,
      });
      tab.shallow = read.shallow;
      if (this.storage.soloOf(context.root) !== solo) {
        forgetHistory(tab);
      }
      if (tab.hash !== undefined && !stillThere(tab)(tab.hash)) {
        abortLoading(tab);
        unselect(tab);
        this.host.rememberSelection(context);
        context.post({
          type: 'unselect',
          ...(tab.selection !== undefined && { selection: tab.selection }),
        });
      }
      await this.sendShownHistory(context, { keepPlace: keepPlace || early });
    } finally {
      if (tab.readingHistory === reading) {
        tab.readingHistory = undefined;
      }
      loading.abort();
      loaded.resolve();
      if (tab.loadingHistory === loaded.promise) {
        tab.loadingHistory = undefined;
      }
    }
    const { back, forward } = tab.navigation;
    if (back.length + forward.length > 0) {
      await this.host.sendNavigation(context);
    }
  }

  private listFullHistory(
    context: Context,
    solo: boolean,
    stashes: readonly string[],
    tips: Iterable<string>,
    signal: AbortSignal,
  ): Promise<Commits> {
    return listHistory(
      context.gitPath,
      context.root,
      solo,
      stashes,
      signal,
      tips,
    );
  }

  private async listRecentHistory(
    context: Context,
    tips: readonly string[],
    stashes: readonly string[],
    signal: AbortSignal,
    count?: number,
  ): Promise<Commits | undefined> {
    const { history, whole } = await listRecentHistory(
      context.gitPath,
      context.root,
      tips,
      stashes,
      count,
      signal,
    );
    return whole ? undefined : history;
  }

  private async sendRecentHistory(
    context: Context,
    { head, refs, stashes, dates }: Refs,
    signal: AbortSignal,
  ): Promise<void> {
    const solo = this.storage.soloOf(context.root);
    try {
      const recent = await this.listRecentHistory(
        context,
        solo ? [] : recentTips(dates),
        solo ? [] : stashes.map((stash) => stash.commit),
        signal,
      );
      if (recent === undefined || signal.aborted) {
        return;
      }
      loadHistory(context.tab, recent, head, refs, stashes, dates, true);
      await this.sendShownHistory(context, { signal });
    } catch (error) {
      if (!signal.aborted) {
        this.log.error(strings.log.recentHistoryFailed);
        this.log.error(error);
      }
    }
  }

  async finishShownHistory(context: Context): Promise<void> {
    const { tab } = context;
    for (;;) {
      const pending = this.inFlight.get(tab);
      if (pending === undefined || tab.shownStale) {
        break;
      }
      await pending;
    }
    if (tab.shownStale) {
      await this.sendShownHistory(context, { keepPlace: true });
    }
  }

  async sendShownHistory(
    context: Context,
    {
      scrollTo,
      keepPlace = false,
      layOut = true,
      signal,
    }: {
      scrollTo?: string;
      keepPlace?: boolean;
      layOut?: boolean;
      signal?: AbortSignal;
    } = {},
  ): Promise<void> {
    const { tab } = context;
    const generation =
      layOut || tab.shownStale ? this.layOut(tab) : ++tab.generation;
    const pending =
      signal === undefined ? Promise.withResolvers<void>() : undefined;
    if (pending !== undefined) {
      this.inFlight.set(tab, pending.promise);
    }
    try {
      const page = firstPage(tab, keepPlace, scrollTo);
      const { graph } = tab;
      const [commits] = await Promise.all([
        logCommits(
          context.gitPath,
          context.root,
          tab.history.hashes(page.start, page.start + 2 * commitPageSize),
        ),
        graph.walkTo(page.start, () => tab.graph === graph),
      ]);
      keepSubjects(tab, commits);
      if (tab.generation !== generation || signal?.aborted === true) {
        return;
      }
      const message = commitsMessage(
        tab,
        page,
        commits,
        this.host.bookmarkedOf(context.repository),
      );
      context.post(message);
      void this.shell().track(this.sendCrowdedLanes(context, message));
    } catch (error) {
      if (tab.generation === generation && signal?.aborted !== true) {
        tab.shownStale = true;
      }
      throw error;
    } finally {
      if (pending !== undefined) {
        if (this.inFlight.get(tab) === pending.promise) {
          this.inFlight.delete(tab);
        }
        pending.resolve();
      }
    }
  }

  private async sendCrowdedLanes(
    context: Context,
    { generation, crowded }: GitToWebviewOf<'commits'>,
  ): Promise<void> {
    const deepest = crowded.reduce(
      (deep, commit) =>
        commit.lanes === 0 ? Math.max(deep, commit.position) : deep,
      -1,
    );
    if (deepest === -1) {
      return;
    }
    const { tab } = context;
    const { graph } = tab;
    const current = () => tab.graph === graph && tab.generation === generation;
    await graph.walkTo(deepest, current);
    if (current()) {
      context.post({
        type: 'crowdedLanes',
        generation,
        crowded: crowded.map((commit) =>
          commit.lanes === 0
            ? { ...commit, lanes: graph.lanesAt(commit.position) ?? 0 }
            : commit,
        ),
      });
    }
  }

  private layOut(tab: TabWork): number {
    const started = performance.now();
    const generation = layOutHistory(
      tab,
      this.storage.preferences.collapseMerges,
      tab.headCommit,
    );
    this.log.info(
      strings.log.laidOut(
        tab.history.length,
        tab.fullHistory.length,
        Math.round(performance.now() - started),
      ),
    );
    const { graph } = tab;
    void this.shell().track(
      graph.walkAhead(() => tab.graph === graph && !tab.closed.signal.aborted),
    );
    return generation;
  }

  async sendCommitPage(
    context: Context,
    generation: number,
    start: number,
    count: number,
  ): Promise<void> {
    const { tab } = context;
    const replaced = () => tab.generation !== generation;
    if (replaced()) {
      if (tab.shownStale) {
        await this.sendShownHistory(context, { keepPlace: true });
      }
      return;
    }
    const { history, graph } = tab;
    if (start >= history.length) {
      return;
    }
    const walked = graph.walkTo(start, () => tab.graph === graph);
    const commits = await logCommits(
      context.gitPath,
      context.root,
      history.hashes(start, start + count),
    ).catch((error: unknown) => {
      if (!replaced()) {
        context.post({
          type: 'commitPage',
          generation,
          start,
          count,
          commits: [],
          graph: [],
        });
      }
      throw error;
    });
    keepSubjects(tab, commits);
    await walked;
    if (replaced()) {
      return;
    }
    context.post({
      type: 'commitPage',
      generation,
      start,
      count,
      commits,
      graph: graph.rows(start, commits.length),
    });
  }
}
