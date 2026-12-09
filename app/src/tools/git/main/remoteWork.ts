import type { Log } from '../../../lib/main/log';
import type { ShellAccess } from '../../../shell/main/toolContract';
import type { CommitNavigation } from './commitNavigation';
import type { Refreshes } from './refreshes';
import type { GitStorage } from './storage';
import type { Context, Fetching, GitCore, RunningOn } from './tabContext';
import type { WorktreeQueue } from './worktreeQueue';

export interface RemoteAccess {
  readonly log: Log;
  readonly gitPath: () => string;
  readonly storage: GitStorage;
  readonly shell: () => ShellAccess;
  readonly refreshes: Refreshes;
  readonly commitNavigation: CommitNavigation;
  readonly core: GitCore;
  readonly quitting: AbortController;
  readonly repositories: Map<string, string>;
  readonly remoteWork: RemoteWork;
  readonly worktreeQueue: WorktreeQueue;
}

export class RemoteWork {
  readonly fetches = new Map<string, Fetching>();
  private readonly pushes = new Map<string, Promise<unknown>>();

  async runningOn<T>(
    context: Context,
    type: RunningOn,
    name: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const names = context.tab.runningOn[type];
    const count = names.get(name) ?? 0;
    names.set(name, count + 1);
    if (count === 0) {
      context.post({ type, names: [...names.keys()] });
    }
    try {
      return await work();
    } finally {
      const left = (names.get(name) ?? 1) - 1;
      if (left <= 0) {
        names.delete(name);
        context.post({ type, names: [...names.keys()] });
      } else {
        names.set(name, left);
      }
    }
  }

  async afterRemoteWork<T>(
    repository: string,
    work: () => Promise<T>,
  ): Promise<T> {
    const { pushes } = this;
    const pushing = (this.remoteWork(repository) ?? Promise.resolve()).then(
      work,
    );
    pushes.set(repository, pushing);
    try {
      return await pushing;
    } finally {
      if (pushes.get(repository) === pushing) {
        pushes.delete(repository);
      }
    }
  }

  remoteWork(repository: string): Promise<unknown> | undefined {
    const running = [
      this.fetches.get(repository)?.fetched,
      this.pushes.get(repository),
    ].filter((work) => work !== undefined);
    return running.length === 0 ? undefined : Promise.allSettled(running);
  }
}
