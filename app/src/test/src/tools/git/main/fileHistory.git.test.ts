import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test, vi } from 'vitest';
import { fsPromises } from '../../../../../lib/main/files';
import { fileHistory } from '../../../../../tools/git/main/fileHistory';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('File history', () => {
  let parent: string;
  let repository: TempRepository;
  const at = (file: string) => path.join(repository.root, file);

  beforeAll(async () => {
    parent = tempFolder('history');
    repository = await tempRepository(path.join(parent, 'repository'));
    await repository.commit('one', { 'a.txt': 'one\n', 'c.txt': 'c\n' });
    await repository.commit('two', { 'a.txt': 'two\n' });
    await repository.git('mv', 'a.txt', 'b.txt');
    await repository.git('commit', '-m', 'three');
    await repository.commit('four', { 'other.txt': 'other\n' });
    await repository.git('rm', 'c.txt');
    await repository.git('commit', '-m', 'five');
  });

  afterAll(() => removeFolder(parent));

  test('lists the commits that changed a file, newest first, following it to the names it had, each with the path it had then, its date and its subject', async () => {
    const [one, two, three] = await repository.resolve(
      'HEAD~4',
      'HEAD~3',
      'HEAD~2',
    );
    const history = await fileHistory(repository.gitPath, at('b.txt'));
    assert.deepStrictEqual(
      history?.versions.map((version) => [
        version.rev,
        version.path,
        version.subject,
        version.gone,
      ]),
      [
        [three, at('b.txt'), 'three', false],
        [two, at('a.txt'), 'two', false],
        [one, at('a.txt'), 'one', false],
      ],
    );
    assert.ok(
      history.versions.every(
        (version) => Number.isInteger(version.date) && version.date > 0,
      ),
    );
    assert.deepStrictEqual([history.staged, history.changed], [false, false]);
  });

  test('lists the merge that changed a file against its first parent as the newest version, as the file on disk is the merge, which the history left out', async () => {
    const merged = await tempRepository(path.join(parent, 'merged'));
    await merged.commit('base', { 'm.txt': 'base\n' });
    await merged.git('switch', '-q', '-c', 'side');
    await merged.commit('theirs', { 'm.txt': 'theirs\n' });
    await merged.git('switch', '-q', 'main');
    await merged.commit('ours', { 'm.txt': 'ours\n' });
    await merged.git('merge', '-q', '--no-edit', '-X', 'theirs', 'side');
    const [merge] = await merged.resolve('HEAD');

    const history = await fileHistory(
      merged.gitPath,
      path.join(merged.root, 'm.txt'),
    );

    assert.strictEqual(history?.versions[0]?.rev, merge);
    assert.strictEqual(history.changed, false);
  });

  test('marks the commit that deleted a file, as it has no version of it', async () => {
    const [one, five] = await repository.resolve('HEAD~4', 'HEAD');
    const history = await fileHistory(repository.gitPath, at('c.txt'));
    assert.deepStrictEqual(
      history?.versions.map((version) => [version.rev, version.gone]),
      [
        [five, true],
        [one, false],
      ],
    );
  });

  test('says the file on disk differs from the newest version it lists once it does, and the index holds a version of its own only while that differs from both HEAD and the disk', async () => {
    const staging = await tempRepository(path.join(parent, 'staging'));
    await staging.commit('one', { 'a.txt': 'one\n' });
    const file = path.join(staging.root, 'a.txt');
    const told = async () => {
      const history = await fileHistory(staging.gitPath, file);
      return [history?.changed, history?.staged];
    };

    assert.deepStrictEqual(await told(), [false, false]);
    fs.writeFileSync(file, 'staged\n');
    await staging.git('add', 'a.txt');
    assert.deepStrictEqual(await told(), [true, false]);
    fs.writeFileSync(file, 'working\n');
    assert.deepStrictEqual(await told(), [true, true]);
    fs.writeFileSync(file, 'one\n');
    assert.deepStrictEqual(await told(), [false, true]);
  });

  test('lists no versions of a file git does not track, and gives no history outside a repository', async () => {
    fs.writeFileSync(at('new.txt'), 'new\n');
    assert.deepStrictEqual(
      await fileHistory(repository.gitPath, at('new.txt')),
      { versions: [], staged: false, changed: true },
    );
    assert.strictEqual(
      await fileHistory(repository.gitPath, path.join(parent, 'outside.txt')),
      undefined,
    );
  });

  test('returns empty history on an unborn HEAD, keeps commits whose subject contains \\x01, and hashes symlink targets instead of target file contents', async () => {
    const empty = await tempRepository(path.join(parent, 'unborn'));
    const draft = path.join(empty.root, 'draft.txt');
    fs.writeFileSync(draft, 'hello\n');
    assert.deepStrictEqual(await fileHistory(empty.gitPath, draft), {
      versions: [],
      staged: false,
      changed: true,
    });

    const special = await tempRepository(path.join(parent, 'special'));
    await special.commit('has\u0001control\u0001bytes', { 's.txt': 'v1\n' });
    const [sohCommit] = await special.resolve('HEAD');
    const sohHistory = await fileHistory(
      special.gitPath,
      path.join(special.root, 's.txt'),
    );
    assert.deepStrictEqual(
      sohHistory?.versions.map((version) => [version.rev, version.subject]),
      [[sohCommit, 'has\u0001control\u0001bytes']],
    );

    const linked = await tempRepository(path.join(parent, 'symlink'));
    await linked.commit('base', { 'target.txt': 'different file contents\n' });
    const linkTarget = 'target.txt';
    const tmpTarget = path.join(linked.root, '.tmp-target');
    fs.writeFileSync(tmpTarget, linkTarget);
    const targetBlob = (
      await linked.git('hash-object', '-w', tmpTarget)
    ).trim();
    fs.rmSync(tmpTarget);
    await linked.git(
      'update-index',
      '--add',
      '--cacheinfo',
      `120000,${targetBlob},sym`,
    );
    await linked.git('commit', '-m', 'add symlink');
    const symPath = path.join(linked.root, 'sym');
    fs.writeFileSync(symPath, 'different file contents\n');
    const fakeSymStats = Object.assign(fs.lstatSync(symPath), {
      isSymbolicLink: () => true,
      isFile: () => false,
    });
    const originalLstat = fsPromises.lstat.bind(fsPromises);
    const lstatSpy = vi
      .spyOn(fsPromises, 'lstat')
      .mockImplementation((target, options) => {
        if (String(target) === symPath) {
          return Promise.resolve(fakeSymStats);
        }
        return options === undefined
          ? originalLstat(target)
          : options.bigint === true
            ? originalLstat(target, { bigint: true })
            : originalLstat(target, { bigint: false });
      });
    const readlinkSpy = vi
      .spyOn(fsPromises, 'readlink')
      .mockImplementation((_target, options) =>
        Promise.resolve(
          options === 'buffer' ? Buffer.from(linkTarget) : linkTarget,
        ),
      );
    try {
      const symHistory = await fileHistory(
        linked.gitPath,
        path.join(linked.root, 'sym'),
      );
      assert.strictEqual(symHistory?.changed, false);
      assert.strictEqual(symHistory?.staged, false);
    } finally {
      readlinkSpy.mockRestore();
      lstatSpy.mockRestore();
    }
  });
});
