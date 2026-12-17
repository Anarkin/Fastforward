import { gitErrorText } from '../../../lib/main/errorText';
import { isFolder } from './folders';
import { fetchAllRemotes, remotesNotFetched } from './transfers';
import type { Log } from '../../../lib/main/log';
import { reportFailure, type Notify, type RepositoryAt } from './operations';
import { strings } from '../../../lib/shared/strings';
import {
  type Session,
  type Fetched,
  type Fetching,
  type Fetchable,
  type Context,
  refsAlone,
  whileRunning,
} from './tabContext';
import type { RemoteAccess } from './remoteWork';
import type { RemoteTags } from './remoteTags';

const silent = () => undefined;

async function fetchAll(
  { gitPath, root }: RepositoryAt,
  interactive = true,
  stop?: AbortSignal,
): Promise<Fetched> {
  try {
    return {
      failed: false,
      changed: await fetchAllRemotes(gitPath, root, { interactive, stop }),
    };
  } catch (error) {
    return { failed: true, error };
  }
}

function reportFetched(log: Log, notify: Notify, fetched: Fetched): boolean {
  if (fetched.failed) {
    reportFailure(
      log,
      notify,
      strings.log.fetchFailed,
      strings.messages.couldNotFetch,
      fetched.error,
    );
    return false;
  }
  log.info(strings.log.fetched);
  return true;
}

export class Fetches {
  private readonly fetchFailures = new Set<string>();

  constructor(
    private readonly access: RemoteAccess,
    private readonly remoteTags: RemoteTags,
  ) {}

  async fetch(context: Context): Promise<void> {
    await this.refreshFetched(context, await this.fetchShown(context));
  }

  fetchShown(context: Context): Promise<Fetched> {
    return whileRunning(context, 'fetching', () =>
      this.fetchRemotes(
        context,
        this.access.log,
        this.access.core.notify(context),
      ),
    );
  }

  async refreshFetched(context: Context, fetched: Fetched): Promise<void> {
    if (fetched.failed || fetched.changed) {
      await this.access.refreshes.refresh(context, undefined, refsAlone);
    }
  }

  private async fetchRemotes(
    at: Fetchable,
    log: Log,
    notify: Notify,
    interactive = true,
  ): Promise<Fetched> {
    const { repository } = at;
    if (interactive) {
      this.access.core.save(this.access.storage.markFetchedByHand(repository));
    }
    const { fetches } = this.access.remoteWork;
    const running = fetches.get(repository);
    const joined =
      running !== undefined && (!interactive || running.interactive);
    const fetching = joined ? running : this.startFetch(at, interactive);
    const result = await fetching.fetched;
    if (this.access.quitting.signal.aborted) {
      return result;
    }
    const latest = fetches.get(repository);
    if (!interactive && latest?.interactive) {
      return latest.fetched;
    }
    if (joined) {
      return result;
    }
    const fetched = reportFetched(log, notify, result);
    if (fetched) {
      this.fetchFailures.delete(repository);
    } else {
      this.fetchFailures.add(repository);
    }
    this.access.core.save(
      this.access.storage.fetches.recordFetch(repository, !fetched, Date.now()),
    );
    const shownIn = this.access.core.sessionShowingRepository(repository);
    const live = shownIn && this.access.core.live(shownIn);
    if (live !== undefined) {
      this.postLastFetch(live, repository);
    }
    const notFetched = result.failed
      ? remotesNotFetched(gitErrorText(result.error))
      : [];
    if (fetched || notFetched.length > 0) {
      void this.access
        .shell()
        .track(this.remoteTags.listTagsOfRemotes(at, interactive, notFetched));
    }
    return result;
  }

  postLastFetch(session: Session, repository: string | undefined): void {
    session.post({
      type: 'lastFetch',
      ...(repository !== undefined &&
        this.access.storage.fetches.lastFetchOf(repository)),
    });
  }

  private startFetch(at: Fetchable, interactive: boolean): Fetching {
    const { repository } = at;
    const { fetches } = this.access.remoteWork;
    const prior = fetches.get(repository)?.fetched;
    const running = this.access.remoteWork.remoteWork(repository);
    const runNext = async (): Promise<Fetched> => {
      const priorResult = prior
        ? await prior.catch(() => undefined)
        : undefined;
      const next = await fetchAll(at, interactive, this.access.quitting.signal);
      return !next.failed &&
        priorResult?.failed === false &&
        priorResult.changed
        ? { failed: false, changed: true }
        : next;
    };
    const started: Fetching = {
      fetched: (running ? running.then(runNext) : runNext()).finally(() => {
        if (fetches.get(repository) === started) {
          fetches.delete(repository);
        }
      }),
      interactive,
    };
    fetches.set(repository, started);
    return started;
  }

  async fetchInBackground(repository: string): Promise<void> {
    const session = this.access.core.page();
    const worktree = this.access.storage.worktreeOf(repository);
    const root = (await isFolder(worktree)) ? worktree : repository;
    if (
      !session ||
      !this.access.core.hasRepository(repository) ||
      !this.access.storage.fetchedByHand(repository) ||
      !(await isFolder(root))
    ) {
      return;
    }
    const reported = !this.fetchFailures.has(repository);
    const log: Log = {
      info: silent,
      warn: reported ? (message) => this.access.log.warn(message) : silent,
      error: reported ? (error) => this.access.log.error(error) : silent,
    };
    const notify: Notify = reported
      ? this.access.core.noticesOf(session, repository)
      : silent;
    const fetched = await this.fetchRemotes(
      { gitPath: this.access.gitPath(), root, repository },
      log,
      notify,
      false,
    );
    if (fetched.failed || !fetched.changed) {
      return;
    }
    this.access.repositories.set(
      this.access.storage.worktreeOf(repository),
      repository,
    );
    await this.remoteTags.refreshRefsShown(repository);
  }
}
