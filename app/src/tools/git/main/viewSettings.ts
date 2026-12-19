import { sameJson } from '../../../lib/shared/objects';
import {
  postTool,
  type Page,
  type ShellAccess,
} from '../../../shell/main/toolContract';
import type { DiffLayout, GitToHost } from '../shared/protocol';
import type { AutoFetch } from './autoFetch';
import type { Contexts } from './contexts';
import type { Diffs } from './diffs';
import type { HistoryPages } from './historyPages';
import type { GitSessions } from './sessions';
import type { GitStorage } from './storage';
import type { Context, Session, TabWork } from './tabContext';
import { type TabState } from './tabState';
import { forgetHistory } from './tabHistory';

export type ViewSetting = Extract<
  GitToHost,
  {
    readonly type:
      | 'setColumnWidths'
      | 'setShowAllFiles'
      | 'setCollapseMerges'
      | 'setShowEntireFile'
      | 'setAutoFetch'
      | 'setDiffLayout'
      | 'setIgnoreWhitespace';
  }
>;

interface LastSettings {
  readonly collapseMerges: boolean;
  readonly soloDefault: boolean;
  readonly showEntireFile: boolean;
  readonly ignoreWhitespace: boolean;
  readonly diffLayout: DiffLayout;
  readonly showAllFiles: boolean;
  readonly autoFetch: boolean;
  readonly columnWidths: readonly number[];
}

export class ViewSettings {
  private last: LastSettings;

  constructor(
    private readonly storage: GitStorage,
    private readonly tabStates: ReadonlyMap<string, TabWork>,
    private readonly autoFetch: () => AutoFetch,
    private readonly diffs: Diffs,
    private readonly historyPages: HistoryPages,
    private readonly contexts: Contexts,
    private readonly sessions: GitSessions,
    private readonly shell: () => ShellAccess,
    private readonly save: (saving: Promise<void>) => void,
  ) {
    this.last = this.snapshot();
  }

  reloaded(): void {
    this.sync(true, true);
  }

  syncFromSettings(): void {
    this.sync(false, false);
  }

  async receive(session: Session, message: ViewSetting): Promise<void> {
    const { storage } = this;
    switch (message.type) {
      case 'setColumnWidths':
        this.last = { ...this.last, columnWidths: message.widths };
        this.save(storage.preferences.setColumnWidths(message.widths));
        this.postLayout(session.page);
        return;
      case 'setShowAllFiles':
        this.last = { ...this.last, showAllFiles: message.show };
        this.save(storage.preferences.setShowAllFiles(message.show));
        this.postLayout(session.page);
        return;
      case 'setCollapseMerges': {
        this.last = { ...this.last, collapseMerges: message.collapse };
        this.save(storage.preferences.setCollapseMerges(message.collapse));
        this.postLayout(session.page);
        for (const tab of this.tabStates.values()) {
          tab.toggledMerges.clear();
          tab.shownStale = true;
          tab.generation++;
        }
        await this.refreshShownHistory(session);
        return;
      }
      case 'setShowEntireFile': {
        this.last = { ...this.last, showEntireFile: message.show };
        this.save(storage.preferences.setShowEntireFile(message.show));
        this.postLayout(session.page);
        await this.refreshShownDiffs((tab) => tab.path !== undefined, session);
        return;
      }
      case 'setAutoFetch':
        this.last = { ...this.last, autoFetch: message.on };
        this.save(storage.preferences.setAutoFetch(message.on));
        this.postLayout(session.page);
        this.autoFetch().update(message.on);
        return;
      case 'setDiffLayout':
        this.last = { ...this.last, diffLayout: message.layout };
        this.save(storage.preferences.setDiffLayout(message.layout));
        this.postLayout(session.page);
        return;
      case 'setIgnoreWhitespace': {
        this.last = { ...this.last, ignoreWhitespace: message.ignore };
        this.save(storage.preferences.setIgnoreWhitespace(message.ignore));
        this.postLayout(session.page);
        await this.refreshShownDiffs(() => true, session);
        return;
      }
      default:
        return message satisfies never;
    }
  }

  private snapshot(): LastSettings {
    const { layout } = this.storage.preferences;
    return {
      collapseMerges: layout.collapseMerges,
      soloDefault: this.storage.soloDefault,
      showEntireFile: layout.showEntireFile,
      ignoreWhitespace: layout.ignoreWhitespace,
      diffLayout: layout.diffLayout,
      showAllFiles: layout.showAllFiles,
      autoFetch: layout.autoFetch,
      columnWidths: layout.columnWidths,
    };
  }

  private sync(forceLayout: boolean, markReloaded: boolean): void {
    const prev = this.last;
    const next = this.snapshot();
    const collapseChanged = next.collapseMerges !== prev.collapseMerges;
    const soloChanged = next.soloDefault !== prev.soloDefault;
    const showEntireChanged = next.showEntireFile !== prev.showEntireFile;
    const whitespaceChanged = next.ignoreWhitespace !== prev.ignoreWhitespace;
    const layoutChanged =
      collapseChanged ||
      showEntireChanged ||
      whitespaceChanged ||
      next.diffLayout !== prev.diffLayout ||
      next.showAllFiles !== prev.showAllFiles ||
      next.autoFetch !== prev.autoFetch ||
      !sameJson(next.columnWidths, prev.columnWidths);
    this.last = next;
    if (markReloaded) {
      for (const tab of this.tabStates.values()) {
        if (soloChanged) {
          forgetHistory(tab);
        } else {
          tab.shownStale = true;
        }
        tab.opened = false;
        if (collapseChanged) {
          tab.toggledMerges.clear();
          tab.generation++;
        }
      }
    } else if (soloChanged || collapseChanged) {
      for (const tab of this.tabStates.values()) {
        if (soloChanged) {
          forgetHistory(tab);
        }
        if (collapseChanged) {
          tab.toggledMerges.clear();
          tab.shownStale = true;
          tab.generation++;
        }
      }
    }
    if (forceLayout || layoutChanged) {
      this.postLayout();
    }
    if (collapseChanged) {
      void this.shell().track(
        this.refreshShownHistory().catch(() => undefined),
      );
    }
    if (showEntireChanged || whitespaceChanged) {
      void this.shell().track(
        this.refreshShownDiffs(
          showEntireChanged && !whitespaceChanged
            ? (tab) => tab.path !== undefined
            : () => true,
        ).catch(() => undefined),
      );
    }
  }

  private postLayout(skip?: Page): void {
    const { layout } = this.storage.preferences;
    for (const page of this.shell().pages()) {
      if (page !== skip) {
        postTool.git(page, layout);
      }
    }
  }

  private async shownContexts(primary?: Session): Promise<Context[]> {
    const seen = new Set<Page>();
    const sessions: Session[] = [];
    if (primary !== undefined) {
      seen.add(primary.page);
      sessions.push(primary);
    }
    for (const { page, tab } of this.shell().shown()) {
      if (tab.tool === 'git' && page !== undefined && !seen.has(page)) {
        seen.add(page);
        sessions.push(this.sessions.of(page));
      }
    }
    const resolved = await Promise.all(
      sessions.map((each) => this.contexts.context(each)),
    );
    return resolved.filter((each): each is Context => each !== undefined);
  }

  private async refreshShownHistory(primary?: Session): Promise<void> {
    const active = await this.shownContexts(primary);
    await Promise.all(
      active.map((context) => this.historyPages.sendShownHistory(context)),
    );
  }

  private async refreshShownDiffs(
    affected: (tab: TabState) => boolean,
    primary?: Session,
  ): Promise<void> {
    const active = await this.shownContexts(primary);
    const activeTabs = new Set(active.map((context) => context.tab));
    for (const tab of this.tabStates.values()) {
      if (!activeTabs.has(tab) && tab.hash !== undefined && affected(tab)) {
        tab.diffStale = true;
      }
    }
    await Promise.all(
      active.flatMap((context) => {
        const { hash } = context.tab;
        return hash !== undefined && affected(context.tab)
          ? [this.diffs.sendDiff(context, hash)]
          : [];
      }),
    );
  }
}
