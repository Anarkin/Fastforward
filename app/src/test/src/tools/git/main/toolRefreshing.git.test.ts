import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  suite,
  test,
} from 'vitest';
import { fsPromises } from '../../../../../lib/main/files';
import { plainOf } from '../../../../../lib/shared/sentences';
import type { GitTool } from '../../../../../tools/git/main/tool';
import { replaceBuiltin } from '../../../../helpers/builtins';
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
  type Connection,
  attach,
  closeViews,
  gate,
  openView,
  reopen,
  stubMethod,
  withView,
  holderOf,
} from '../../../../helpers/harness';
import {
  viewRepositories,
  type ViewRepositories,
} from '../../../../helpers/gitFixtures';
import {
  commitsSent,
  type FakePage,
  workingTreesSent,
} from '../../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

async function letARefreshThatSkippedTheQueueStart(): Promise<void> {
  for (let turn = 0; turn < 3; turn++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
}

suite('Git tool refreshing one repository', () => {
  let folder: string;
  let repository: TempRepository;
  let fixture: ViewRepositories['fixture'];

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    ({ folder, repository, fixture } = await viewRepositories());
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('loads the history once when a change comes in while a tab first opens', async () => {
    await withView(
      log,
      [repository.root],
      async (own) => {
        await Promise.all([
          own.connection.receive({ type: 'ready' }),
          own.connection.refresh(),
        ]);
        assert.strictEqual(commitsSent(own.page.messages), 1);
        assert.strictEqual(own.page.last('reveal'), undefined);
      },
      false,
    );
  });

  test('loads the history of a tab first opened during a refresh only after it', async () => {
    await withView(
      log,
      [repository.root],
      async (own) => {
        const held = gate();
        let calls = 0;
        let running = 0;
        let most = 0;
        stubMethod(own.view, 'sendCommits', async (original, ...args) => {
          calls++;
          running++;
          most = Math.max(most, running);
          try {
            if (calls === 1) {
              await held.opened;
            }
            await original(...args);
          } finally {
            running--;
          }
        });
        const refreshing = own.connection.refresh();
        await waitFor(() => calls === 1, 'the refresh to load the history');
        const ready = own.connection.receive({ type: 'ready' });
        await waitFor(
          () => own.page.last('repository') !== undefined,
          'the tab to open',
        );
        held.open();
        await Promise.all([refreshing, ready]);
        assert.strictEqual(most, 1);
        assert.strictEqual(commitsSent(own.page.messages), 1);
        assert.strictEqual(own.page.last('reveal'), undefined);
      },
      false,
    );
  });

  test('sends the history to a page opened again while the tab first loads', async () => {
    await withView(
      log,
      [repository.root],
      async (own) => {
        const held = gate();
        stubMethod(own.view, 'sendCommits', async (original, ...args) => {
          await held.opened;
          await original(...args);
        });
        const first = own.connection.receive({ type: 'ready' });
        await waitFor(() => own.page.last('repository') !== undefined, 'refs');
        own.connection.dispose();
        const reopened = reopen(own.view);
        try {
          await waitFor(
            () => reopened.page.last('repository') !== undefined,
            'the replayed refs',
          );
          held.open();
          await Promise.all([first, reopened.ready]);
          assert.strictEqual(reopened.page.last('commits')?.total, 3);
          assert.strictEqual(reopened.page.last('error'), undefined);
        } finally {
          reopened.connection.dispose();
        }
      },
      false,
    );
  });

  test('sends nothing to a page closed while its tab first loads', async () => {
    await withView(
      log,
      [repository.root],
      async (own) => {
        const held = gate();
        stubMethod(own.view, 'sendCommits', async (original, ...args) => {
          await held.opened;
          await original(...args);
        });
        const first = own.connection.receive({ type: 'ready' });
        await waitFor(() => own.page.last('repository') !== undefined, 'refs');
        own.connection.dispose();
        const sent = own.page.messages.length;
        held.open();
        await first;
        assert.strictEqual(own.page.messages.length, sent);
        assert.strictEqual(own.page.last('commits'), undefined);
      },
      false,
    );
  });

  test('reads the working tree once at a time while a tab first loads', async () => {
    const own = await openView(log, [repository.root], false);
    const held = gate();
    let calls = 0;
    let running = 0;
    let most = 0;
    let loaded = false;
    stubMethod(own.view, 'sendWorkingTree', async (original, ...args) => {
      calls++;
      running++;
      most = Math.max(most, running);
      try {
        if (calls === 1) {
          await held.opened;
        }
        return await original(...args);
      } finally {
        running--;
      }
    });
    stubMethod(own.view, 'sendCommit', async (original, ...args) => {
      await original(...args);
      loaded = true;
    });
    let queued = false;
    stubMethod(own.view, 'queueRefresh', (original, ...args) => {
      queued ||= args[1] === undefined;
      return original(...args);
    });
    try {
      const first = own.connection.receive({ type: 'ready' });
      await waitFor(() => calls === 1, 'the working tree to be read');
      const again = own.connection.refresh();
      await waitFor(() => loaded, 'the history to load');
      await waitFor(() => queued, 'the refresh to be queued');
      await letARefreshThatSkippedTheQueueStart();
      held.open();
      await Promise.all([first, again]);
      assert.strictEqual(most, 1);
      assert.ok(calls >= 2);
    } finally {
      own.connection.dispose();
    }
  });

  suite('with its tab open', () => {
    let tool: GitTool;
    let page: FakePage;
    let connection: Connection;

    beforeEach(async () => {
      ({
        view: tool,
        page,
        connection,
      } = await openView(log, [repository.root]));
    });

    afterEach(() => connection.dispose());

    test('applies Solo and ends a refresh while refreshes keep being asked for', async () => {
      let refilling = true;
      let started = 0;
      let waiting: { from: number; most: number } | undefined;
      const heldBack = Promise.withResolvers<void>();
      const refreshing = holderOf(tool, 'refresh');
      const refresh: unknown = Reflect.get(refreshing, 'refresh');
      assert.ok(typeof refresh === 'function');
      stubMethod(tool, 'refreshOnce', async (original, ...args) => {
        started++;
        if (waiting && started - waiting.from > waiting.most) {
          refilling = false;
          heldBack.resolve();
        }
        await original(...args);
        if (refilling) {
          const queued: unknown = Reflect.apply(refresh, refreshing, [args[0]]);
          void Promise.resolve(queued).catch(() => undefined);
        }
      });
      stubMethod(tool, 'queueRefresh', (original, ...args) => {
        const [context, load, ...rest] = args;
        if (typeof load !== 'function') {
          return original(...args);
        }
        waiting = { from: started, most: 0 };
        return original(
          context,
          () => {
            waiting = undefined;
            return Reflect.apply(load, undefined, []);
          },
          ...rest,
        );
      });
      const looping = connection.refresh();
      try {
        await waitFor(() => started >= 1, 'the refresh loop to start');
        page.clear();
        const solo = connection.receive({
          type: 'setSolo',
          root: repository.root,
          solo: true,
        });
        await Promise.race([solo, heldBack.promise]);
        assert.ok(refilling, 'Solo waited for refreshes asked for after it');
        await solo;
        assert.strictEqual(page.last('applyingSolo')?.running, false);

        waiting = { from: started, most: 2 };
        await Promise.race([connection.refresh(), heldBack.promise]);
        assert.ok(
          refilling,
          'a refresh waited for refreshes asked for after it',
        );
        waiting = undefined;
      } finally {
        refilling = false;
        await looping;
        await connection.receive({
          type: 'setSolo',
          root: repository.root,
          solo: false,
        });
      }
    });

    test('refreshes once more for a page that asks while a refresh runs', async () => {
      const held = gate();
      let calls = 0;
      stubMethod(tool, 'refreshOnce', async (original, ...args) => {
        calls++;
        if (calls === 1) {
          await held.opened;
        }
        await original(...args);
      });
      let queued = 0;
      stubMethod(tool, 'queueRefresh', (original, ...args) => {
        queued += args[1] === undefined ? 1 : 0;
        return original(...args);
      });
      const { page: newer, connection: newerConnection } = attach(tool);
      try {
        page.clear();
        const first = connection.refresh();
        await waitFor(() => calls === 1, 'the first refresh to start');
        const second = newerConnection.refresh();
        const third = connection.refresh();
        await waitFor(() => queued === 3, 'the queued refreshes to join');
        held.open();
        await Promise.all([first, second, third]);
        assert.strictEqual(calls, 2);
        assert.strictEqual(workingTreesSent(page.messages), 2);
        assert.strictEqual(workingTreesSent(newer.messages), 1);
      } finally {
        newerConnection.dispose();
      }
    });

    test('sends a history reloaded while the page was opened again', async () => {
      const held = gate();
      let entered = false;
      stubMethod(tool, 'sendShownHistory', async (original, ...args) => {
        entered = true;
        await held.opened;
        await original(...args);
      });
      await repository.git('branch', 'while-closed', fixture.b);
      let reopened: ReturnType<typeof reopen> | undefined;
      try {
        const reloading = connection.refresh();
        await waitFor(() => entered, 'the reload to start sending history');
        connection.dispose();
        reopened = reopen(tool);
        await waitFor(
          () => reopened?.page.last('commits') !== undefined,
          'the replayed history',
        );
        held.open();
        await Promise.all([reloading, reopened.ready]);
        assert.strictEqual(commitsSent(reopened.page.messages), 2);
      } finally {
        held.open();
        reopened?.connection.dispose();
        await repository.git('branch', '-D', 'while-closed');
      }
    });

    test('sends a refresh asked for by both the page and the one it was loaded again from once', async () => {
      const held = gate();
      let calls = 0;
      stubMethod(tool, 'refreshOnce', async (original, ...args) => {
        calls++;
        if (calls === 1) {
          await held.opened;
        }
        await original(...args);
      });
      let queued = 0;
      stubMethod(tool, 'queueRefresh', (original, ...args) => {
        queued += args[1] === undefined ? 1 : 0;
        return original(...args);
      });
      const running = connection.refresh();
      const asked = connection.refresh();
      connection.dispose();
      const reopened = reopen(tool);
      try {
        await waitFor(() => queued === 3, 'the reloaded page to ask');
        reopened.page.clear();
        held.open();
        await Promise.all([running, asked, reopened.ready]);
        assert.strictEqual(calls, 2);
        assert.strictEqual(workingTreesSent(reopened.page.messages), 2);
      } finally {
        reopened.connection.dispose();
      }
    });

    test('ends the fetch on a page opened again while it ran', async () => {
      const held = gate();
      stubMethod(tool, 'fetchRemotes', async () => {
        await held.opened;
        return { failed: false, changed: false };
      });
      {
        const fetching = connection.receive({
          type: 'fetch',
          root: repository.root,
        });
        await waitFor(
          () => page.last('fetching')?.running === true,
          'the fetch to start',
        );
        connection.dispose();
        const reopened = reopen(tool);
        try {
          await waitFor(
            () => reopened.page.last('fetching')?.running === true,
            'the replayed fetch',
          );
          held.open();
          await Promise.all([fetching, reopened.ready]);
          assert.strictEqual(reopened.page.last('fetching')?.running, false);
        } finally {
          reopened.connection.dispose();
        }
      }
    });

    test('runs the refreshes asked for during one that fails', async () => {
      const held = gate();
      let calls = 0;
      stubMethod(tool, 'refreshOnce', async (original, ...args) => {
        calls++;
        if (calls === 1) {
          await held.opened;
          throw new Error('refresh failed');
        }
        await original(...args);
      });
      let queuedCount = 0;
      stubMethod(tool, 'queueRefresh', (original, ...args) => {
        queuedCount += args[1] === undefined ? 1 : 0;
        return original(...args);
      });
      const { page: newer, connection: newerConnection } = attach(tool);
      try {
        const failing = connection.refresh();
        await waitFor(() => calls === 1, 'the failing refresh to start');
        const queued = newerConnection.refresh();
        await waitFor(() => queuedCount === 2, 'the second refresh to queue');
        held.open();
        await Promise.all([failing, queued]);
        assert.strictEqual(calls, 2);
        assert.ok(newer.last('workingTree'));
        assert.match(
          plainOf(page.last('error')?.message ?? ''),
          /refresh failed/,
        );
        takeErrorsLogged(
          logged,
          /^Refreshing the tab failed$/,
          /^refresh failed$/,
        );
      } finally {
        newerConnection.dispose();
      }
    });

    test('takes back the error of a failed refresh once a refresh succeeds', async () => {
      let failing = true;
      stubMethod(tool, 'refreshOnce', async (original, ...args) => {
        if (failing) {
          failing = false;
          throw new Error('refresh failed');
        }
        await original(...args);
      });
      await connection.refresh();
      const failed = page.last('error')?.message;
      assert.match(plainOf(failed ?? ''), /refresh failed/);
      assert.strictEqual(page.last('clearError'), undefined);
      await connection.refresh();
      assert.strictEqual(page.last('clearError')?.message, failed);
      page.clear();
      await connection.refresh();
      assert.strictEqual(page.last('clearError'), undefined);
      takeErrorsLogged(
        logged,
        /^Refreshing the tab failed$/,
        /^refresh failed$/,
      );
    });

    test('refreshes again only once the history is read, though the working tree failed to be', async () => {
      const held = gate();
      let failing = true;
      let running = 0;
      let most = 0;
      stubMethod(tool, 'sendWorkingTree', async (original, ...args) => {
        if (failing) {
          failing = false;
          throw new Error('working tree failed');
        }
        return original(...args);
      });
      stubMethod(tool, 'refreshHistory', async (original, ...args) => {
        running++;
        most = Math.max(most, running);
        try {
          await held.opened;
          await original(...args);
        } finally {
          running--;
        }
      });
      const failed = connection.refresh();
      const queued = connection.refresh();
      await waitFor(() => running > 0, 'the history to be read');
      await letARefreshThatSkippedTheQueueStart();
      held.open();
      await Promise.all([failed, queued]);
      assert.strictEqual(most, 1);
      assert.match(
        plainOf(page.last('error')?.message ?? ''),
        /working tree failed/,
      );
      takeErrorsLogged(
        logged,
        /^Refreshing the tab failed$/,
        /^working tree failed$/,
      );
    });

    test('keeps the order refreshes were asked in even when checking .git for the first finishes slowly', async () => {
      const slowDotGit = gate();
      const firstStat = gate();
      const { lstat } = fsPromises;
      const dotGit = path.join(repository.root, '.git');
      let stats = 0;
      replaceBuiltin(
        fsPromises,
        'lstat',
        async (...args: Parameters<typeof lstat>) => {
          if (String(args[0]) === dotGit) {
            stats++;
            if (stats === 1) {
              firstStat.open();
              await slowDotGit.opened;
            }
          }
          return lstat(...args);
        },
      );
      let entered = 0;
      stubMethod(tool, 'refreshOnce', async (original, ...args) => {
        entered++;
        await original(...args);
      });
      let calls = 0;
      stubMethod(tool, 'sendWorkingTree', async (original, ...args) => {
        calls++;
        if (calls === 1) {
          throw new Error('refresh failed');
        }
        return original(...args);
      });
      const { page: newer, connection: newerConnection } = attach(tool);
      try {
        const failing = connection.refresh();
        const queued = newerConnection.refresh();
        await firstStat.opened;
        assert.strictEqual(entered, 1);
        await letARefreshThatSkippedTheQueueStart();
        slowDotGit.open();
        await Promise.all([failing, queued]);
        assert.strictEqual(entered, 2);
        assert.strictEqual(calls, 2);
        assert.ok(newer.last('workingTree'));
        assert.strictEqual(newer.last('error'), undefined);
        assert.match(
          plainOf(page.last('error')?.message ?? ''),
          /refresh failed/,
        );
        takeErrorsLogged(
          logged,
          /^Refreshing the tab failed$/,
          /^refresh failed$/,
        );
      } finally {
        slowDotGit.open();
        replaceBuiltin(fsPromises, 'lstat', lstat);
        newerConnection.dispose();
      }
    });
  });

  test('checks .git again when a load queued behind a refresh starts', async () => {
    const nestedFolder = tempFolder('git-queued-load-dotgit');
    try {
      const parent = await tempRepository(path.join(nestedFolder, 'parent'));
      await parent.commit('parent commit', { 'parent.txt': 'p\n' });
      const child = await tempRepository(path.join(parent.root, 'sub'));
      await child.commit('child commit', { 'child.txt': 'c\n' });
      await withView(log, [child.root], async (own) => {
        const held = gate();
        let started = 0;
        let queuedLoads = 0;
        let commitsLoaded = 0;
        stubMethod(own.view, 'loadWorktrees', () => Promise.resolve());
        stubMethod(own.view, 'refreshOnce', async (original, ...args) => {
          started++;
          if (started === 1) {
            await held.opened;
            return;
          }
          await original(...args);
        });
        stubMethod(own.view, 'queueRefresh', (original, ...args) => {
          if (typeof args[1] === 'function') {
            queuedLoads++;
          }
          return original(...args);
        });
        stubMethod(own.view, 'sendCommits', async (original, ...args) => {
          commitsLoaded++;
          await original(...args);
        });
        own.page.clear();
        const first = own.connection.refresh();
        await waitFor(() => started === 1, 'the refresh to start');
        const solo = own.connection.receive({
          type: 'setSolo',
          root: child.root,
          solo: true,
        });
        await waitFor(() => queuedLoads === 1, 'Solo to queue behind refresh');
        fs.rmSync(path.join(child.root, '.git'), {
          recursive: true,
          force: true,
        });
        held.open();
        await Promise.all([first, solo]);
        assert.strictEqual(commitsLoaded, 0);
        assert.match(
          plainOf(own.page.last('error')?.message ?? ''),
          /is not a git repository/,
        );
      });
    } finally {
      removeFolder(nestedFolder);
    }
  });
});
