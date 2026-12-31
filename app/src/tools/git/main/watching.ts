import type { Log } from '../../../lib/main/log';
import { sameRoot } from '../../../lib/main/paths';
import type { ShellAccess } from '../../../shell/main/toolContract';
import { strings } from '../../../lib/shared/strings';
import type { TabWork, Session, Context, GitCore } from './tabContext';
import type { Refreshes } from './refreshes';
import { isWatchFailure, watchRepository, type Changed } from './watch';
import type { Watcher } from './watchFolders';

const workingTreeOnly: Changed = { refs: false, workingTree: true };

export interface WatchingHost {
  readonly loadWorktrees: (
    session: Session,
    repository: string,
  ) => Promise<void>;
}

export class Watching {
  private readonly sessions = new Set<Session>();
  private readonly roots = new WeakMap<Session, string>();
  private readonly starting = new WeakMap<Session, Promise<void>>();
  private readonly stopping = new Map<Promise<void>, string>();

  constructor(
    private readonly log: Log,
    private readonly delays: {
      delay: number;
      maxDelay: number;
      gitDirDelay?: number;
    },
    private readonly shell: () => ShellAccess,
    private readonly refreshes: Refreshes,
    private readonly core: GitCore,
    private readonly tabStates: ReadonlyMap<string, TabWork>,
    private readonly host: WatchingHost,
    private readonly quitting: AbortSignal,
  ) {}

  async watch(context: Context, session: Session): Promise<void> {
    this.stopWatching(session);
    if (this.quitting.aborted) {
      return;
    }
    const watching = new AbortController();
    const startDone = Promise.withResolvers<void>();
    session.watching = watching;
    this.sessions.add(session);
    this.roots.set(session, context.root);
    this.starting.set(session, startDone.promise);
    const signal = AbortSignal.any([watching.signal, this.quitting]);
    const started = performance.now();
    let watcher: Watcher;
    try {
      watcher = await this.startWatching(context, session, signal);
    } catch (error) {
      if (session.watching === watching) {
        session.watching = undefined;
        this.sessions.delete(session);
        this.roots.delete(session);
      }
      if (this.starting.get(session) === startDone.promise) {
        this.starting.delete(session);
      }
      startDone.resolve();
      if (!isWatchFailure(error)) {
        if (
          signal.aborted &&
          (error === signal.reason ||
            (error instanceof Error && error.name === 'AbortError'))
        ) {
          return;
        }
        throw error;
      }
      if (!this.quitting.aborted) {
        this.couldNotWatch(context, error);
      }
      return;
    }
    if (session.watching === watching) {
      session.watching = undefined;
    }
    if (
      signal.aborted ||
      session.disposed ||
      session.watcher !== undefined ||
      !this.core.isActiveIn(session, context.root) ||
      this.tabStates.get(context.root) !== context.tab
    ) {
      if (session.watching === undefined && session.watcher === undefined) {
        this.sessions.delete(session);
        this.roots.delete(session);
      }
      const disposing = watcher.dispose();
      void this.shell().track(disposing);
      const settled = disposing.catch(() => undefined);
      this.trackStopping(settled, context.root);
      if (this.starting.get(session) === startDone.promise) {
        this.starting.delete(session);
      }
      startDone.resolve(settled);
      return;
    }
    session.watcher = watcher;
    if (this.starting.get(session) === startDone.promise) {
      this.starting.delete(session);
    }
    startDone.resolve();
    const slow = performance.now() - started > this.delays.delay;
    if (slow) {
      void this.shell().track(
        this.host.loadWorktrees(session, context.repository),
      );
    }
    void this.core.run(
      strings.log.refreshingFailed,
      session,
      () =>
        this.refreshes.refresh(
          context,
          undefined,
          slow ? undefined : workingTreeOnly,
        ),
      context.root,
    );
  }

  private couldNotWatch(context: Context, error: unknown): void {
    this.log.error(strings.log.watchingFailed(context.root));
    this.log.error(error);
    context.post({
      type: 'notice',
      level: 'error',
      message: strings.messages.couldNotWatch(context.root),
    });
  }

  private startWatching(
    context: Context,
    session: Session,
    signal: AbortSignal,
  ): Promise<Watcher> {
    return watchRepository(context.gitPath, context.root, {
      ...this.delays,
      signal,
      onChange: (change) =>
        void this.core.run(
          strings.log.refreshingFailed,
          session,
          () => this.refreshes.refresh(context, undefined, change),
          context.root,
        ),
      onWorktreesChange: () =>
        void this.shell().track(
          this.host.loadWorktrees(session, context.repository),
        ),
      onError: (error) => {
        this.log.error(strings.log.watchingFailed(context.root));
        this.log.error(error);
      },
      onStopped: (error) => this.couldNotWatch(context, error),
    });
  }

  private trackStopping(work: Promise<void>, root: string): void {
    this.stopping.set(work, root);
    const done = () => {
      this.stopping.delete(work);
    };
    void work.then(done, done);
  }

  stopWatching(session: Session): void {
    void this.disposeWatching(session);
  }

  private disposeWatching(session: Session): Promise<void> {
    const watched = this.roots.get(session);
    this.sessions.delete(session);
    this.roots.delete(session);
    const pendingStart = this.starting.get(session);
    session.watching?.abort();
    session.watching = undefined;
    const { watcher } = session;
    session.watcher = undefined;
    const work = (async () => {
      if (watcher) {
        const disposing = watcher.dispose();
        void this.shell().track(disposing);
        await disposing.catch(() => undefined);
      }
      if (pendingStart !== undefined) {
        await pendingStart;
      }
    })();
    if (watched !== undefined) {
      this.trackStopping(work, watched);
    }
    return work;
  }

  async stopWatchingRoot(root: string): Promise<void> {
    const stopping: Promise<void>[] = [];
    for (const session of this.sessions) {
      const watched = this.roots.get(session);
      if (watched !== undefined && sameRoot(watched, root)) {
        stopping.push(this.disposeWatching(session));
      }
    }
    for (const [pending, watched] of this.stopping) {
      if (sameRoot(watched, root)) {
        stopping.push(pending);
      }
    }
    await Promise.allSettled(stopping);
  }

  stopAll(): void {
    for (const session of this.sessions) {
      this.stopWatching(session);
    }
  }
}
