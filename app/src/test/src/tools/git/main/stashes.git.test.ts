import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { listHistory } from '../../../../../tools/git/main/history';
import {
  listStashes,
  stashFiles,
  stashPatch,
} from '../../../../../tools/git/main/stashes';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import {
  createBranchFromStash,
  isStashableDirtyCheckout,
  pushStash,
} from '../../../../../tools/git/main/stashOps';
import { entriesOf } from './historyFixtures';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Git stashes', () => {
  let folder: string;
  let temp: TempRepository;
  let base: string;

  beforeAll(async () => {
    folder = tempFolder('stashes');
    temp = await tempRepository(path.join(folder, 'repository'));
    await temp.commit('base', { 'tracked.txt': 'one\n' });
    [base] = await temp.resolve('HEAD');
    fs.writeFileSync(path.join(temp.root, 'tracked.txt'), 'two\n');
    await temp.git('stash', 'push', '-q');
    fs.writeFileSync(path.join(temp.root, 'tracked.txt'), 'three\n');
    fs.writeFileSync(path.join(temp.root, 'new.txt'), 'new\n');
    await temp.git('stash', 'push', '-q', '-u', '-m', 'with new');
  });

  afterAll(() => removeFolder(folder));

  test('lists the stashes newest first, with their messages and the commit of their untracked files', async () => {
    const stashes = await listStashes(temp.gitPath, temp.root);
    assert.deepStrictEqual(
      stashes.map(({ name, message, untracked }) => [
        name,
        message.replace(/ [0-9a-f]+ /, ' '),
        untracked !== undefined,
      ]),
      [
        ['stash@{0}', 'On main: with new', true],
        ['stash@{1}', 'WIP on main: base', false],
      ],
    );
  });

  test('lists no stashes in a repository without any', async () => {
    const empty = await tempRepository(path.join(folder, 'empty'));
    assert.deepStrictEqual(await listStashes(empty.gitPath, empty.root), []);
  });

  test('puts each stash on its base in the history, without the commits of its index and untracked files, and none when solo', async () => {
    const stashes = (await listStashes(temp.gitPath, temp.root)).map(
      (stash) => stash.commit,
    );
    const history = entriesOf(
      await listHistory(temp.gitPath, temp.root, false, stashes),
    );
    assert.deepStrictEqual(
      new Map(history.map((entry) => [entry.hash, entry.parents])),
      new Map([
        [stashes[0], [base]],
        [stashes[1], [base]],
        [base, []],
      ]),
    );
    assert.deepStrictEqual(
      entriesOf(await listHistory(temp.gitPath, temp.root, true, stashes)),
      [{ hash: base, parents: [] }],
    );
  });

  test('lists the files and patch of a stash, its untracked files with them', async () => {
    const [stash] = await listStashes(temp.gitPath, temp.root);
    const files = await stashFiles(temp.gitPath, temp.root, stash);
    assert.deepStrictEqual(
      files.map((file) => [file.path, file.status]),
      [
        ['tracked.txt', 'M'],
        ['new.txt', 'U'],
      ],
    );
    const patch = await stashPatch(temp.gitPath, temp.root, stash);
    assert.match(patch, /^diff --git a\/tracked\.txt b\/tracked\.txt$/m);
    assert.match(patch, /^\+three$/m);
    assert.match(patch, /^diff --git a\/new\.txt b\/new\.txt$/m);
    const one = await stashPatch(temp.gitPath, temp.root, stash, {
      path: 'new.txt',
    });
    assert.match(one, /^\+new$/m);
    assert.doesNotMatch(one, /tracked\.txt/);
  });

  test('unquotes C-quoted non-ASCII colliding paths so ignored non-ASCII files are not misclassified as stashable', async () => {
    const repo = await tempRepository(path.join(folder, 'quoted-ignored'));
    await repo.commit('base', { '.gitignore': '*.log\n', 'a.txt': 'v1\n' });
    fs.writeFileSync(path.join(repo.root, 'árvíz.log'), 'ignored\n');
    const error = new Error(
      [
        'error: The following untracked working tree files would be overwritten by checkout:',
        '\t"\\303\\241rv\\303\\255z.log"',
        'Please move or remove them before you switch branches.',
      ].join('\n'),
    );
    assert.strictEqual(
      await isStashableDirtyCheckout(repo.gitPath, repo.root, error),
      false,
    );
  });

  test('guards untracked and ignored files against HEAD overwrites in pushStash and createBranchFromStash', async () => {
    const repo = await tempRepository(path.join(folder, 'stash-guards'));
    fs.writeFileSync(path.join(repo.root, '.env'), 'committed\n');
    await repo.git('add', '.env');
    await repo.git('commit', '-qm', 'tracks env');

    await repo.git('rm', '--cached', '-q', '.env');
    fs.writeFileSync(path.join(repo.root, '.gitignore'), '.env\n');
    fs.writeFileSync(path.join(repo.root, '.env'), 'local secret\n');

    await assert.rejects(
      pushStash(repo.gitPath, repo.root, {
        mode: 'all',
        includeUntracked: false,
        keepIndex: false,
      }),
      { message: plainOf(strings.overwrites.untracked(['.env'])) },
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, '.env'), 'utf8'),
      'local secret\n',
    );

    await assert.rejects(
      pushStash(repo.gitPath, repo.root, {
        mode: 'all',
        includeUntracked: true,
        keepIndex: false,
      }),
      { message: plainOf(strings.overwrites.ignored(['.env'])) },
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, '.env'), 'utf8'),
      'local secret\n',
    );

    const branchRepo = await tempRepository(
      path.join(folder, 'stash-branch-guard'),
    );
    fs.writeFileSync(path.join(branchRepo.root, '.env'), 'old tracked\n');
    fs.writeFileSync(path.join(branchRepo.root, 'a.txt'), 'base\n');
    await branchRepo.git('add', '.env', 'a.txt');
    await branchRepo.git('commit', '-qm', 'base with env');

    fs.writeFileSync(path.join(branchRepo.root, 'a.txt'), 'stashed change\n');
    await branchRepo.git('stash', 'push', '-q');

    await branchRepo.git('rm', '--cached', '-q', '.env');
    fs.writeFileSync(path.join(branchRepo.root, '.gitignore'), '.env\n');
    await branchRepo.git('add', '.gitignore');
    await branchRepo.git('commit', '-qm', 'drop and ignore env');
    fs.writeFileSync(path.join(branchRepo.root, '.env'), 'precious local\n');

    await assert.rejects(
      createBranchFromStash(
        branchRepo.gitPath,
        branchRepo.root,
        'from-stash',
        'stash@{0}',
      ),
      { message: plainOf(strings.overwrites.ignored(['.env'])) },
    );
    assert.strictEqual(
      fs.readFileSync(path.join(branchRepo.root, '.env'), 'utf8'),
      'precious local\n',
    );
  });
});
