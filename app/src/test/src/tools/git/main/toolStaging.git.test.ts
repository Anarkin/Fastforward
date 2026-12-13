import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { recordingLog, failOnErrorsLogged } from '../../../../helpers/stub';
import {
  closeViews,
  gate,
  stubMethod,
  withView,
} from '../../../../helpers/harness';
import { waitFor } from '../../../../helpers/fixtures';
import { FakeHost } from '../../../../helpers/fakeHost';
import { withNotices } from '../../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Git tool staged and unstaged changes', () => {
  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);
  let folder: string;
  let repository: TempRepository;

  beforeAll(async () => {
    folder = tempFolder('staging');
    repository = await tempRepository(path.join(folder, 'app'));
    await repository.commit('a', { 'both.txt': 'one\n' });
  });

  beforeEach(async () => {
    fs.writeFileSync(path.join(repository.root, 'both.txt'), 'two\n');
    await repository.git('add', 'both.txt');
    fs.writeFileSync(path.join(repository.root, 'both.txt'), 'three\n');
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('shows all the changes since HEAD first, and the staged and unstaged ones apart, each side read from where it is kept', async () => {
    await withView(log, [repository.root], async (view) => {
      const root = repository.root;
      assert.strictEqual(view.page.last('workingTree')?.files, 1);
      await view.connection.receive({
        type: 'selectCommit',
        root,
        hash: workingTreeHash,
      });
      const files = view.page.last('files');
      assert.deepStrictEqual(
        [
          files?.all?.map((file) => file.path),
          files?.staged?.map((file) => file.path),
          files?.files.map((file) => file.path),
        ],
        [['both.txt'], ['both.txt'], ['both.txt']],
      );
      const all = view.page.last('diff');
      assert.ok(all);
      assert.strictEqual(all.area, undefined);
      assert.match(all.patch, /^-one$/m);
      assert.match(all.patch, /^\+three$/m);
      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: undefined,
        area: 'staged',
      });
      const staged = view.page.last('diff');
      assert.strictEqual(staged?.area, 'staged');
      assert.match(staged.patch, /^\+two$/m);
      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: 'both.txt',
        area: 'staged',
      });
      const blob = /^index [0-9a-f]+\.\.([0-9a-f]+)/m.exec(
        view.page.last('diff')?.patch ?? '',
      )?.[1];
      assert.ok(blob);
      await view.connection.receive({
        type: 'loadTexts',
        root,
        hash: workingTreeHash,
        diff: 0,
        texts: [{ path: 'both.txt', side: 'new', blob }],
      });
      assert.strictEqual(view.page.last('texts')?.texts[0]?.text, 'two\n');
      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: 'both.txt',
        area: 'unstaged',
      });
      const unstaged = view.page.last('diff');
      assert.deepStrictEqual(
        [unstaged?.path, unstaged?.area],
        ['both.txt', 'unstaged'],
      );
      assert.match(unstaged?.patch ?? '', /^-two$/m);
      assert.match(unstaged?.patch ?? '', /^\+three$/m);
      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: undefined,
      });
      const again = view.page.last('diff');
      assert.ok(again);
      assert.strictEqual(again.area, undefined);
      assert.doesNotMatch(again.patch, /two/);
      assert.match(again.patch, /^\+three$/m);
    });
  });

  test('starts with all the changes while nothing is staged too', async () => {
    await repository.git('restore', '--staged', 'both.txt');
    await withView(log, [repository.root], async (view) => {
      await view.connection.receive({
        type: 'selectCommit',
        root: repository.root,
        hash: workingTreeHash,
      });
      assert.deepStrictEqual(view.page.last('files')?.staged, []);
      const diff = view.page.last('diff');
      assert.ok(diff);
      assert.strictEqual(diff.area, undefined);
      assert.match(diff.patch, /^\+three$/m);
    });
  });

  test('stages and unstages files, folders, renames, and all changes, advancing selection in the same area', async () => {
    const dir = tempFolder('staging-ops');
    try {
      const repo = await tempRepository(path.join(dir, 'repo'));
      await repo.commit('initial', {
        'a.txt': 'a1\n',
        'b.txt': 'b1\n',
        'old.txt': 'line1\nline2\nline3\nline4\n',
      });
      fs.writeFileSync(path.join(repo.root, 'a.txt'), 'a2\n');
      fs.writeFileSync(path.join(repo.root, 'b.txt'), 'b2\n');
      fs.rmSync(path.join(repo.root, 'old.txt'));
      fs.writeFileSync(
        path.join(repo.root, 'new.txt'),
        'line1\nline2\nline3\nline4\n',
      );
      await repo.git('add', '-A', 'old.txt', 'new.txt');

      await withView(log, [repo.root], async (view) => {
        await view.connection.receive({
          type: 'selectCommit',
          root: repo.root,
          hash: workingTreeHash,
        });
        await view.connection.receive({
          type: 'selectFile',
          root: repo.root,
          hash: workingTreeHash,
          path: 'a.txt',
          area: 'unstaged',
        });

        await view.connection.receive({
          type: 'stage',
          root: repo.root,
          paths: ['a.txt'],
        });
        assert.deepStrictEqual(view.page.last('fileSelected'), {
          type: 'fileSelected',
          hash: workingTreeHash,
          path: 'b.txt',
          area: 'unstaged',
        });
        assert.strictEqual(view.page.last('diff')?.path, 'b.txt');
        assert.deepStrictEqual(
          view.page.last('files')?.files.map((file) => file.path),
          ['b.txt'],
        );

        await view.connection.receive({
          type: 'stage',
          root: repo.root,
          paths: ['b.txt'],
        });
        assert.deepStrictEqual(view.page.last('fileSelected'), {
          type: 'fileSelected',
          hash: workingTreeHash,
          path: undefined,
          area: 'unstaged',
        });
        assert.deepStrictEqual(view.page.last('files')?.files, []);

        await view.connection.receive({
          type: 'unstage',
          root: repo.root,
          paths: ['new.txt'],
        });
        assert.deepStrictEqual(
          view.page.last('files')?.staged?.map((file) => file.path),
          ['a.txt', 'b.txt'],
        );

        await view.connection.receive({
          type: 'unstage',
          root: repo.root,
        });
        assert.deepStrictEqual(view.page.last('files')?.staged, []);
      });
    } finally {
      removeFolder(dir);
    }
  });

  test('stages and unstages selected lines, keeping selection while changes remain and refusing stale blobs', async () => {
    const dir = tempFolder('staging-lines');
    try {
      const repo = await tempRepository(path.join(dir, 'repo'));
      await repo.commit('initial', { 'lines.txt': 'one\ntwo\nthree\nfour\n' });
      fs.writeFileSync(
        path.join(repo.root, 'lines.txt'),
        'one\nTWO\nTHREE\nfour\n',
      );

      await withView(log, [repo.root], async (view) => {
        await view.connection.receive({
          type: 'selectCommit',
          root: repo.root,
          hash: workingTreeHash,
        });
        await view.connection.receive({
          type: 'selectFile',
          root: repo.root,
          hash: workingTreeHash,
          path: 'lines.txt',
          area: 'unstaged',
        });
        const initialPatch = view.page.last('diff')?.patch ?? '';
        const blobs = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/m.exec(initialPatch);
        assert.ok(blobs);

        await view.connection.receive({
          type: 'stageLines',
          root: repo.root,
          path: 'lines.txt',
          area: 'unstaged',
          removed: [2],
          added: [2],
          oldBlob: blobs[1],
          newBlob: blobs[2],
        });
        assert.strictEqual(view.page.last('fileSelected'), undefined);
        assert.strictEqual(view.page.last('diff')?.path, 'lines.txt');
        assert.match(view.page.last('diff')?.patch ?? '', /^-three$/m);
        assert.doesNotMatch(view.page.last('diff')?.patch ?? '', /^-two$/m);

        await withNotices(view.page, 'info', async (notices) => {
          await view.connection.receive({
            type: 'stageLines',
            root: repo.root,
            path: 'lines.txt',
            area: 'unstaged',
            removed: [3],
            added: [3],
            oldBlob: blobs[1],
            newBlob: blobs[2],
          });
          assert.strictEqual(notices.length, 1);
        });

        await withNotices(view.page, 'info', async (notices) => {
          await view.connection.receive({
            type: 'stageLines',
            root: repo.root,
            path: 'lines.txt',
            area: 'unstaged',
            removed: [1],
            added: [],
          });
          assert.strictEqual(notices.length, 1);
        });
      });
    } finally {
      removeFolder(dir);
    }
  });

  test('discards files, folders, lines, unstaged, and all changes via GitTool, trashing untracked files and advancing selection', async () => {
    const dir = tempFolder('staging-discard');
    try {
      const repo = await tempRepository(path.join(dir, 'repo'));
      await repo.git('config', 'core.autocrlf', 'false');
      await repo.commit('initial', {
        'a.txt': 'one\ntwo\nthree\n',
        'b.txt': 'b1\n',
        's.txt': 's1\n',
      });
      fs.writeFileSync(path.join(repo.root, 'a.txt'), 'one\nTWO\nTHREE\n');
      fs.writeFileSync(path.join(repo.root, 'b.txt'), 'b2\n');
      fs.writeFileSync(path.join(repo.root, 's.txt'), 's2\n');
      await repo.git('add', 's.txt');
      fs.writeFileSync(path.join(repo.root, 'u.txt'), 'untracked\n');

      const host = new FakeHost();
      await withView(
        log,
        [repo.root],
        async (view) => {
          await view.connection.receive({
            type: 'selectCommit',
            root: repo.root,
            hash: workingTreeHash,
          });
          await view.connection.receive({
            type: 'selectFile',
            root: repo.root,
            hash: workingTreeHash,
            path: 'a.txt',
            area: 'unstaged',
          });
          const initialPatch = view.page.last('diff')?.patch ?? '';
          const blobs = /^index ([0-9a-f]+)\.\.([0-9a-f]+)/m.exec(initialPatch);
          assert.ok(blobs);

          await view.connection.receive({
            type: 'discardLines',
            root: repo.root,
            path: 'a.txt',
            removed: [2],
            added: [2],
            oldBlob: blobs[1],
            newBlob: blobs[2],
          });
          assert.strictEqual(
            fs.readFileSync(path.join(repo.root, 'a.txt'), 'utf8'),
            'one\ntwo\nTHREE\n',
          );

          await withNotices(view.page, 'info', async (notices) => {
            await view.connection.receive({
              type: 'discardLines',
              root: repo.root,
              path: 'a.txt',
              removed: [3],
              added: [3],
              oldBlob: blobs[1],
              newBlob: blobs[2],
            });
            assert.strictEqual(notices.length, 1);
          });

          await view.connection.receive({
            type: 'discard',
            root: repo.root,
            paths: ['a.txt'],
          });
          assert.deepStrictEqual(view.page.last('fileSelected'), {
            type: 'fileSelected',
            hash: workingTreeHash,
            path: 'b.txt',
            area: 'unstaged',
          });

          await view.connection.receive({
            type: 'discard',
            root: repo.root,
            scope: 'unstaged',
          });
          assert.deepStrictEqual(view.page.last('files')?.files, []);
          assert.deepStrictEqual(
            view.page.last('files')?.staged?.map((file) => file.path),
            ['s.txt'],
          );
          assert.deepStrictEqual(host.trashed, [path.join(repo.root, 'u.txt')]);

          await view.connection.receive({
            type: 'discard',
            root: repo.root,
            scope: 'all',
          });
          assert.deepStrictEqual(view.page.last('files')?.staged, []);
          assert.strictEqual(view.page.last('workingTree')?.files, 0);
        },
        {},
        host,
      );
    } finally {
      removeFolder(dir);
    }
  });

  test('refreshes the working-tree all-files tree when staging an untracked file or deletion, even while an earlier refresh is in flight', async () => {
    const dir = tempFolder('staging-tree');
    try {
      const repo = await tempRepository(path.join(dir, 'repo'));
      await repo.commit('initial', { 'kept.txt': 'k\n', 'gone.txt': 'g\n' });

      await withView(log, [repo.root], async (view) => {
        await view.connection.receive({
          type: 'selectCommit',
          root: repo.root,
          hash: workingTreeHash,
        });
        await view.connection.receive({
          type: 'loadTree',
          root: repo.root,
          hash: workingTreeHash,
        });
        assert.deepStrictEqual(view.page.last('tree')?.paths, [
          'gone.txt',
          'kept.txt',
        ]);

        fs.writeFileSync(path.join(repo.root, 'fresh.txt'), 'new\n');
        fs.rmSync(path.join(repo.root, 'gone.txt'));

        const stageEnqueued = gate();
        let treeSends = 0;
        let queued = false;
        stubMethod(
          view.view,
          'refreshWorkingTreeWith',
          (original, ...refreshArgs) => {
            const promise = original(...refreshArgs);
            queued = true;
            stageEnqueued.open();
            return promise;
          },
        );
        stubMethod(view.view, 'sendTree', async (original, ...treeArgs) => {
          treeSends++;
          if (treeSends === 1) {
            await original(...treeArgs);
            const [context] = treeArgs;
            assert.ok(
              typeof context === 'object' &&
                context !== null &&
                'tab' in context &&
                typeof context.tab === 'object' &&
                context.tab !== null &&
                'indexPaths' in context.tab &&
                Array.isArray(context.tab.indexPaths),
            );
            const stale: readonly string[] = [...context.tab.indexPaths];
            await stageEnqueued.opened;
            Reflect.set(context.tab, 'indexPaths', stale);
            return;
          }
          await original(...treeArgs);
        });

        const inFlight = view.connection.receive({
          type: 'refresh',
          root: repo.root,
        });
        await waitFor(() => treeSends === 1, 'first refresh reached sendTree');
        const stagedWhileRefreshing = view.connection.receive({
          type: 'stage',
          root: repo.root,
          paths: ['fresh.txt', 'gone.txt'],
        });
        await waitFor(() => queued, 'stage enqueued refreshWorkingTreeWith');
        await Promise.all([inFlight, stagedWhileRefreshing]);

        assert.deepStrictEqual(view.page.last('tree')?.paths, [
          'fresh.txt',
          'kept.txt',
        ]);
      });
    } finally {
      removeFolder(dir);
    }
  });
});
