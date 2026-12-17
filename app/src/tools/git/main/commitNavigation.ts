import { readUpstream } from './branches';
import { logCommits } from './commitLog';
import { findCommit, headCommit } from './commitLookup';
import { step, visit } from './navigation';
import type { Log } from '../../../lib/main/log';
import { foundUpstream } from './operations';
import { comparedOf } from '../../../lib/shared/comparisons';
import { isFullHash } from '../../../lib/shared/hashes';
import {
  workingTreeHash,
  type Direction,
  type TabMessage,
} from '../shared/protocol';
import type { ShellAccess } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { GitStorage } from './storage';
import {
  hiddenSides,
  parentOf,
  select,
  stillThere,
  validSelection,
} from './tabState';
import { expandMerges, mergesHidingCommit } from './tabLayout';
import { keepSubjects, navigationEntry, nearestSteps } from './tabSteps';
import type { Context, GitCore, TabWork } from './tabContext';
import type { Diffs } from './diffs';
import type { HistoryPages } from './historyPages';

export type NavigationMessage = Extract<
  TabMessage,
  {
    readonly type:
      'jump' | 'showUpstream' | 'showParent' | 'navigate' | 'revealSelection';
  }
>;

export class CommitNavigation {
  private readonly navigating = new WeakMap<TabWork, Promise<void>>();

  constructor(
    private readonly log: Log,
    private readonly storage: GitStorage,
    private readonly shell: () => ShellAccess,
    private readonly diffs: Diffs,
    private readonly historyPages: HistoryPages,
    private readonly core: GitCore,
  ) {}

  async receive(
    context: Context,
    message: NavigationMessage,
    picked: number | undefined,
  ): Promise<void> {
    switch (message.type) {
      case 'jump': {
        if (isFullHash(message.hash)) {
          await this.showCommit(context, message.hash.toLowerCase(), picked);
          return;
        }
        const found = await findCommit(
          context.gitPath,
          context.root,
          message.hash,
        );
        if (found.kind === 'found') {
          await this.showCommit(context, found.hash, picked);
        } else {
          this.core.notify(context)(
            'error',
            found.kind === 'ambiguous'
              ? strings.search.commitsStartWith(found.count, message.hash)
              : strings.search.noCommitStartsWith(message.hash),
          );
        }
        return;
      }
      case 'showUpstream':
        await this.showUpstream(context, picked);
        return;
      case 'revealSelection': {
        const { hash, index } = context.tab;
        if (hash !== undefined && index !== undefined) {
          context.post({ type: 'revealed', hash, index });
        }
        return;
      }
      case 'showParent': {
        const parent = parentOf(context.tab);
        if (parent !== undefined) {
          await this.showCommit(context, parent, picked);
        }
        return;
      }
      case 'navigate':
        await this.navigate(context, message.direction, message.steps, picked);
        return;
      default:
        return message satisfies never;
    }
  }

  visit(context: Context, hash: string, replace = false): void {
    const { tab } = context;
    const next = visit(tab.navigation, tab.hash, hash, replace);
    if (next !== tab.navigation) {
      tab.navigation = next;
      void this.shell().track(
        this.sendNavigation(context, hash).catch((error: unknown) => {
          this.log.error(strings.log.navigationFailed);
          this.log.error(error);
        }),
      );
    }
  }

  async sendNavigation(
    context: Context,
    current = context.tab.hash,
  ): Promise<void> {
    const { tab } = context;
    const { navigation } = tab;
    const { back, forward } = nearestSteps(tab, current);
    const unknown = [...new Set([...back, ...forward])].filter(
      (hash) =>
        hash !== workingTreeHash &&
        !comparedOf(hash) &&
        !tab.subjects.has(hash),
    );
    if (unknown.length > 0) {
      keepSubjects(
        tab,
        await logCommits(context.gitPath, context.root, unknown),
      );
      if (tab.navigation !== navigation) {
        return;
      }
    }
    context.post({
      type: 'navigation',
      back: back.map((hash) => navigationEntry(tab, hash)),
      forward: forward.map((hash) => navigationEntry(tab, hash)),
    });
  }

  navigate(
    context: Context,
    direction: Direction,
    steps: number,
    picked: number | undefined,
  ): Promise<void> {
    const { tab } = context;
    const current = this.navigating.get(tab) ?? Promise.resolve();
    const navigating = current.then(() =>
      this.navigateNow(context, direction, steps, picked),
    );
    this.navigating.set(
      tab,
      navigating.catch(() => undefined),
    );
    return navigating;
  }

  private async navigateNow(
    context: Context,
    direction: Direction,
    steps: number,
    picked: number | undefined,
  ): Promise<void> {
    const { tab } = context;
    if (tab.selection !== picked) {
      return;
    }
    const result = step(
      tab.navigation,
      tab.hash,
      direction,
      steps,
      stillThere(tab),
    );
    if (!result) {
      return;
    }
    tab.navigation = result.navigation;
    await this.showCommit(context, result.target, picked, false);
    await this.sendNavigation(context);
  }

  async showCommit(
    context: Context,
    hash: string,
    picked: number | undefined,
    record = true,
  ): Promise<void> {
    const { tab } = context;
    if (tab.selection !== picked) {
      return;
    }
    if (!validSelection(hash)) {
      this.core.notify(context)('error', strings.commits.notInHistory(hash));
      return;
    }
    const merges = new Set(
      hiddenSides(tab, hash).flatMap((side) => mergesHidingCommit(tab, side)),
    );
    if (merges.size > 0) {
      expandMerges(tab, [...merges], this.storage.preferences.collapseMerges);
      await this.historyPages.sendShownHistory(context, { scrollTo: hash });
      if (tab.selection !== picked) {
        return;
      }
    }
    if (hiddenSides(tab, hash).length > 0) {
      this.core.notify(context)('error', strings.commits.notInHistory(hash));
      return;
    }
    if (record) {
      this.visit(context, hash);
    }
    select(tab, hash);
    this.core.rememberSelection(context);
    if (tab.index !== undefined) {
      context.post({
        type: 'reveal',
        hash,
        index: tab.index,
        ...(picked !== undefined && { selection: picked }),
      });
    }
    await this.diffs.sendCommit(context);
  }

  async showUpstream(
    context: Context,
    picked: number | undefined,
  ): Promise<void> {
    const notify = this.core.notify(context);
    const upstream = foundUpstream(
      notify,
      await readUpstream(context.gitPath, context.root),
    );
    if (!upstream) {
      return;
    }
    if (
      this.storage.soloOf(context.root) &&
      !stillThere(context.tab)(upstream.commit)
    ) {
      notify('info', strings.messages.upstreamHidden(upstream.name));
      return;
    }
    await this.showCommit(context, upstream.commit, picked);
  }

  async showHead(context: Context, picked: number | undefined): Promise<void> {
    const head = await headCommit(context.gitPath, context.root);
    if (head) {
      await this.showCommit(context, head, picked);
    }
  }
}
