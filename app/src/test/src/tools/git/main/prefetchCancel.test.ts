import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { buildParts } from '../../../../../tools/git/main/parts';
import { GitLocator } from '../../../../../tools/git/main/gitLocator';
import { GitStorage } from '../../../../../tools/git/main/storage';
import { unattachedShell } from '../../../../../shell/main/toolContract';
import { FakeStore } from '../../../../helpers/fakeStore';
import { FakeHost } from '../../../../helpers/fakeHost';
import { recordingLog } from '../../../../helpers/stub';
import {
  rootOf,
  settingsForViews,
  stubMethod,
} from '../../../../helpers/harness';
import { fakeTimer } from '../../../../helpers/fakeTimer';
import { GitTool } from '../../../../../tools/git/main/tool';
import { fakeShell } from '../../commander/main/fakeShell';
import type { Watcher } from '../../../../../tools/git/main/watchFolders';

const commitHash = 'a'.repeat(40);

function makeParts() {
  const { log } = recordingLog();
  const storage = new GitStorage(settingsForViews(), new FakeStore());
  const found = { kind: 'found' as const, path: 'git', version: '2.45.0' };
  const locator = new GitLocator(found, () => Promise.resolve(found));
  const { timer } = fakeTimer();
  return buildParts(
    log,
    locator,
    storage,
    new FakeHost(),
    () => unattachedShell,
    () => undefined,
    timer,
    { delay: 10, maxDelay: 100 },
  );
}

suite('Git prefetch cancellation on tab close', () => {
  test('forgetTab aborts and clears tab.prefetching', () => {
    const parts = makeParts();
    const root = path.join(os.tmpdir(), 'prefetch-forget');
    const tab = parts.contexts.tabState(root);
    const controller = new AbortController();
    tab.prefetching = { hash: commitHash, controller };

    parts.worktrees.forgetTab(root, tab);

    assert.strictEqual(tab.closed.signal.aborted, true);
    assert.strictEqual(controller.signal.aborted, true);
    assert.strictEqual(tab.prefetching, undefined);
    parts.autoFetch.stop();
  });

  test('prefetchDiff links tab.closed.signal so closing the tab aborts in-flight or already-closed prefetches', async () => {
    const parts = makeParts();
    const root = path.join(os.tmpdir(), 'prefetch-signal');
    const posted: unknown[] = [];
    const seenSignals: AbortSignal[] = [];
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();

    Reflect.set(
      parts.diffs,
      'budgetedPatch',
      async (_context: unknown, _hash: string, signal?: AbortSignal) => {
        if (signal !== undefined) {
          seenSignals.push(signal);
        }
        started.resolve();
        await gate.promise;
        if (signal?.aborted === true) {
          throw Object.assign(new Error('aborted'), { name: 'AbortError' });
        }
        return { patch: 'diff --git a/a b/a\n', exited: Promise.resolve() };
      },
    );

    const session = parts.sessions.of({
      post: () => undefined,
      disposed: false,
    });
    const closedTab = parts.contexts.tabState(root);
    closedTab.hash = commitHash;
    closedTab.closed.abort();
    await parts.diffs.prefetchDiff(
      {
        gitPath: 'git',
        root,
        repository: root,
        session,
        tab: closedTab,
        post: (message) => posted.push(message),
      },
      commitHash,
    );
    assert.strictEqual(seenSignals.length, 0);
    assert.strictEqual(closedTab.prefetching, undefined);

    const liveRoot = path.join(os.tmpdir(), 'prefetch-signal-live');
    const liveTab = parts.contexts.tabState(liveRoot);
    liveTab.hash = commitHash;
    const running = parts.diffs.prefetchDiff(
      {
        gitPath: 'git',
        root: liveRoot,
        repository: liveRoot,
        session,
        tab: liveTab,
        post: (message) => posted.push(message),
      },
      commitHash,
    );
    await started.promise;
    assert.strictEqual(seenSignals.length, 1);
    assert.strictEqual(seenSignals[0]?.aborted, false);

    liveTab.closed.abort();
    assert.strictEqual(seenSignals[0]?.aborted, true);
    gate.resolve();
    await running;
    assert.deepStrictEqual(posted, []);
    parts.autoFetch.stop();
  });

  test('GitTool.quit disposes active watchers, aborts in-flight watches, and blocks post-quit watches', async () => {
    const { log } = recordingLog();
    const storage = new GitStorage(settingsForViews(), new FakeStore());
    const found = { kind: 'found' as const, path: 'git', version: '2.45.0' };
    const locator = new GitLocator(found, () => Promise.resolve(found));
    const { timer } = fakeTimer();
    const page1 = { post: () => undefined, disposed: false };
    const page2 = { post: () => undefined, disposed: false };
    const { shell, tabs } = fakeShell(page1);
    const root1 = path.join(os.tmpdir(), 'quit-watch-active');
    const root2 = path.join(os.tmpdir(), 'quit-watch-inflight');
    const root3 = path.join(os.tmpdir(), 'quit-watch-after');
    tabs.push({ id: 't1', tool: 'git', root: root1 });
    Reflect.set(shell, 'active', (asked: unknown) =>
      asked === page2
        ? { id: 't2', tool: 'git', root: root2 }
        : { id: 't1', tool: 'git', root: root1 },
    );
    const parts = buildParts(
      log,
      locator,
      storage,
      new FakeHost(),
      () => shell,
      () => undefined,
      timer,
      { delay: 10, maxDelay: 100 },
    );

    let startedCalls = 0;
    let disposedCount = 0;
    const inflightStarted = Promise.withResolvers<void>();
    const inflightGate = Promise.withResolvers<void>();
    const seenSignals: AbortSignal[] = [];

    const makeWatcher = (): Watcher => ({
      dispose: () => {
        disposedCount += 1;
        return Promise.resolve();
      },
    });

    Reflect.set(parts.refreshes, 'refresh', () => Promise.resolve());
    Reflect.set(parts.worktrees, 'loadWorktrees', () => Promise.resolve());

    Reflect.set(
      parts.watching,
      'startWatching',
      async (context: unknown, _session: unknown, signal?: AbortSignal) => {
        startedCalls += 1;
        if (signal !== undefined) {
          seenSignals.push(signal);
        }
        if (rootOf(context) === root2) {
          inflightStarted.resolve();
          await inflightGate.promise;
        }
        return makeWatcher();
      },
    );

    const session1 = parts.sessions.of(page1);
    const session2 = parts.sessions.of(page2);
    const tab1 = parts.contexts.tabState(root1);
    const tab2 = parts.contexts.tabState(root2);
    const tab3 = parts.contexts.tabState(root3);

    await parts.watching.watch(
      {
        gitPath: 'git',
        root: root1,
        repository: root1,
        session: session1,
        tab: tab1,
        post: () => undefined,
      },
      session1,
    );
    assert.notStrictEqual(session1.watcher, undefined);
    assert.strictEqual(startedCalls, 1);

    const inflightWatch = parts.watching.watch(
      {
        gitPath: 'git',
        root: root2,
        repository: root2,
        session: session2,
        tab: tab2,
        post: () => undefined,
      },
      session2,
    );
    await inflightStarted.promise;
    assert.strictEqual(startedCalls, 2);
    assert.strictEqual(seenSignals[1]?.aborted, false);

    parts.quitting.abort();
    parts.watching.stopAll();
    assert.strictEqual(session1.watcher, undefined);
    assert.strictEqual(disposedCount, 1);
    assert.strictEqual(seenSignals[1]?.aborted, true);

    inflightGate.resolve();
    await inflightWatch;
    assert.strictEqual(session2.watcher, undefined);
    assert.strictEqual(disposedCount, 2);

    await parts.watching.watch(
      {
        gitPath: 'git',
        root: root3,
        repository: root3,
        session: session1,
        tab: tab3,
        post: () => undefined,
      },
      session1,
    );
    assert.strictEqual(startedCalls, 2);
    assert.strictEqual(session1.watcher, undefined);
    await new Promise<void>((resolve) => setImmediate(resolve));
    parts.autoFetch.stop();

    const tool = new GitTool(
      log,
      locator,
      new GitStorage(settingsForViews(), new FakeStore()),
      new FakeHost(),
      timer,
      { delay: 10, maxDelay: 100 },
    );
    const toolPage = { post: () => undefined, disposed: false };
    const toolShell = fakeShell(toolPage);
    tool.attach(toolShell.shell);
    let stopAllCalls = 0;
    stubMethod(tool, 'stopAll', (orig) => {
      stopAllCalls += 1;
      return orig();
    });
    tool.quit();
    assert.strictEqual(stopAllCalls, 1);
  });

  test('forgetRecent ignores non-recent linked worktrees and forgetUnused keeps open repository owners', async () => {
    const { log } = recordingLog();
    const storage = new GitStorage(settingsForViews(), new FakeStore());
    const found = { kind: 'found' as const, path: 'git', version: '2.45.0' };
    const locator = new GitLocator(found, () => Promise.resolve(found));
    const { timer } = fakeTimer();
    const page = { post: () => undefined, disposed: false };
    const { shell, tabs } = fakeShell(page);
    const repo = path.join(os.tmpdir(), 'forget-open-repo');
    const worktree = path.join(os.tmpdir(), 'forget-open-worktree');
    await storage.addRecent(repo);
    tabs.push({ id: 't1', tool: 'git', root: repo });
    const parts = buildParts(
      log,
      locator,
      storage,
      new FakeHost(),
      () => shell,
      () => undefined,
      timer,
      { delay: 10, maxDelay: 100 },
    );
    parts.worktrees.takeWorktrees(repo, [
      {
        path: repo,
        head: commitHash,
        branch: 'main',
        bare: false,
        missing: false,
      },
      {
        path: worktree,
        head: commitHash,
        branch: 'side',
        bare: false,
        missing: false,
      },
    ]);
    await storage.setSolo(worktree, true);

    await parts.messages.handle(
      { type: 'forgetRecent', root: worktree },
      parts.sessions.of(page),
    );
    assert.strictEqual(parts.sessions.repositoryOf(worktree), repo);
    assert.strictEqual(storage.soloOf(worktree), true);

    await parts.repositoryOpening.forgetUnused([worktree]);
    assert.strictEqual(parts.sessions.repositoryOf(worktree), repo);
    assert.strictEqual(storage.soloOf(worktree), true);
    parts.autoFetch.stop();
  });
});
