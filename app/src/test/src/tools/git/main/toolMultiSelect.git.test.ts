import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { failOnErrorsLogged, recordingLog } from '../../../../helpers/stub';
import { closeViews, withView } from '../../../../helpers/harness';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Git tool multi-file selection and bulk staging', () => {
  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);
  let folder: string;
  let repository: TempRepository;
  let secondCommit: string;

  beforeAll(async () => {
    folder = tempFolder('multi-select');
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('initial', {
      'src/a.txt': 'a1\n',
      'src/b.txt': 'b1\n',
      'src/c.txt': 'c1\n',
      'other.txt': 'o1\n',
    });
    await repository.commit('update three', {
      'src/a.txt': 'a2\n',
      'src/b.txt': 'b2\n',
      'other.txt': 'o2\n',
    });
    [secondCommit] = await repository.resolve('HEAD');
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('diffs only the selected subset of files in working tree and commits, including untracked files, and updates selection cleanly after staging', async () => {
    fs.writeFileSync(path.join(repository.root, 'src/a.txt'), 'a3\n');
    fs.writeFileSync(path.join(repository.root, 'src/b.txt'), 'b3\n');
    fs.writeFileSync(path.join(repository.root, 'src/c.txt'), 'c3\n');
    fs.writeFileSync(path.join(repository.root, 'src/new.txt'), 'brand new\n');
    fs.writeFileSync(path.join(repository.root, 'other.txt'), 'o3\n');

    await withView(log, [repository.root], async (view) => {
      const { root } = repository;
      await view.connection.receive({
        type: 'selectCommit',
        root,
        hash: workingTreeHash,
      });

      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: undefined,
        paths: ['src/a.txt', 'src/new.txt'],
        area: 'unstaged',
      });
      const subset = view.page.last('diff');
      assert.ok(subset);
      assert.strictEqual(subset.path, undefined);
      assert.deepStrictEqual(subset.paths, ['src/a.txt', 'src/new.txt']);
      assert.strictEqual(subset.area, 'unstaged');
      assert.match(subset.patch, /\+a3/);
      assert.match(subset.patch, /\+brand new/);
      assert.doesNotMatch(subset.patch, /\+b3/);
      assert.doesNotMatch(subset.patch, /\+o3/);

      await view.connection.receive({
        type: 'stage',
        root,
        paths: ['src/a.txt'],
      });
      const narrowed = view.page.last('fileSelected');
      assert.deepStrictEqual(narrowed, {
        type: 'fileSelected',
        hash: workingTreeHash,
        path: 'src/new.txt',
        area: 'unstaged',
      });

      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: undefined,
        paths: ['src/b.txt', 'src/c.txt'],
        area: 'unstaged',
      });
      await view.connection.receive({
        type: 'stage',
        root,
        paths: ['src/b.txt', 'src/c.txt'],
      });
      const advanced = view.page.last('fileSelected');
      assert.strictEqual(advanced?.area, 'unstaged');
      assert.strictEqual(advanced?.paths, undefined);
      assert.ok(
        advanced?.path === 'src/new.txt' || advanced?.path === 'other.txt',
      );

      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: undefined,
        paths: ['src/a.txt', 'src/b.txt'],
        area: 'staged',
      });
      const stagedSubset = view.page.last('diff');
      assert.ok(stagedSubset);
      assert.strictEqual(stagedSubset.area, 'staged');
      assert.deepStrictEqual(stagedSubset.paths, ['src/a.txt', 'src/b.txt']);
      assert.match(stagedSubset.patch, /\+a3/);
      assert.match(stagedSubset.patch, /\+b3/);
      assert.doesNotMatch(stagedSubset.patch, /\+c3/);

      await view.connection.receive({
        type: 'unstage',
        root,
        paths: ['src'],
      });
      const filesAfterFolderUnstage = view.page.last('files');
      assert.deepStrictEqual(
        filesAfterFolderUnstage?.staged?.map((file) => file.path) ?? [],
        [],
      );

      await view.connection.receive({
        type: 'selectCommit',
        root,
        hash: secondCommit,
      });
      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: secondCommit,
        path: undefined,
        paths: ['src/a.txt', 'other.txt'],
      });
      const commitSubset = view.page.last('diff');
      assert.ok(commitSubset);
      assert.deepStrictEqual(commitSubset.paths, ['src/a.txt', 'other.txt']);
      assert.match(commitSubset.patch, /\+a2/);
      assert.match(commitSubset.patch, /\+o2/);
      assert.doesNotMatch(commitSubset.patch, /\+b2/);
    });
  });

  test('prunes externally deleted files from multi-selection on refresh so remaining files stage cleanly', async () => {
    fs.writeFileSync(path.join(repository.root, 'keep1.txt'), 'k1\n');
    fs.writeFileSync(path.join(repository.root, 'keep2.txt'), 'k2\n');
    fs.writeFileSync(path.join(repository.root, 'vanish.txt'), 'bye\n');

    await withView(log, [repository.root], async (view) => {
      const { root } = repository;
      await view.connection.receive({
        type: 'selectCommit',
        root,
        hash: workingTreeHash,
      });
      await view.connection.receive({
        type: 'selectFile',
        root,
        hash: workingTreeHash,
        path: undefined,
        paths: ['keep1.txt', 'keep2.txt', 'vanish.txt'],
        area: 'unstaged',
      });

      fs.rmSync(path.join(repository.root, 'vanish.txt'));
      await view.connection.receive({ type: 'refresh', root });

      const pruned = view.page.last('fileSelected');
      assert.deepStrictEqual(pruned, {
        type: 'fileSelected',
        hash: workingTreeHash,
        path: undefined,
        paths: ['keep1.txt', 'keep2.txt'],
        area: 'unstaged',
      });
      const diff = view.page.last('diff');
      assert.deepStrictEqual(diff?.paths, ['keep1.txt', 'keep2.txt']);

      await view.connection.receive({
        type: 'stage',
        root,
        paths: pruned.paths,
      });
      const stagedNames = await repository.git(
        'diff',
        '--cached',
        '--name-only',
      );
      assert.ok(stagedNames.includes('keep1.txt'));
      assert.ok(stagedNames.includes('keep2.txt'));
    });
  });
});
