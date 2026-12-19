import * as assert from 'node:assert';
import { afterAll, beforeAll, suite, test, vi } from 'vitest';
import { Graph } from '../../../../../tools/git/main/graph';
import { replaceBuiltin } from '../../../../helpers/builtins';
import type { TempRepository } from '../../../../helpers/repositories';
import { waitFor } from '../../../../helpers/fixtures';
import { recordingLog, failOnErrorsLogged } from '../../../../helpers/stub';
import {
  closeViews,
  gate,
  stubMethod,
  tabOf,
  withView,
} from '../../../../helpers/harness';
import {
  viewRepositories,
  type ViewRepositories,
} from '../../../../helpers/gitFixtures';
import { commitsSent } from '../../../../helpers/fakePage';
import { removeFolder } from '../../../../helpers/tempFolders';

suite('Git tool reading the history', () => {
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

  test('reads the history again when the settings change by hand only once they show other commits, as reading it takes seconds in large repositories', async () => {
    await withView(log, [repository.root], async (view) => {
      const childProcess = process.getBuiltinModule('node:child_process');
      const { spawn } = childProcess;
      let reads = 0;
      replaceBuiltin(
        childProcess,
        'spawn',
        (command: string, args: readonly string[], options: object) => {
          if (args.includes('rev-list') && args.includes('--parents')) {
            reads++;
          }
          return spawn(command, args, options);
        },
      );
      try {
        const reload = async () => {
          view.view.reloadSettings();
          view.page.clear();
          await view.connection.receive({ type: 'ready' });
        };
        await reload();
        await view.settings.setIn('git', 'collapseMerges', false);
        await reload();
        assert.strictEqual(reads, 0);
        assert.notStrictEqual(
          view.page.last('commits')?.graph[0]?.merge,
          'collapsed',
        );
        await view.settings.setIn('git', 'solo', true);
        await reload();
        assert.strictEqual(reads, 1);
      } finally {
        replaceBuiltin(childProcess, 'spawn', spawn);
        await view.settings.setIn('git', 'collapseMerges', true);
        await view.settings.setIn('git', 'solo', false);
      }
    });
  });

  test('expands every merge once collapsing them is turned off by hand, also one expanded before', async () => {
    await withView(log, [repository.root], async (view) => {
      await view.connection.receive({
        type: 'toggleMerge',
        root: repository.root,
        hash: fixture.merge,
      });
      assert.notStrictEqual(
        view.page.last('commits')?.graph[0]?.merge,
        'collapsed',
      );
      view.view.reloadSettings();
      view.page.clear();
      await view.connection.receive({ type: 'ready' });
      assert.notStrictEqual(
        view.page.last('commits')?.graph[0]?.merge,
        'collapsed',
      );
      await view.settings.setIn('git', 'collapseMerges', false);
      view.view.reloadSettings();
      view.page.clear();
      await view.connection.receive({ type: 'ready' });
      assert.notStrictEqual(
        view.page.last('commits')?.graph[0]?.merge,
        'collapsed',
      );
    });
  });

  test('shows the first rows of a long history while the whole of it is read, waiting for it to show a commit further down, as reading it whole takes seconds in large repositories', async () => {
    const held = gate();
    await withView(
      log,
      [repository.root],
      async (view) => {
        stubMethod(view.view, 'listRecentHistory', (original, ...args) =>
          original(...args.slice(0, 4), 2),
        );
        stubMethod(view.view, 'listFullHistory', async (original, ...args) => {
          await held.opened;
          return original(...args);
        });
        const ready = view.connection.receive({ type: 'ready' });
        await waitFor(
          () => view.page.last('commits') !== undefined,
          'the first rows',
        );
        const first = view.page.last('commits');
        assert.deepStrictEqual(
          first?.commits.map((commit) => commit.hash),
          [fixture.merge, fixture.b],
        );
        assert.strictEqual(first.total, 2);
        assert.strictEqual(first.graph[0]?.hidden, undefined);
        const selecting = view.connection.receive({
          type: 'selectCommit',
          root: repository.root,
          hash: fixture.a,
        });
        await new Promise((resolve) => setTimeout(resolve, 50));
        held.open();
        await Promise.all([ready, selecting]);
        const whole = view.page.last('commits');
        assert.strictEqual(whole?.total, 3);
        assert.strictEqual(whole.graph[0]?.hidden, 2);
        assert.strictEqual(view.page.last('files')?.hash, fixture.a);
        assert.strictEqual(view.page.last('error'), undefined);
      },
      false,
    );
  });

  test('shows no first rows apart from the whole history when the first commits read are all of it', async () => {
    const held = gate();
    await withView(
      log,
      [repository.root],
      async (view) => {
        const recent = gate();
        stubMethod(
          view.view,
          'listRecentHistory',
          async (original, ...args) => {
            const listed = await original(...args);
            recent.open();
            return listed;
          },
        );
        stubMethod(view.view, 'listFullHistory', async (original, ...args) => {
          await held.opened;
          return original(...args);
        });
        const ready = view.connection.receive({ type: 'ready' });
        await recent.opened;
        await new Promise((resolve) => setTimeout(resolve, 50));
        assert.strictEqual(view.page.last('commits'), undefined);
        held.open();
        await ready;
        assert.strictEqual(commitsSent(view.page.messages), 1);
      },
      false,
    );
  });

  test('reads no first rows apart from the whole history of a repository without a commit-graph, as git would sort the whole history to find its newest commits', async () => {
    await withView(
      log,
      [other],
      async (view) => {
        let recentReads = 0;
        stubMethod(view.view, 'listRecentHistory', (original, ...args) => {
          recentReads++;
          return original(...args);
        });
        await view.connection.receive({ type: 'ready' });
        assert.strictEqual(view.page.last('commits')?.total, 1);
        assert.strictEqual(recentReads, 0);
      },
      false,
    );
  });

  test('waits for an in-flight settings history refresh on ready without clobbering it from stale loadCommits', async () => {
    await withView(log, [repository.root], async (view) => {
      assert.strictEqual(
        view.page.last('commits')?.graph[0]?.merge,
        'collapsed',
      );
      const staleGeneration = view.page.last('commits')?.generation;
      assert.ok(staleGeneration !== undefined);
      const firstWalkStarted = gate();
      const firstWalkHeld = gate();
      const originalWalkTo: unknown = Object.getOwnPropertyDescriptor(
        Graph.prototype,
        'walkTo',
      )?.value;
      assert.ok(typeof originalWalkTo === 'function');
      let finiteWalks = 0;
      const walkSpy = vi
        .spyOn(Graph.prototype, 'walkTo')
        .mockImplementation(async function (
          this: Graph,
          row: number,
          shown: () => boolean,
          sliceTime?: number,
        ) {
          if (Number.isFinite(row)) {
            finiteWalks++;
            if (finiteWalks === 1) {
              firstWalkStarted.open();
              await firstWalkHeld.opened;
            }
          }
          await Promise.resolve(
            Reflect.apply(originalWalkTo, this, [row, shown, sliceTime]),
          );
        });
      const finishEntered = gate();
      stubMethod(view.view, 'finishShownHistory', (original, ...args) => {
        finishEntered.open();
        return original(...args);
      });
      try {
        const setting = view.settings.setIn('git', 'collapseMerges', false);
        view.view.reloadSettings();
        await setting;
        await firstWalkStarted.opened;
        view.page.clear();

        await view.connection.receive({
          type: 'loadCommits',
          root: repository.root,
          generation: staleGeneration,
          start: 0,
          count: 10,
        });
        assert.strictEqual(finiteWalks, 1);

        let readyDone = false;
        const ready = view.connection.receive({ type: 'ready' }).then(() => {
          readyDone = true;
        });
        await finishEntered.opened;
        assert.strictEqual(readyDone, false);

        firstWalkHeld.open();
        await ready;
        assert.strictEqual(finiteWalks, 1);
        assert.notStrictEqual(
          view.page.last('commits')?.graph[0]?.merge,
          'collapsed',
        );
      } finally {
        firstWalkHeld.open();
        walkSpy.mockRestore();
        await view.settings.setIn('git', 'collapseMerges', true);
      }
    });
  });

  test('lays out a stale tab on bookmark updates and invalidates an in-flight history refresh when settings change while hidden', async () => {
    await withView(log, [repository.root, other], async (view) => {
      assert.strictEqual(
        view.page.last('commits')?.graph[0]?.merge,
        'collapsed',
      );
      const otherTab = tabOf(view.page, other);
      const repoTab = tabOf(view.page, repository.root);
      const firstWalkStarted = gate();
      const firstWalkHeld = gate();
      const originalWalkTo: unknown = Object.getOwnPropertyDescriptor(
        Graph.prototype,
        'walkTo',
      )?.value;
      assert.ok(typeof originalWalkTo === 'function');
      let holdingNext = false;
      const walkSpy = vi
        .spyOn(Graph.prototype, 'walkTo')
        .mockImplementation(async function (
          this: Graph,
          row: number,
          shown: () => boolean,
          sliceTime?: number,
        ) {
          if (holdingNext && Number.isFinite(row)) {
            holdingNext = false;
            firstWalkStarted.open();
            await firstWalkHeld.opened;
          }
          await Promise.resolve(
            Reflect.apply(originalWalkTo, this, [row, shown, sliceTime]),
          );
        });
      try {
        holdingNext = true;
        await view.settings.setIn('git', 'collapseMerges', false);
        await firstWalkStarted.opened;
        await view.connection.receive({ type: 'selectTab', tab: otherTab });
        await view.settings.setIn('git', 'collapseMerges', true);
        firstWalkHeld.open();
        await view.view.idle();
        view.page.clear();
        await view.connection.receive({ type: 'selectTab', tab: repoTab });
        const commitsMessages = view.page.messages.filter(
          (message) => message.type === 'commits',
        );
        assert.ok(commitsMessages.length > 0);
        for (const message of commitsMessages) {
          assert.strictEqual(message.graph[0]?.merge, 'collapsed');
        }

        await view.connection.receive({ type: 'selectTab', tab: otherTab });
        await view.settings.setIn('git', 'collapseMerges', false);
        const refsHeld = gate();
        const refsEntered = gate();
        let holdRefs = true;
        stubMethod(view.view, 'refsOf', async (original, ...args) => {
          if (holdRefs) {
            holdRefs = false;
            refsEntered.open();
            await refsHeld.opened;
          }
          return original(...args);
        });
        const switching = view.connection.receive({
          type: 'selectTab',
          tab: repoTab,
        });
        try {
          await refsEntered.opened;
          await view.connection.receive({
            type: 'setBookmarks',
            root: repository.root,
            bookmarks: [{ kind: 'commit', name: fixture.b }],
          });
        } finally {
          refsHeld.open();
        }
        await switching;
        assert.notStrictEqual(
          view.page.last('commits')?.graph[0]?.merge,
          'collapsed',
        );
      } finally {
        firstWalkHeld.open();
        walkSpy.mockRestore();
        await view.settings.setIn('git', 'collapseMerges', true);
      }
    });
  });
});
