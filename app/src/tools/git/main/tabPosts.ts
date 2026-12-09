import type { ShellAccess } from '../../../shell/main/toolContract';
import type { WorktreeInfo } from '../shared/protocol';
import { remoteDefaultBranches } from './branches';
import type { Contexts } from './contexts';
import { defaultBookmarks } from './bookmarks';
import type { Fetches } from './fetches';
import { tagRemoteOf } from './push';
import type { Refs } from './refReads';
import type { GitSessions } from './sessions';
import type { GitStorage } from './storage';
import type { Context, ReadRefs, Session, TabWork } from './tabContext';
import { tabInfos } from './tabNames';

export class TabPosts {
  private readonly shownReads = new WeakMap<TabWork, number>();

  constructor(
    private readonly storage: GitStorage,
    private readonly shell: () => ShellAccess,
    private readonly sessions: GitSessions,
    private readonly contexts: Contexts,
    private readonly fetches: () => Fetches,
    private readonly worktreeLists: ReadonlyMap<
      string,
      readonly WorktreeInfo[]
    >,
    private readonly save: (saving: Promise<void>) => void,
  ) {}

  async sendRepository(
    context: Context,
    refs: Promise<ReadRefs>,
  ): Promise<void> {
    const {
      head,
      refs: listed,
      remotes,
      inProgress,
      stashes,
      read,
    } = await refs;
    const tagRemote = await tagRemoteOf(
      context.gitPath,
      context.root,
      remotes,
    ).catch(() => undefined);
    const { tab } = context;
    if (read < (this.shownReads.get(tab) ?? 0)) {
      return;
    }
    this.shownReads.set(tab, read);
    context.post({
      type: 'repository',
      head: head?.name,
      headCommit: head?.commit,
      refs: listed,
      remotes,
      ...(inProgress !== undefined && { inProgress }),
      ...(tagRemote !== undefined &&
        this.storage.remoteTags
          .remoteTagsOf(context.repository)
          .has(tagRemote) && {
          tagRemote,
        }),
      stashes: stashes.map(({ name, commit, message }) => ({
        name,
        commit,
        message,
      })),
    });
  }

  postTabs(session: Session): void {
    const { storage } = this;
    const active = this.sessions.activeRepositoryIn(session);
    const worktree = this.sessions.activeWorktreeIn(session);
    this.sendTabs(session);
    session.post({
      type: 'bookmarks',
      bookmarks: active ? (storage.bookmarksOf(active) ?? []) : [],
    });
    session.post({
      type: 'solo',
      solo: worktree !== undefined && storage.soloOf(worktree),
    });
    this.fetches().postLastFetch(session, active);
  }

  sendTabs(session: Session): void {
    const active = this.sessions.activeRepositoryIn(session);
    const worktree = this.sessions.activeWorktreeIn(session);
    const tab = this.shell().active(session.page);
    session.post({
      type: 'worktrees',
      ...(worktree !== undefined && tab !== undefined && { tab: tab.id }),
      worktree,
      worktrees: active === undefined ? [] : this.worktreeLists.get(active),
    });
    this.sendRecent(session);
  }

  sendRecent(session: Session): void {
    session.post({
      type: 'recent',
      recent: tabInfos(
        this.storage.recent
          .filter(
            (root) =>
              !this.sessions.hasRepository(root) &&
              !this.sessions.hasRepository(this.sessions.repositoryOf(root)),
          )
          .slice(0, this.shell().recentFolders()),
      ),
    });
  }

  sendRecentEverywhere(): void {
    for (const page of this.shell().pages()) {
      this.sendRecent(this.sessions.of(page));
    }
  }

  async addDefaultBookmarks(
    context: Context,
    refs?: Promise<Refs>,
  ): Promise<void> {
    const saved = this.storage.bookmarksOf(context.repository);
    if (saved !== undefined) {
      context.post({ type: 'bookmarks', bookmarks: saved });
      return;
    }
    const [{ head, refs: listed }, defaults] = await Promise.all([
      refs ?? this.contexts.refsOf(context),
      remoteDefaultBranches(context.gitPath, context.root),
    ]);
    const latest = this.storage.bookmarksOf(context.repository);
    if (latest !== undefined) {
      context.post({ type: 'bookmarks', bookmarks: latest });
      return;
    }
    const bookmarks = defaultBookmarks(listed, defaults);
    if (head?.commit !== undefined) {
      this.save(this.storage.setBookmarks(context.repository, bookmarks));
    }
    context.post({ type: 'bookmarks', bookmarks });
  }
}
