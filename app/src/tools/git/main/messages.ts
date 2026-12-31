import type { TabMessage, GitToHost } from '../shared/protocol';
import { sameRoot } from '../../../lib/main/paths';
import type { GitStorage } from './storage';
import { toggleMerges } from './tabLayout';
import type { GitHost, TabWork, Session } from './tabContext';
import { needsNoWholeHistory } from './historyWait';
import type { GitSessions } from './sessions';
import type { Contexts } from './contexts';
import type { TabPosts } from './tabPosts';
import type { RepositoryOpening } from './repositoryOpening';
import type { Inits } from './inits';
import type { Clones } from './clones';
import type { TabLoads } from './tabLoads';
import type { ViewSettings } from './viewSettings';
import type { RepositoryChoices } from './repositoryChoices';
import type { CommitSearch } from './commitSearch';
import type { HistoryPages } from './historyPages';
import type { Remotes } from './remotes';
import type { CommitNavigation } from './commitNavigation';
import type { Selections } from './selections';
import type { FileViews } from './fileViews';
import type { Refreshes } from './refreshes';
import type { Staging } from './staging';
import type { Committing } from './committing';
import type { RefManagement } from './refManagement';
import type { StashManagement } from './stashManagement';
import type { HistoryManagement } from './historyManagement';
import type { Worktrees } from './worktrees';
import type { WorktreeManagement } from './worktreeManagement';

export interface GitMessageDeps {
  readonly storage: GitStorage;
  readonly host: GitHost;
  readonly tabStates: ReadonlyMap<string, TabWork>;
  readonly sessions: GitSessions;
  readonly contexts: Contexts;
  readonly posts: TabPosts;
  readonly repositoryOpening: RepositoryOpening;
  readonly inits: Inits;
  readonly clones: Clones;
  readonly tabLoads: TabLoads;
  readonly viewSettings: ViewSettings;
  readonly choices: RepositoryChoices;
  readonly commitSearch: CommitSearch;
  readonly historyPages: HistoryPages;
  readonly remotes: Remotes;
  readonly commitNavigation: CommitNavigation;
  readonly selections: Selections;
  readonly fileViews: FileViews;
  readonly refreshes: Refreshes;
  readonly staging: Staging;
  readonly committing: Committing;
  readonly refManagement: RefManagement;
  readonly stashManagement: StashManagement;
  readonly historyManagement: HistoryManagement;
  readonly worktrees: Worktrees;
  readonly worktreeManagement: WorktreeManagement;
  readonly save: (saving: Promise<void>) => void;
}

export class GitMessages {
  private readonly selectTokens = new Map<string, number>();

  constructor(private readonly deps: GitMessageDeps) {}

  forget(root: string): void {
    this.selectTokens.delete(root);
  }

  worktreeAsked(message: GitToHost): string | undefined {
    switch (message.type) {
      case 'openRepository':
        return this.deps.storage.worktreeOf(message.root);
      default:
        return 'root' in message ? message.root : undefined;
    }
  }

  async handle(message: GitToHost, session: Session): Promise<void> {
    const {
      storage,
      host,
      tabStates,
      sessions,
      posts,
      repositoryOpening,
      inits,
      clones,
      tabLoads,
      viewSettings,
      choices,
      commitSearch,
      save,
    } = this.deps;
    switch (message.type) {
      case 'selectWorktree': {
        const repository = sessions.activeRepositoryIn(session);
        const root = sessions.knownRoot(message.root);
        if (
          repository === undefined ||
          !sameRoot(sessions.repositoryOf(root), repository) ||
          (sessions.isActiveIn(session, root) &&
            sessions.showsActiveTab(session))
        ) {
          return;
        }
        save(storage.setWorktree(repository, root));
        await repositoryOpening.openTab(session, repository);
        return;
      }
      case 'openRepository': {
        const recent = storage.recent.find((root) =>
          sameRoot(root, message.root),
        );
        if (recent !== undefined) {
          await repositoryOpening.openRepositories(session, [recent], true);
        }
        return;
      }
      case 'browseRepositories':
        await repositoryOpening.openRepositories(
          session,
          await host.chooseFolders(),
        );
        return;
      case 'initRepository': {
        const folder = await host.chooseFolder('init');
        if (folder !== undefined) {
          await inits.initIn(session, folder);
        }
        return;
      }
      case 'initInside':
        await inits.initInside(session, message.folder);
        return;
      case 'openClone':
      case 'closeClone':
      case 'chooseCloneFolder':
      case 'checkCloneTarget':
      case 'clone':
      case 'stopClone':
        sessions.cloningIn = session;
        await clones.receive(message);
        return;
      case 'forgetRecent': {
        const recent = storage.recent.find((root) =>
          sameRoot(root, message.root),
        );
        if (recent !== undefined) {
          await storage.removeRecent(recent);
          await repositoryOpening.forgetUnused([recent]);
          posts.sendRecentEverywhere();
        }
        return;
      }
      case 'preloadWorktree': {
        const repository = sessions.activeRepositoryIn(session);
        const root = sessions.knownRoot(message.root);
        if (
          repository !== undefined &&
          sameRoot(sessions.repositoryOf(root), repository) &&
          !sessions.isActiveIn(session, root)
        ) {
          await tabLoads.preloadRoot(session, root, repository);
        }
        return;
      }
      case 'setColumnWidths':
      case 'setShowAllFiles':
      case 'setCollapseMerges':
      case 'setShowEntireFile':
      case 'setAutoFetch':
      case 'setDiffLayout':
      case 'setIgnoreWhitespace':
        await viewSettings.receive(session, message);
        return;
      case 'setSolo':
      case 'setBookmarks':
        await choices.receive(session, message);
        return;
      case 'scrolled': {
        const root = sessions.knownRoot(message.root);
        if (!sessions.hasRepositoryIn(session, sessions.repositoryOf(root))) {
          return;
        }
        const tab = tabStates.get(root);
        if (tab) {
          tab.anchor = {
            hash: message.hash,
            offset: message.offset,
            report: message.report,
          };
        }
        return;
      }
      case 'searchCommits': {
        const root = sessions.knownRoot(message.root);
        if (!sessions.isActiveIn(session, root)) {
          return;
        }
        await commitSearch.searchCommits(
          session,
          root,
          message.query,
          message.options,
          message.limit,
        );
        return;
      }
      case 'stopCommitSearch': {
        const root = sessions.knownRoot(message.root);
        if (sessions.hasRepositoryIn(session, sessions.repositoryOf(root))) {
          commitSearch.commitSearches.get(root)?.abort();
        }
        return;
      }
      case 'removeWorktree': {
        const repository = sessions.activeRepositoryIn(session);
        if (
          repository !== undefined &&
          sessions.isActiveIn(session, message.root)
        ) {
          await this.deps.worktreeManagement.removeFromSession(
            session,
            repository,
            message,
          );
        }
        return;
      }
      default:
        if (sessions.isActiveIn(session, message.root)) {
          await this.handleTab(message, session);
        }
    }
  }

  private async handleTab(
    message: Exclude<
      TabMessage,
      {
        type:
          | 'setBookmarks'
          | 'setSolo'
          | 'scrolled'
          | 'searchCommits'
          | 'stopCommitSearch'
          | 'removeWorktree';
      }
    >,
    session: Session,
  ): Promise<void> {
    const {
      contexts,
      sessions,
      historyPages,
      refreshes,
      remotes,
      commitNavigation,
      commitSearch,
      selections,
      fileViews,
      staging,
      committing,
      refManagement,
      stashManagement,
      historyManagement,
      worktrees,
      worktreeManagement,
    } = this.deps;
    const activeRoot = sessions.activeWorktreeIn(session);
    if (activeRoot === undefined) {
      return;
    }
    const tokenKey = sessions.knownRoot(activeRoot);
    let selectToken: number | undefined;
    if (message.type === 'selectCommit') {
      selectToken = (this.selectTokens.get(tokenKey) ?? 0) + 1;
      this.selectTokens.set(tokenKey, selectToken);
    }
    const context = await contexts.context(session, activeRoot);
    const liveContext = () =>
      context !== undefined &&
      !session.disposed &&
      !context.tab.closed.signal.aborted &&
      this.deps.tabStates.get(activeRoot) === context.tab;
    if (!context || !liveContext()) {
      return;
    }
    const picked = context.tab.selection;
    while (
      context.tab.loadingHistory !== undefined &&
      !needsNoWholeHistory(context.tab, message)
    ) {
      await context.tab.loadingHistory;
      if (!liveContext()) {
        return;
      }
    }
    switch (message.type) {
      case 'loadCommits':
        await historyPages.sendCommitPage(
          context,
          message.generation,
          message.start,
          message.count,
        );
        break;
      case 'toggleMerge':
        if (context.tab.fullHistory.isMerge(message.hash)) {
          toggleMerges(context.tab, [message.hash]);
          await historyPages.sendShownHistory(context, {
            scrollTo: message.hash,
          });
        }
        break;
      case 'refresh':
        await Promise.all([
          refreshes.refresh(context),
          worktrees.loadWorktrees(session, context.repository),
        ]);
        break;
      case 'checkout':
      case 'fetch':
      case 'pull':
      case 'push':
      case 'pushTag':
      case 'pullBranch':
      case 'pushBranch':
      case 'finishOperation':
        await remotes.receive(context, message, picked);
        break;
      case 'jump':
      case 'showUpstream':
      case 'showParent':
      case 'navigate':
      case 'revealSelection':
        await commitNavigation.receive(context, message, picked);
        break;
      case 'lookupHash':
        await commitSearch.lookupHash(context, message.query);
        break;
      case 'selectCommit':
      case 'selectFile':
      case 'loadTree':
      case 'loadTexts':
      case 'prefetchDiff':
      case 'prefetchTexts':
      case 'loadFileDiff':
        await selections.receive(
          context,
          message,
          picked,
          selectToken === undefined
            ? undefined
            : () => this.selectTokens.get(tokenKey) === selectToken,
        );
        break;
      case 'stage':
      case 'unstage':
      case 'stageLines':
      case 'discard':
      case 'discardLines':
      case 'resolveConflict':
        await staging.receive(context, message);
        break;
      case 'loadCommitInfo':
      case 'commit':
        await committing.receive(context, message, picked);
        break;
      case 'createBranch':
      case 'renameBranch':
      case 'deleteBranch':
      case 'deleteRemoteBranch':
      case 'createTag':
      case 'deleteTag':
      case 'deleteRemoteTag':
        await refManagement.receive(context, message, picked);
        break;
      case 'createStash':
      case 'applyStash':
      case 'popStash':
      case 'dropStash':
      case 'stashBranch':
      case 'carryCheckout':
        await stashManagement.receive(context, message, picked);
        break;
      case 'merge':
      case 'rebase':
      case 'cherryPick':
      case 'revert':
      case 'reset':
        await historyManagement.receive(context, message, picked);
        break;
      case 'chooseWorktreeFolder':
      case 'checkWorktreeTarget':
      case 'addWorktree':
        await worktreeManagement.receive(context, message);
        break;
      case 'viewFile':
        await fileViews.viewFile(
          context,
          message.path,
          message.blob,
          message.rev,
        );
        break;
    }
  }
}
