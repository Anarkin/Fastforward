import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { plainOf } from '../../../../../lib/shared/sentences';
import { tabsKey, windowsKey } from '../../../../../shell/main/storage';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import { removeWorktree } from '../../../../../tools/git/main/worktreeOps';
import { waitFor } from '../../../../helpers/fixtures';
import {
  viewRepositories,
  type ViewRepositories,
} from '../../../../helpers/gitFixtures';
import {
  attach,
  closeViews,
  gate,
  openView,
  rootOf,
  stubMethod,
  tabOf,
  withView,
} from '../../../../helpers/harness';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import {
  failOnErrorsLogged,
  recordingLog,
  takeErrorsLogged,
} from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

function tabStateOf(
  view: object,
  root: string,
): Record<string, unknown> | undefined {
  const states: unknown = Reflect.get(view, 'tabStates');
  if (!(states instanceof Map)) {
    return undefined;
  }
  const entry: unknown = states.get(root);
  return typeof entry === 'object' && entry !== null
    ? Object(entry)
    : undefined;
}

suite('Git tool core lifecycle, sync, and IPC guards', () => {
  let folder: string;
  let repository: TempRepository;
  let fixture: ViewRepositories['fixture'];
  let other: string;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    ({ folder, repository, fixture, other } = await viewRepositories());
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('does not replay a stale tab over the newly active tab when forgetRemovedWorktree finishes late', async () => {
    await withView(log, [repository.root, other], async (own) => {
      await own.view.idle();
      const held = gate();
      let gated = false;
      stubMethod(
        own.view,
        'forgetRemovedWorktree',
        async (original, ...args) => {
          if (!gated && args[0] === repository.root) {
            gated = true;
            await held.opened;
          }
          return original(...args);
        },
      );

      await own.connection.receive({
        type: 'selectTab',
        tab: tabOf(own.page, other),
      });
      await own.view.idle();

      const switchingBack = own.connection.receive({
        type: 'selectTab',
        tab: tabOf(own.page, repository.root),
      });
      await waitFor(() => gated, 'forgetRemovedWorktree to pause');
      own.page.clear();
      await own.connection.receive({
        type: 'selectTab',
        tab: tabOf(own.page, other),
      });
      await waitFor(
        () => own.page.last('commits')?.total === 1,
        'other tab to render',
      );
      own.page.clear();

      held.open();
      await switchingBack;
      await own.view.idle();

      assert.strictEqual(
        own.page.messages.some(
          (message) =>
            message.type === 'repository' &&
            message.headCommit === fixture.merge,
        ),
        false,
      );
      assert.strictEqual(
        own.page.messages.some(
          (message) => message.type === 'commits' && message.total === 3,
        ),
        false,
      );
    });
  });

  test('aborts preloading when the tab is closed while forgetRemovedWorktree is pending', async () => {
    await withView(log, [repository.root, other], async (own) => {
      await own.view.idle();
      const held = gate();
      let gated = false;
      const loaded: unknown[] = [];
      stubMethod(
        own.view,
        'forgetRemovedWorktree',
        async (original, ...args) => {
          if (!gated && args[0] === other) {
            gated = true;
            await held.opened;
          }
          return original(...args);
        },
      );
      stubMethod(own.view, 'loadTab', (original, ...args) => {
        loaded.push(rootOf(args[0]));
        return original(...args);
      });

      const preloading = own.connection.receive({
        type: 'preloadTab',
        tab: tabOf(own.page, other),
      });
      await waitFor(() => gated, 'preload forgetRemovedWorktree to pause');
      await own.connection.receive({
        type: 'closeTab',
        tab: tabOf(own.page, other),
      });
      held.open();
      await preloading;
      await own.view.idle();

      assert.deepStrictEqual(loaded, []);
    });
  });

  test('aborts preloadRoot when the tab is closed while contexts.context is pending', async () => {
    await withView(log, [repository.root, other], async (own) => {
      await own.view.idle();
      const held = gate();
      let gated = false;
      const loaded: unknown[] = [];
      stubMethod(own.view, 'context', async (original, ...args) => {
        if (!gated && args[1] === other) {
          gated = true;
          await held.opened;
        }
        return original(...args);
      });
      stubMethod(own.view, 'loadTab', (original, ...args) => {
        loaded.push(rootOf(args[0]));
        return original(...args);
      });

      const preloading = own.connection.receive({
        type: 'preloadTab',
        tab: tabOf(own.page, other),
      });
      await waitFor(() => gated, 'preloadRoot context lookup to pause');
      await own.connection.receive({
        type: 'closeTab',
        tab: tabOf(own.page, other),
      });
      held.open();
      await preloading;
      await own.view.idle();

      assert.deepStrictEqual(loaded, []);
    });
  });

  test('reconciles stale history against fresh refs after settings reload when returning to a tab', async () => {
    const localFolder = tempFolder('git-settings-reload');
    const localRepo = await tempRepository(path.join(localFolder, 'repo'));
    await localRepo.commit('first', { 'a.txt': 'a\n' });
    try {
      await withView(log, [localRepo.root, other], async (own) => {
        await own.view.idle();
        assert.strictEqual(own.page.last('commits')?.total, 1);

        await own.connection.receive({
          type: 'selectTab',
          tab: tabOf(own.page, other),
        });
        await own.view.idle();

        await localRepo.commit('second', { 'a.txt': 'b\n' });
        const [second] = await localRepo.resolve('HEAD');
        own.view.reloadSettings();
        own.page.clear();

        await own.connection.receive({
          type: 'selectTab',
          tab: tabOf(own.page, localRepo.root),
        });
        await own.view.idle();

        const shown = own.page.last('commits');
        assert.strictEqual(own.page.last('repository')?.headCommit, second);
        assert.strictEqual(shown?.total, 2);
        assert.strictEqual(shown?.commits[0]?.hash, second);
      });
    } finally {
      removeFolder(localFolder);
    }
  });

  test('prevents another window from aborting an active commit search or overwriting scroll anchor', async () => {
    const first = await openView(log, [], false);
    await first.store.update(tabsKey, [
      { id: '1', tool: 'git', root: repository.root },
      { id: '2', tool: 'git', root: other },
    ]);
    await first.store.update(windowsKey, [
      { id: '1', tabs: ['1'], active: '1' },
      { id: '2', tabs: ['2'], active: '2' },
    ]);
    const second = attach(first.view, '2');
    await first.connection.receive({ type: 'ready' });
    await second.connection.receive({ type: 'ready' });
    await first.view.idle();

    const searchGate = gate();
    let searching = false;
    stubMethod(first.view, 'commitsMatching', async (original, ...args) => {
      if (rootOf(args[0]) === other) {
        searching = true;
        await searchGate.opened;
      }
      return original(...args);
    });

    await second.connection.receive({
      type: 'scrolled',
      root: other,
      hash: 'legit-hash',
      offset: 12,
      report: 7,
    });
    second.page.clear();
    const secondSearch = second.connection.receive({
      type: 'searchCommits',
      root: other,
      query: 'other',
      options: plainSearch,
    });
    await waitFor(() => searching, 'second window search to start');

    await first.connection.receive({ type: 'stopCommitSearch', root: other });
    await first.connection.receive({
      type: 'searchCommits',
      root: other,
      query: 'other',
      options: plainSearch,
    });
    await first.connection.receive({
      type: 'scrolled',
      root: other,
      hash: 'hijacked',
      offset: 999,
      report: 99,
    });

    searchGate.open();
    await secondSearch;
    await first.view.idle();

    assert.strictEqual(
      second.page.last('commitSearch')?.result.commits.length,
      1,
    );
    assert.deepStrictEqual(tabStateOf(first.view, other)?.anchor, {
      hash: 'legit-hash',
      offset: 12,
      report: 7,
    });
    first.connection.dispose();
    second.connection.dispose();
  });

  test('ignores stale selectCommit that waited on loadingHistory after a newer selection ran', async () => {
    await withView(log, [other, repository.root], async (own) => {
      await own.view.idle();
      stubMethod(own.view, 'listRecentHistory', (original, ...args) =>
        original(...args.slice(0, 4), 1),
      );
      const held = gate();
      let reading = false;
      stubMethod(own.view, 'listFullHistory', async (original, ...args) => {
        if (rootOf(args[0]) === repository.root) {
          reading = true;
          await held.opened;
        }
        return original(...args);
      });

      const opening = own.connection.receive({
        type: 'selectTab',
        tab: tabOf(own.page, repository.root),
      });
      await waitFor(
        () => reading && own.page.last('commits')?.total === 1,
        'partial preview to show while full history waits',
      );
      own.page.clear();

      const staleSelect = own.connection.receive({
        type: 'selectCommit',
        root: repository.root,
        hash: fixture.a,
        selection: 1,
      });
      await own.connection.receive({
        type: 'selectCommit',
        root: repository.root,
        hash: workingTreeHash,
        selection: 2,
      });
      assert.strictEqual(own.page.last('files')?.hash, workingTreeHash);

      held.open();
      await Promise.all([opening, staleSelect]);
      await own.view.idle();

      assert.strictEqual(own.page.last('files')?.hash, workingTreeHash);
      const tab = tabStateOf(own.view, repository.root);
      assert.strictEqual(tab?.hash, workingTreeHash);
      assert.strictEqual(tab?.selection, 2);
    });
  });

  test('applies only the latest selectCommit when two selections wait on loadingHistory', async () => {
    await withView(log, [other, repository.root], async (own) => {
      await own.view.idle();
      stubMethod(own.view, 'listRecentHistory', (original, ...args) =>
        original(...args.slice(0, 4), 1),
      );
      const held = gate();
      let reading = false;
      stubMethod(own.view, 'listFullHistory', async (original, ...args) => {
        if (rootOf(args[0]) === repository.root) {
          reading = true;
          await held.opened;
        }
        return original(...args);
      });

      const opening = own.connection.receive({
        type: 'selectTab',
        tab: tabOf(own.page, repository.root),
      });
      await waitFor(
        () => reading && own.page.last('commits')?.total === 1,
        'partial preview to show while full history waits',
      );
      own.page.clear();

      const olderSelect = own.connection.receive({
        type: 'selectCommit',
        root: repository.root,
        hash: fixture.a,
        selection: 1,
      });
      const newerSelect = own.connection.receive({
        type: 'selectCommit',
        root: repository.root,
        hash: fixture.b,
        selection: 2,
      });
      await waitFor(
        () =>
          tabStateOf(own.view, repository.root)?.loadingHistory !== undefined,
        'loadingHistory active while selections wait',
      );

      held.open();
      await Promise.all([opening, olderSelect, newerSelect]);
      await own.view.idle();

      assert.strictEqual(own.page.last('files')?.hash, fixture.b);
      const tab = tabStateOf(own.view, repository.root);
      assert.strictEqual(tab?.hash, fixture.b);
      assert.strictEqual(tab?.selection, 2);
    });
  });

  test('preserves FIFO order between consecutive selectCommit and selectFile messages', async () => {
    const fifoFolder = tempFolder('git-fifo-select');
    const fifoRepo = await tempRepository(path.join(fifoFolder, 'repo'));
    await fifoRepo.commit('first', { 'a.txt': 'a\n' });
    await fifoRepo.commit('second', { 'b.txt': 'b\n' });
    const [second] = await fifoRepo.resolve('HEAD');
    try {
      await withView(log, [fifoRepo.root], async (own) => {
        await own.view.idle();
        own.page.clear();
        await Promise.all([
          own.connection.receive({
            type: 'selectCommit',
            root: fifoRepo.root,
            hash: second,
            selection: 10,
          }),
          own.connection.receive({
            type: 'selectFile',
            root: fifoRepo.root,
            hash: second,
            path: 'b.txt',
          }),
        ]);
        await own.view.idle();

        const tab = tabStateOf(own.view, fifoRepo.root);
        assert.strictEqual(tab?.hash, second);
        assert.strictEqual(tab?.path, 'b.txt');
      });
    } finally {
      removeFolder(fifoFolder);
    }
  });

  test('keeps loadingHistory set when toggling Solo during initial partial history load', async () => {
    await withView(log, [other, repository.root], async (own) => {
      await own.view.idle();
      stubMethod(own.view, 'listRecentHistory', (original, ...args) =>
        original(...args.slice(0, 4), 1),
      );
      const firstFull = gate();
      const secondFull = gate();
      let fullCalls = 0;
      stubMethod(own.view, 'listFullHistory', async (original, ...args) => {
        if (rootOf(args[0]) === repository.root) {
          fullCalls += 1;
          if (fullCalls === 1) {
            await firstFull.opened;
          } else if (fullCalls === 2) {
            await secondFull.opened;
          }
        }
        return original(...args);
      });

      const opening = own.connection.receive({
        type: 'selectTab',
        tab: tabOf(own.page, repository.root),
      });
      await waitFor(
        () => fullCalls === 1 && own.page.last('commits')?.total === 1,
        'initial partial history preview',
      );

      const soloing = own.connection.receive({
        type: 'setSolo',
        root: repository.root,
        solo: true,
      });
      firstFull.open();
      await waitFor(
        () => fullCalls === 2,
        'second full history load after setSolo',
      );

      const tab = tabStateOf(own.view, repository.root);
      assert.notStrictEqual(tab?.loadingHistory, undefined);

      const selecting = own.connection.receive({
        type: 'selectCommit',
        root: repository.root,
        hash: fixture.a,
        selection: 5,
      });
      secondFull.open();
      await Promise.all([opening, soloing, selecting]);
      await own.view.idle();

      assert.strictEqual(own.page.last('files')?.hash, fixture.a);
    });
  });

  test('refuses to fall back to a parent git repository on watcher refresh, manual refresh, or mutation when a nested repository loses its .git folder', async () => {
    const nestedFolder = tempFolder('git-nested-fallback');
    const parent = await tempRepository(path.join(nestedFolder, 'parent'));
    await parent.commit('parent commit', { 'parent.txt': 'p\n' });
    const child = await tempRepository(path.join(parent.root, 'sub'));
    await child.commit('child commit', { 'child.txt': 'c\n' });
    try {
      await withView(
        log,
        [child.root],
        async (own) => {
          await own.view.idle();
          assert.strictEqual(
            own.page.last('commits')?.commits[0]?.subject,
            'child commit',
          );

          own.page.clear();
          fs.rmSync(path.join(child.root, '.git'), {
            recursive: true,
            force: true,
          });
          fs.writeFileSync(path.join(child.root, 'child.txt'), 'edited\n');
          await waitFor(
            () => own.page.last('error') !== undefined,
            'watcher refresh to report missing nested .git',
          );
          await own.view.idle();

          const watchedError = own.page.last('error');
          assert.ok(watchedError);
          assert.match(
            plainOf(watchedError.message),
            /is not a git repository/,
          );

          own.page.clear();
          await own.connection.receive({ type: 'refresh', root: child.root });
          await own.connection.receive({ type: 'stage', root: child.root });
          await own.view.idle();

          const secondError = own.page.last('error');
          assert.ok(secondError);
          assert.match(plainOf(secondError.message), /is not a git repository/);
          assert.strictEqual(
            own.page.messages.some(
              (message) =>
                message.type === 'commits' &&
                message.commits.some(
                  (commit) => commit.subject === 'parent commit',
                ),
            ),
            false,
          );
          assert.strictEqual(
            (
              await parent.git('status', '--porcelain', '--', 'parent.txt')
            ).trim(),
            '',
          );
        },
        { watched: true },
      );

      const direct = await tempRepository(path.join(parent.root, 'direct'));
      await direct.commit('direct commit', { 'direct.txt': 'd\n' });
      await withView(log, [direct.root], async (own) => {
        await own.view.idle();
        fs.rmSync(path.join(direct.root, '.git'), {
          recursive: true,
          force: true,
        });
        fs.writeFileSync(path.join(direct.root, 'direct.txt'), 'untracked\n');
        own.page.clear();

        await own.connection.receive({ type: 'stage', root: direct.root });
        await own.view.idle();

        const notice = own.page.last('notice');
        assert.ok(notice);
        assert.strictEqual(notice.level, 'error');
        assert.match(plainOf(notice.message), /is not a git repository/);
        takeErrorsLogged(logged, /^Staging failed$/, /is not a git repository/);
        assert.strictEqual(
          (await parent.git('diff', '--cached', '--name-only')).trim(),
          '',
        );
      });
    } finally {
      removeFolder(nestedFolder);
    }
  });

  test('stops watching a repository immediately when its tab is closed', async () => {
    await withView(
      log,
      [repository.root, other],
      async (own) => {
        await own.view.idle();
        const stopped: unknown[] = [];
        stubMethod(own.view, 'stopWatchingRoot', (original, ...args) => {
          stopped.push(args[0]);
          return original(...args);
        });

        await own.connection.receive({
          type: 'closeTab',
          tab: tabOf(own.page, repository.root),
        });
        await own.view.idle();

        assert.ok(stopped.includes(repository.root));
      },
      { watched: true },
    );
  });

  test('allows explicit --git-dir writes in bare repositories such as removing a missing worktree', async () => {
    const bareFolder = tempFolder('git-bare-remove');
    const bareRoot = path.join(bareFolder, 'bare.git');
    const linked = path.join(bareFolder, 'linked');
    try {
      fs.mkdirSync(bareRoot, { recursive: true });
      await repository.git('clone', '--bare', repository.root, bareRoot);
      await repository.git(
        '--git-dir',
        bareRoot,
        'worktree',
        'add',
        linked,
        'main',
      );
      removeFolder(linked);

      const result = await removeWorktree(
        repository.gitPath,
        bareRoot,
        linked,
        true,
        bareRoot,
      );
      assert.strictEqual(result, 'removed');
    } finally {
      removeFolder(bareFolder);
    }
  });
});
