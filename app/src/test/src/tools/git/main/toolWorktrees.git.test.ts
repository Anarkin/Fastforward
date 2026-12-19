import { strings } from '../../../../../lib/shared/strings';
import * as assert from 'node:assert';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { recentKey } from '../../../../../tools/git/main/storage';
import { waitFor } from '../../../../helpers/fixtures';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import {
  recordingLog,
  failOnErrorsLogged,
  takeErrorsLogged,
} from '../../../../helpers/stub';
import {
  closeViews,
  gate,
  idleOnlyOnceOpened,
  openView,
  reopen,
  stubMethod,
  withView,
  tabOf,
  shownTabs,
  gitState,
} from '../../../../helpers/harness';
import { FakeHost } from '../../../../helpers/fakeHost';
import {
  worktreesOf,
  worktreeRoot,
  worktreeRepositories,
} from './toolWorktreesFixtures';
import { commitsSent } from '../../../../helpers/fakePage';
import { removeFolder } from '../../../../helpers/tempFolders';

suite('Git tool of worktrees', () => {
  const { log, error: logged, info } = recordingLog();
  failOnErrorsLogged(logged);
  let folder: string;
  let repository: TempRepository;
  let feature: string;
  let review: string;
  let other: string;
  let reviewHead: string;

  beforeAll(async () => {
    ({ folder, repository, feature, review, other, reviewHead } =
      await worktreeRepositories());
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('is idle only once it has listed the worktrees again for a change its watcher saw', async () => {
    const own = await tempRepository(path.join(folder, 'idle'));
    await own.commit('a');
    const opened = await openView(log, [own.root], { watched: true });
    const held = gate();
    let listing = false;
    stubMethod(opened.view, 'loadWorktrees', async (original, ...args) => {
      listing = true;
      await held.opened;
      return original(...args);
    });
    stubMethod(opened.view, 'refresh', () => Promise.resolve());
    try {
      await own.git('switch', '-q', '-c', 'switched');
      await waitFor(() => listing, 'the worktrees to be listed again');
      opened.connection.dispose();
      await idleOnlyOnceOpened(opened.view, held);
    } finally {
      opened.connection.dispose();
    }
  });

  test('shows the worktrees as listed last though a listing begun before ends after it, as one begun while git removed a worktree went on showing it', async () => {
    const own = await tempRepository(path.join(folder, 'relisted'));
    await own.commit('a');
    const linked = path.join(folder, 'relisted.worktrees', 'linked');
    await own.git('worktree', 'add', '-q', '--detach', linked);
    const opened = await openView(log, [own.root], { watched: true });
    const held = gate();
    let listings = 0;
    let firstListed = false;
    stubMethod(opened.view, 'listedWorktrees', async (original, ...args) => {
      const listed = await original(...args);
      if (listings++ === 0) {
        firstListed = true;
        await held.opened;
      }
      return listed;
    });
    stubMethod(opened.view, 'refresh', () => Promise.resolve());
    try {
      assert.strictEqual(worktreesOf(opened).length, 2);
      await own.git('-C', linked, 'switch', '-q', '-c', 'switched');
      await waitFor(() => firstListed, 'the worktrees to be listed');
      await own.git('worktree', 'remove', '--force', linked);
      await waitFor(
        () => worktreesOf(opened).length === 1,
        'the removed worktree to be left out',
      );
      held.open();
      await opened.view.idle();
      assert.strictEqual(worktreesOf(opened).length, 1);
    } finally {
      opened.connection.dispose();
    }
  });

  test('forgets what it kept of a worktree once it is removed, stopping what it read for it, as its history and patches stayed until the tab closed', async () => {
    const own = await tempRepository(path.join(folder, 'forgotten'));
    await own.commit('a');
    const linked = path.join(folder, 'forgotten.worktrees', 'linked');
    await own.git('worktree', 'add', '-q', '--detach', linked);
    const opened = await openView(log, [own.root], { watched: true });
    try {
      const linkedRoot = worktreeRoot(opened, linked);
      await opened.connection.receive({
        type: 'selectWorktree',
        root: linkedRoot,
      });
      await opened.connection.receive({
        type: 'selectWorktree',
        root: own.root,
      });
      await opened.view.idle();
      const tabStates: unknown = Reflect.get(opened.view, 'tabStates');
      assert.ok(tabStates instanceof Map);
      const kept: unknown = tabStates.get(linkedRoot);
      assert.ok(
        typeof kept === 'object' &&
          kept !== null &&
          'closed' in kept &&
          kept.closed instanceof AbortController,
      );
      assert.strictEqual(kept.closed.signal.aborted, false);
      assert.strictEqual(Reflect.get(kept, 'refreshing'), false);
      await own.git('worktree', 'remove', '--force', linked);
      await waitFor(
        () => !tabStates.has(linkedRoot),
        'the removed worktree to be forgotten',
      );
      assert.strictEqual(kept.closed.signal.aborted, true);
      assert.ok(tabStates.has(own.root));
    } finally {
      opened.connection.dispose();
    }
  });

  test('offers a recent repository again once a worktree at its folder is removed, as it stayed hidden as one of the open tab', async () => {
    const own = await tempRepository(path.join(folder, 'reused'));
    await own.commit('a');
    const linked = path.join(folder, 'reused.worktrees', 'linked');
    await own.git('worktree', 'add', '-q', '--detach', linked);
    const opened = await openView(log, [own.root], { watched: true });
    try {
      const linkedRoot = worktreeRoot(opened, linked);
      await gitState(opened.store).update(recentKey, [linkedRoot]);
      await opened.connection.receive({
        type: 'moveTab',
        tab: 'nowhere',
        index: 0,
      });
      assert.deepStrictEqual(shownTabs(opened.page)?.recent, []);
      await own.git('worktree', 'remove', '--force', linked);
      await waitFor(
        () => worktreesOf(opened).length === 1,
        'the removed worktree to be left out',
      );
      await opened.connection.receive({
        type: 'moveTab',
        tab: 'nowhere',
        index: 0,
      });
      assert.deepStrictEqual(
        shownTabs(opened.page)?.recent.map((recent) => recent.root),
        [linkedRoot],
      );
    } finally {
      opened.connection.dispose();
    }
  });

  test('lists the worktrees again once its watcher has started when starting took longer than a change waits to be told, as a worktree removed meanwhile went on showing', async () => {
    const own = await tempRepository(path.join(folder, 'slow-watched'));
    await own.commit('a');
    const linked = path.join(folder, 'slow-watched.worktrees', 'linked');
    await own.git('worktree', 'add', '-q', '--detach', linked);
    const started = gate();
    const opened = await openView(log, [own.root], {
      ready: false,
      watched: true,
    });
    stubMethod(opened.view, 'startWatching', async (original, ...args) => {
      await started.opened;
      return original(...args);
    });
    try {
      const ready = opened.connection.receive({ type: 'ready' });
      await waitFor(
        () => worktreesOf(opened).length === 2,
        'the worktrees to be listed',
      );
      await own.git('worktree', 'remove', '--force', linked);
      await new Promise((resolve) => setTimeout(resolve, 150));
      started.open();
      await ready;
      await waitFor(
        () => worktreesOf(opened).length === 1,
        'the worktree removed while the watcher started to be left out',
      );
    } finally {
      opened.connection.dispose();
    }
  });

  test('keeps showing the worktrees listed last when listing them again fails', async () => {
    const own = await tempRepository(path.join(folder, 'unlisted'));
    await own.commit('a');
    const linked = path.join(folder, 'unlisted.worktrees', 'linked');
    await own.git('worktree', 'add', '-q', '--detach', linked);
    const opened = await openView(log, [own.root], { watched: true });
    let failed = false;
    stubMethod(opened.view, 'worktreesOf', () => {
      failed = true;
      return Promise.reject(new Error('fatal: unable to read worktrees'));
    });
    stubMethod(opened.view, 'refresh', () => Promise.resolve());
    try {
      assert.strictEqual(worktreesOf(opened).length, 2);
      opened.page.clear();
      await own.git('-C', linked, 'switch', '-q', '-c', 'switched');
      await waitFor(() => failed, 'the worktrees to be listed again');
      await opened.view.idle();
      assert.strictEqual(shownTabs(opened.page), undefined);
      opened.connection.dispose();
      const reloaded = reopen(opened.view);
      await reloaded.ready;
      assert.strictEqual(shownTabs(reloaded.page)?.worktrees?.length, 2);
      reloaded.connection.dispose();
      await opened.view.idle();
      takeErrorsLogged(
        logged,
        /^Listing the worktrees of .* failed$/,
        /^fatal: unable to read worktrees$/,
      );
    } finally {
      opened.connection.dispose();
    }
  });

  test('logs no error for a listing that failed on a file of a worktree another git was removing, and shows the worktrees listed once it is gone, as removing a worktree with git while the app watched failed a test on Windows', async () => {
    const own = await tempRepository(path.join(folder, 'removing'));
    await own.commit('a');
    const linked = path.join(folder, 'removing.worktrees', 'linked');
    await own.git('worktree', 'add', '-q', '--detach', linked);
    const opened = await openView(log, [own.root], { watched: true });
    let failed = false;
    stubMethod(opened.view, 'worktreesOf', (original, ...args) => {
      if (failed) {
        return original(...args);
      }
      failed = true;
      return Promise.reject(
        new Error(
          'git worktree list --porcelain -z failed: fatal: failed to read .git/worktrees/linked/commondir: No such file or directory',
        ),
      );
    });
    try {
      assert.strictEqual(worktreesOf(opened).length, 2);
      await own.git('worktree', 'remove', '--force', linked);
      await waitFor(
        () => worktreesOf(opened).length === 1,
        'the worktree removed to be left out',
      );
      assert.ok(failed);
      assert.ok(
        info.some((line) =>
          line.includes(strings.log.worktreesChanging(own.root)),
        ),
        JSON.stringify(info),
      );
    } finally {
      opened.connection.dispose();
    }
  });

  test('updates the worktrees when another one switches branch', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await repository.git('-C', review, 'switch', '-q', '-c', 'reviewing');
        try {
          await waitFor(
            () =>
              worktreesOf(view).some(
                (worktree) => worktree.name === 'reviewing',
              ),
            'the branch switched to',
          );
        } finally {
          await repository.git(
            '-C',
            review,
            'switch',
            '-q',
            '--detach',
            reviewHead,
          );
          await repository.git('branch', '-D', 'reviewing');
        }
      },
      { watched: true },
    );
  });

  test('switches between the worktrees of a tab, coming back to the one shown last', async () => {
    await withView(log, [repository.root, other], async (view) => {
      assert.strictEqual(view.page.last('repository')?.head, 'main');
      assert.strictEqual(worktreesOf(view)[0].root, repository.root);
      const root = worktreeRoot(view, review);
      await view.connection.receive({ type: 'selectWorktree', root });
      assert.strictEqual(shownTabs(view.page)?.worktree, root);
      assert.strictEqual(view.page.last('repository')?.head, undefined);
      assert.strictEqual(view.page.last('repository')?.headCommit, reviewHead);
      await view.connection.receive({
        type: 'selectTab',
        tab: tabOf(view.page, other),
      });
      assert.strictEqual(worktreesOf(view).length, 1);
      view.page.clear();
      await view.connection.receive({
        type: 'selectTab',
        tab: tabOf(view.page, repository.root),
      });
      assert.strictEqual(shownTabs(view.page)?.worktree, root);
      assert.strictEqual(worktreesOf(view).length, 4);
      assert.strictEqual(view.page.last('repository')?.headCommit, reviewHead);
    });
  });

  test('offers the worktree a tab shows as its path, not the main one', async () => {
    const host = new FakeHost();
    host.readsDisk = true;
    await withView(
      log,
      [repository.root, other],
      async (view) => {
        const root = worktreeRoot(view, review);
        await view.connection.receive({ type: 'selectWorktree', root });
        await view.connection.receive({ type: 'openIn' });
        assert.strictEqual(view.page.last('openWith')?.path, root);
      },
      true,
      host,
    );
  });

  test('closes the tab of a repository while it shows another worktree', async () => {
    await withView(log, [repository.root, other], async (view) => {
      const root = worktreeRoot(view, review);
      await view.connection.receive({ type: 'selectWorktree', root });
      await view.connection.receive({
        type: 'closeTab',
        tab: tabOf(view.page, repository.root),
      });
      assert.deepStrictEqual(
        shownTabs(view.page)?.tabs.map((tab) => tab.root),
        [other],
      );
      assert.strictEqual(shownTabs(view.page)?.active, other);
    });
  });

  test('says the worktrees of a tab opened are still being listed until git lists them', async () => {
    await withView(log, [other, repository.root], async (view) => {
      view.page.clear();
      await view.connection.receive({
        type: 'selectTab',
        tab: tabOf(view.page, repository.root),
      });
      const sent = view.page.messages.flatMap((message) =>
        message.type === 'worktrees' ? [message.worktrees] : [],
      );
      assert.strictEqual(sent[0], undefined);
      assert.strictEqual(sent.at(-1)?.length, 4);
    });
  });

  test('lists the worktrees of a tab pointed at, so they show as soon as it is clicked', async () => {
    await withView(log, [other, repository.root], async (view) => {
      await view.connection.receive({
        type: 'preloadTab',
        tab: tabOf(view.page, repository.root),
      });
      view.page.clear();
      await view.connection.receive({
        type: 'selectTab',
        tab: tabOf(view.page, repository.root),
      });
      assert.strictEqual(
        view.page.messages.find((message) => message.type === 'worktrees')
          ?.worktrees?.length,
        4,
      );
    });
  });

  test('preloads a worktree pointed at, which then opens as it was left', async () => {
    await withView(log, [repository.root], async (view) => {
      const root = worktreeRoot(view, feature);
      await view.connection.receive({ type: 'preloadWorktree', root });
      assert.strictEqual(view.page.last('repository')?.head, 'main');
      let listed = 0;
      stubMethod(view.view, 'sendCommits', async (original, ...args) => {
        listed++;
        await original(...args);
      });
      view.page.clear();
      await view.connection.receive({ type: 'selectWorktree', root });
      assert.strictEqual(listed, 0);
      assert.strictEqual(commitsSent(view.page.messages), 1);
      assert.strictEqual(view.page.last('repository')?.head, 'feature');
    });
  });
});
