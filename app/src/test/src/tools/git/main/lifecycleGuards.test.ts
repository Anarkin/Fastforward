import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import type { WorktreeInfo } from '../../../../../tools/git/shared/protocol';
import type {
  Context,
  GitCore,
  Session,
  TabWork,
} from '../../../../../tools/git/main/tabContext';
import { newTabState } from '../../../../../tools/git/main/tabState';
import { UntrackedPatches } from '../../../../../tools/git/main/workingTreePatch';
import { Watching } from '../../../../../tools/git/main/watching';
import { Worktrees } from '../../../../../tools/git/main/worktrees';
import { GitStorage } from '../../../../../tools/git/main/storage';
import { CommitSearch } from '../../../../../tools/git/main/commitSearch';
import { Refreshes } from '../../../../../tools/git/main/refreshes';
import { UserSettings } from '../../../../../shell/main/userSettings';
import { FakeStore } from '../../../../helpers/fakeStore';
import { defaultSettings } from '../../../../helpers/fixtures';
import { recordingLog } from '../../../../helpers/stub';
import { fakeShell } from '../../commander/main/fakeShell';
import type { Watcher } from '../../../../../tools/git/main/watchFolders';
import type { Worktree } from '../../../../../tools/git/main/repositoryLocation';

const watchState = vi.hoisted(() => ({
  nextWatcher: undefined as (() => Promise<Watcher>) | undefined,
  nextWorktrees: undefined as (() => Promise<Worktree[]>) | undefined,
}));

vi.mock('../../../../../tools/git/main/watch', async (importOriginal) => ({
  ...(await importOriginal<
    typeof import('../../../../../tools/git/main/watch')
  >()),
  watchRepository: () => {
    assert.ok(watchState.nextWatcher !== undefined);
    return watchState.nextWatcher();
  },
}));

vi.mock(
  '../../../../../tools/git/main/repositoryLocation',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('../../../../../tools/git/main/repositoryLocation')
    >()),
    listWorktrees: () => {
      assert.ok(watchState.nextWorktrees !== undefined);
      return watchState.nextWorktrees();
    },
  }),
);

function makeTabWork(): TabWork {
  return {
    ...newTabState(),
    preloading: undefined,
    loadingHistory: undefined,
    readingHistory: undefined,
    refreshing: false,
    refreshError: undefined,
    isRepository: undefined,
    refused: false,
    selection: undefined,
    running: {
      fetching: 0,
      pulling: 0,
      pushing: 0,
      applyingSolo: 0,
      committing: 0,
      operating: 0,
    },
    runningOn: {
      pushingTag: new Map(),
      pullingBranch: new Map(),
      pushingBranch: new Map(),
      deletingRemote: new Map(),
    },
    filesOwed: false,
    diffOwed: false,
    loadingFiles: new AbortController(),
    loadingDiff: new AbortController(),
    loadingSelection: new AbortController(),
    prefetching: undefined,
    closed: new AbortController(),
    untrackedPatches: new UntrackedPatches(1024),
    indexPaths: undefined,
    indexScan: 0,
    indexScanApplied: 0,
    untrackedPaths: undefined,
    untrackedScan: 0,
    untrackedScanApplied: 0,
  };
}

function makeCore(session: Session): GitCore {
  return {
    context: () => Promise.resolve(undefined),
    run: () => Promise.resolve(),
    live: () => session,
    page: () => session,
    sessionShowing: () => session,
    sessionShowingRepository: () => session,
    isActiveIn: () => true,
    hasRepository: () => true,
    notify: () => () => undefined,
    noticesOf: () => () => undefined,
    refsOf: () =>
      Promise.resolve({
        head: undefined,
        refs: [],
        remotes: [],
        inProgress: undefined,
        stashes: [],
        dates: new Map(),
        shallow: '',
        commitGraph: false,
        read: 0,
      }),
    sendRepository: () => Promise.resolve(),
    rememberSelection: () => undefined,
    save: () => undefined,
  };
}

suite('Git main Watching and Worktrees lifecycle guards', () => {
  test('stopWatchingRoot awaits an already-started watcher disposal for the root', async () => {
    const disposeGate = Promise.withResolvers<void>();
    let disposed = false;
    watchState.nextWatcher = () =>
      Promise.resolve({
        dispose: async () => {
          await disposeGate.promise;
          disposed = true;
        },
      });

    const root = '/repo/wt';
    const tab = makeTabWork();
    const tabStates = new Map<string, TabWork>([[root, tab]]);
    const page = { disposed: false, post: () => undefined };
    const { shell } = fakeShell(page);
    const session: Session = {
      page,
      post: () => undefined,
      disposed: false,
      watcher: undefined,
      watching: undefined,
    };
    const core = makeCore(session);
    const refreshes = Object.create(Refreshes.prototype);
    Reflect.set(refreshes, 'refresh', () => Promise.resolve());
    const watching = new Watching(
      recordingLog().log,
      { delay: 500, maxDelay: 1000 },
      () => shell,
      refreshes,
      core,
      tabStates,
      { loadWorktrees: () => Promise.resolve() },
      new AbortController().signal,
    );

    const context: Context = {
      gitPath: 'git',
      root,
      repository: root,
      tab,
      session,
      post: () => undefined,
    };
    await watching.watch(context, session);

    watching.stopWatching(session);
    let rootStopped = false;
    const waiting = watching.stopWatchingRoot(root).then(() => {
      rootStopped = true;
    });

    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.strictEqual(rootStopped, false);
    assert.strictEqual(disposed, false);

    disposeGate.resolve();
    await waiting;
    assert.strictEqual(disposed, true);
    assert.strictEqual(rootStopped, true);

    const rejectGate = Promise.withResolvers<void>();
    watchState.nextWatcher = () =>
      Promise.resolve({
        dispose: async () => {
          await rejectGate.promise;
          throw new Error('dispose failed');
        },
      });
    await watching.watch(context, session);
    watching.stopWatching(session);
    const waitingFailed = watching.stopWatchingRoot(root);
    rejectGate.resolve();
    await waitingFailed;
  });

  test('takeWorktrees advances worktreeListings so an in-flight loadWorktrees cannot clobber fresh worktrees', async () => {
    const staleGate = Promise.withResolvers<Worktree[]>();
    watchState.nextWorktrees = () => staleGate.promise;

    const repo = '/repo';
    const added = '/repo-feature';
    const storage = new GitStorage(
      new UserSettings(defaultSettings()),
      new FakeStore(),
    );
    const tabStates = new Map<string, TabWork>();
    const repositories = new Map<string, string>();
    const worktreeLists = new Map<string, readonly WorktreeInfo[]>();
    const page = { disposed: false, post: () => undefined };
    const session: Session = {
      page,
      post: () => undefined,
      disposed: false,
      watcher: undefined,
      watching: undefined,
    };
    const core = makeCore(session);
    const commitSearch = Object.create(CommitSearch.prototype);
    Reflect.set(commitSearch, 'forget', () => undefined);
    const worktrees = new Worktrees(
      recordingLog().log,
      () => 'git',
      storage,
      core,
      commitSearch,
      tabStates,
      repositories,
      worktreeLists,
      {
        repositoryOf: (root) => repositories.get(root) ?? root,
        isActive: () => false,
        sendTabs: () => undefined,
      },
    );

    const loading = worktrees.loadWorktrees(session, repo);
    worktrees.takeWorktrees(repo, [
      {
        path: repo,
        branch: 'main',
        head: 'a'.repeat(40),
        bare: false,
        missing: false,
      },
      {
        path: added,
        branch: 'feat',
        head: 'b'.repeat(40),
        bare: false,
        missing: false,
      },
    ]);

    staleGate.resolve([
      {
        path: repo,
        branch: 'main',
        head: 'a'.repeat(40),
        bare: false,
        missing: false,
      },
    ]);
    await loading;

    assert.deepStrictEqual(
      worktreeLists.get(repo)?.map((item) => item.root),
      [repo, added],
    );
    assert.strictEqual(repositories.get(added), repo);
  });
});
