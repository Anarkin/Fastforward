import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, test } from 'vitest';
import {
  binTrims,
  discardAllChanges,
  discardAllUnstaged,
  discardLineSelection,
  discardUnstagedPaths,
} from '../../../../../tools/git/main/discardOps';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { tempRepository } from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { trashRecorder } from './trashRecorder';

async function makeNestedRepo(at: string) {
  const nested = await tempRepository(at);
  await nested.git('config', 'core.autocrlf', 'false');
  await nested.commit('sub1', { 'lib.txt': 'v1\n' });
  return nested;
}

describe('discardOps', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('discard-ops');
  });

  afterAll(() => {
    removeFolder(folder);
  });

  test('discards unstaged tracked edits without touching staged changes, restores deleted files, and trashes untracked files while leaving ignored files alone', async () => {
    const repo = await tempRepository(path.join(folder, 'paths'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', {
      '.gitignore': '*.log\n',
      'both.txt': 'v1\n',
      'dir/deleted.txt': 'keep\n',
      'dir/[ab].txt': 'bracket\n',
    });

    fs.writeFileSync(path.join(repo.root, 'both.txt'), 'staged\n');
    await repo.git('add', 'both.txt');
    fs.writeFileSync(path.join(repo.root, 'both.txt'), 'unstaged\n');

    fs.unlinkSync(path.join(repo.root, 'dir', 'deleted.txt'));
    fs.writeFileSync(path.join(repo.root, 'dir', '[ab].txt'), 'changed\n');
    fs.writeFileSync(path.join(repo.root, 'dir', 'fresh.txt'), 'new\n');
    fs.writeFileSync(path.join(repo.root, 'dir', 'debug.log'), 'ignored\n');

    const { trashed, trashItem } = trashRecorder();

    await discardUnstagedPaths(
      repo.gitPath,
      repo.root,
      ['both.txt'],
      trashItem,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'both.txt'), 'utf8'),
      'staged\n',
    );
    assert.strictEqual(await repo.git('show', ':both.txt'), 'staged\n');

    await discardUnstagedPaths(repo.gitPath, repo.root, ['dir'], trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'dir', 'deleted.txt'), 'utf8'),
      'keep\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'dir', '[ab].txt'), 'utf8'),
      'bracket\n',
    );
    assert.strictEqual(
      fs.existsSync(path.join(repo.root, 'dir', 'fresh.txt')),
      false,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'dir', 'debug.log'), 'utf8'),
      'ignored\n',
    );
    assert.deepStrictEqual(trashed, [path.join(repo.root, 'dir', 'fresh.txt')]);
  });

  test('discardAllUnstaged leaves staged changes intact, and discardAllChanges resets staged, unstaged, renames, and untracked files back to HEAD', async () => {
    const repo = await tempRepository(path.join(folder, 'all'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', {
      '.gitignore': '*.log\n',
      'a.txt': 'a1\n',
      'old.txt': 'move me\n',
    });

    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'a-staged\n');
    await repo.git('add', 'a.txt');
    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'a-unstaged\n');
    fs.writeFileSync(path.join(repo.root, 'u1.txt'), 'u1\n');

    const first = trashRecorder();
    await discardAllUnstaged(repo.gitPath, repo.root, first.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'a.txt'), 'utf8'),
      'a-staged\n',
    );
    assert.strictEqual(fs.existsSync(path.join(repo.root, 'u1.txt')), false);

    await repo.git('mv', 'old.txt', 'renamed.txt');
    fs.writeFileSync(path.join(repo.root, 'added.txt'), 'added\n');
    await repo.git('add', 'added.txt');
    fs.writeFileSync(path.join(repo.root, 'intent.txt'), 'intent\n');
    await repo.git('add', '-N', 'intent.txt');
    fs.writeFileSync(path.join(repo.root, 'u2.txt'), 'u2\n');
    fs.writeFileSync(path.join(repo.root, 'keep.log'), 'ignored\n');

    const second = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, second.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'a.txt'), 'utf8'),
      'a1\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'old.txt'), 'utf8'),
      'move me\n',
    );
    assert.strictEqual(
      fs.existsSync(path.join(repo.root, 'renamed.txt')),
      false,
    );
    assert.strictEqual(fs.existsSync(path.join(repo.root, 'added.txt')), false);
    assert.strictEqual(
      fs.existsSync(path.join(repo.root, 'intent.txt')),
      false,
    );
    assert.strictEqual(fs.existsSync(path.join(repo.root, 'u2.txt')), false);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'keep.log'), 'utf8'),
      'ignored\n',
    );
    assert.strictEqual((await repo.git('status', '--porcelain')).trim(), '');
    assert.deepStrictEqual(
      second.trashed.toSorted(),
      [
        path.join(repo.root, 'added.txt'),
        path.join(repo.root, 'intent.txt'),
        path.join(repo.root, 'renamed.txt'),
        path.join(repo.root, 'u2.txt'),
      ].toSorted(),
    );

    await repo.git('rm', '--cached', 'a.txt');
    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'untracked-edit\n');
    const third = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, third.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'a.txt'), 'utf8'),
      'a1\n',
    );
    assert.strictEqual((await repo.git('status', '--porcelain')).trim(), '');
    assert.deepStrictEqual(third.trashed, [path.join(repo.root, 'a.txt')]);
  });

  test('leaves conflicted files untouched during discard', async () => {
    const repo = await tempRepository(path.join(folder, 'conflict'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', { 'c.txt': 'base\n', 'other.txt': 'o1\n' });
    await repo.git('checkout', '-b', 'side');
    await repo.commit('side', { 'c.txt': 'side\n' });
    await repo.git('checkout', '-');
    await repo.commit('main', { 'c.txt': 'main\n' });
    await assert.rejects(repo.git('merge', 'side'));
    fs.writeFileSync(path.join(repo.root, 'other.txt'), 'o2\n');

    const { trashItem } = trashRecorder();
    const conflictBefore = fs.readFileSync(
      path.join(repo.root, 'c.txt'),
      'utf8',
    );
    await discardAllUnstaged(repo.gitPath, repo.root, trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'other.txt'), 'utf8'),
      'o1\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'c.txt'), 'utf8'),
      conflictBefore,
    );
    assert.notStrictEqual((await repo.git('ls-files', '-u')).trim(), '');

    fs.writeFileSync(path.join(repo.root, 'other.txt'), 'o3\n');
    await repo.git('add', 'other.txt');
    await discardAllChanges(repo.gitPath, repo.root, trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'other.txt'), 'utf8'),
      'o1\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'c.txt'), 'utf8'),
      conflictBefore,
    );
    assert.notStrictEqual((await repo.git('ls-files', '-u')).trim(), '');
  });

  test('discardAllChanges handles unborn HEAD cleanly', async () => {
    const repo = await tempRepository(path.join(folder, 'unborn'));
    fs.writeFileSync(path.join(repo.root, 'staged.txt'), 's\n');
    await repo.git('add', 'staged.txt');
    fs.writeFileSync(path.join(repo.root, 'untracked.txt'), 'u\n');

    const { trashed, trashItem } = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, trashItem);
    assert.strictEqual((await repo.git('status', '--porcelain')).trim(), '');
    assert.deepStrictEqual(
      trashed.toSorted(),
      [
        path.join(repo.root, 'staged.txt'),
        path.join(repo.root, 'untracked.txt'),
      ].toSorted(),
    );
  });

  test('discards selected lines in CRLF tracked files, partial or whole untracked files, and guards stale blobs', async () => {
    const repo = await tempRepository(path.join(folder, 'lines'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', {
      'crlf.txt': 'one\r\ntwo\r\nthree\r\nfour\r\n',
    });
    fs.writeFileSync(
      path.join(repo.root, 'crlf.txt'),
      'one\r\nTWO\r\nTHREE\r\nfour\r\n',
    );

    const { trashed, trashItem } = trashRecorder();
    const stale = await discardLineSelection(
      repo.gitPath,
      repo.root,
      {
        path: 'crlf.txt',
        selection: { removed: new Set([2]), added: new Set([2]) },
        blobs: { old: '0000000', new: '1111111' },
      },
      trashItem,
    );
    assert.strictEqual(stale, 'stale');

    const applied = await discardLineSelection(
      repo.gitPath,
      repo.root,
      {
        path: 'crlf.txt',
        selection: { removed: new Set([2]), added: new Set([2]) },
      },
      trashItem,
    );
    assert.strictEqual(applied, 'applied');
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'crlf.txt'), 'utf8'),
      'one\r\ntwo\r\nTHREE\r\nfour\r\n',
    );

    fs.writeFileSync(path.join(repo.root, 'new.txt'), 'a\nb\nc\n');
    const partialUntracked = await discardLineSelection(
      repo.gitPath,
      repo.root,
      {
        path: 'new.txt',
        selection: { removed: new Set(), added: new Set([2]) },
      },
      trashItem,
    );
    assert.strictEqual(partialUntracked, 'applied');
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'new.txt'), 'utf8'),
      'a\nc\n',
    );
    assert.deepStrictEqual(trashed, []);

    const fullUntracked = await discardLineSelection(
      repo.gitPath,
      repo.root,
      {
        path: 'new.txt',
        selection: { removed: new Set(), added: new Set([1, 2]) },
      },
      trashItem,
    );
    assert.strictEqual(fullUntracked, 'applied');
    assert.strictEqual(fs.existsSync(path.join(repo.root, 'new.txt')), false);
    assert.deepStrictEqual(trashed, [path.join(repo.root, 'new.txt')]);

    await repo.commit('add-del', { 'gone.txt': 'x\ny\nz\n' });
    fs.unlinkSync(path.join(repo.root, 'gone.txt'));
    const partialDeleted = await discardLineSelection(
      repo.gitPath,
      repo.root,
      {
        path: 'gone.txt',
        selection: { removed: new Set([2]), added: new Set() },
      },
      trashItem,
    );
    assert.strictEqual(partialDeleted, 'applied');
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'gone.txt'), 'utf8'),
      'y\n',
    );
  });

  test('rejects .git files, ignored files, and path traversal, and checks binTrims and autocrlf=true CRLF line discard', async () => {
    const repo = await tempRepository(path.join(folder, 'guards'));
    await repo.git('config', 'core.autocrlf', 'true');
    await repo.commit('base', {
      '.gitignore': '*.env\n',
      'win.txt': 'a\r\nb\r\nc\r\n',
    });
    fs.writeFileSync(path.join(repo.root, 'secret.env'), 'TOKEN=1\n');
    const headBefore = fs.readFileSync(
      path.join(repo.root, '.git', 'HEAD'),
      'utf8',
    );

    const { trashed, trashItem } = trashRecorder();
    assert.strictEqual(
      await discardLineSelection(
        repo.gitPath,
        repo.root,
        {
          path: '.git/HEAD',
          selection: { removed: new Set(), added: new Set([1]) },
        },
        trashItem,
      ),
      'empty',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, '.git', 'HEAD'), 'utf8'),
      headBefore,
    );

    assert.strictEqual(
      await discardLineSelection(
        repo.gitPath,
        repo.root,
        {
          path: 'secret.env',
          selection: { removed: new Set(), added: new Set([1]) },
        },
        trashItem,
      ),
      'empty',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'secret.env'), 'utf8'),
      'TOKEN=1\n',
    );
    assert.deepStrictEqual(trashed, []);

    await assert.rejects(
      discardUnstagedPaths(
        repo.gitPath,
        repo.root,
        ['../escape.txt'],
        trashItem,
      ),
    );

    fs.writeFileSync(path.join(repo.root, 'win.txt'), 'a\r\nB\r\nC\r\n');
    assert.strictEqual(
      await discardLineSelection(
        repo.gitPath,
        repo.root,
        {
          path: 'win.txt',
          selection: { removed: new Set([2]), added: new Set([2]) },
        },
        trashItem,
      ),
      'applied',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'win.txt'), 'utf8'),
      'a\r\nb\r\nC\r\n',
    );

    assert.strictEqual(binTrims('C:\\repo\\trailing.', 'win32'), true);
    assert.strictEqual(binTrims('C:\\repo\\space \\a.txt', 'win32'), true);
    assert.strictEqual(binTrims('C:\\repo\\normal.txt', 'win32'), false);
    assert.strictEqual(binTrims('/repo/trailing.', 'linux'), false);
  });

  test('leaves staged new submodules and existing submodule updates untouched during discardAllChanges and discardAllUnstaged', async () => {
    const unborn = await tempRepository(path.join(folder, 'sub-unborn'));
    await unborn.git('config', 'core.autocrlf', 'false');
    await makeNestedRepo(path.join(unborn.root, 'vendor', 'lib'));
    await unborn.git('add', 'vendor/lib');
    fs.writeFileSync(path.join(unborn.root, 'staged.txt'), 's\n');
    await unborn.git('add', 'staged.txt');
    fs.writeFileSync(path.join(unborn.root, 'untracked.txt'), 'u\n');

    const unbornTrash = trashRecorder();
    await discardAllChanges(unborn.gitPath, unborn.root, unbornTrash.trashItem);
    assert.strictEqual(
      fs.readFileSync(
        path.join(unborn.root, 'vendor', 'lib', 'lib.txt'),
        'utf8',
      ),
      'v1\n',
    );
    assert.ok(
      (await unborn.git('ls-files', '--stage', '--', 'vendor/lib')).startsWith(
        '160000 ',
      ),
    );
    assert.strictEqual(
      fs.existsSync(path.join(unborn.root, 'staged.txt')),
      false,
    );
    assert.strictEqual(
      fs.existsSync(path.join(unborn.root, 'untracked.txt')),
      false,
    );
    assert.deepStrictEqual(
      unbornTrash.trashed.toSorted(),
      [
        path.join(unborn.root, 'staged.txt'),
        path.join(unborn.root, 'untracked.txt'),
      ].toSorted(),
    );

    const repo = await tempRepository(path.join(folder, 'sub-normal'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', { '.gitignore': '*.log\n', 'app.txt': 'base\n' });

    const existingSub = await makeNestedRepo(
      path.join(repo.root, 'deps', 'existing'),
    );
    await repo.git('add', 'deps/existing');
    await repo.git('commit', '-m', 'add existing submodule');

    await existingSub.commit('sub2', { 'lib.txt': 'v2\n' });
    const subV2 = (await existingSub.git('rev-parse', 'HEAD')).trim();
    await repo.git('add', 'deps/existing');
    await existingSub.commit('sub3', { 'lib.txt': 'v3\n' });

    await makeNestedRepo(path.join(repo.root, 'vendor', 'fresh'));
    await repo.git('add', 'vendor/fresh');

    fs.writeFileSync(path.join(repo.root, 'app.txt'), 'dirty\n');
    fs.writeFileSync(path.join(repo.root, 'extra.txt'), 'extra\n');

    const unstagedTrash = trashRecorder();
    await discardAllUnstaged(repo.gitPath, repo.root, unstagedTrash.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'app.txt'), 'utf8'),
      'base\n',
    );
    assert.strictEqual(fs.existsSync(path.join(repo.root, 'extra.txt')), false);
    assert.strictEqual(
      fs.readFileSync(
        path.join(repo.root, 'deps', 'existing', 'lib.txt'),
        'utf8',
      ),
      'v3\n',
    );
    assert.ok(
      (await repo.git('ls-files', '--stage', '--', 'deps/existing')).includes(
        subV2,
      ),
    );

    fs.writeFileSync(path.join(repo.root, 'app.txt'), 'staged-dirty\n');
    await repo.git('add', 'app.txt');
    const allTrash = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, allTrash.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'app.txt'), 'utf8'),
      'base\n',
    );
    assert.strictEqual(
      fs.readFileSync(
        path.join(repo.root, 'vendor', 'fresh', 'lib.txt'),
        'utf8',
      ),
      'v1\n',
    );
    assert.ok(
      (await repo.git('ls-files', '--stage', '--', 'vendor/fresh')).startsWith(
        '160000 ',
      ),
    );
    assert.ok(
      (await repo.git('ls-files', '--stage', '--', 'deps/existing')).includes(
        subV2,
      ),
    );
    assert.deepStrictEqual(allTrash.trashed, []);

    const pathTrash = trashRecorder();
    await discardUnstagedPaths(
      repo.gitPath,
      repo.root,
      ['deps/existing'],
      pathTrash.trashItem,
    );
    assert.strictEqual(
      fs.readFileSync(
        path.join(repo.root, 'deps', 'existing', 'lib.txt'),
        'utf8',
      ),
      'v3\n',
    );
    assert.deepStrictEqual(pathTrash.trashed, []);

    await repo.git('rm', '-f', '--cached', 'deps/existing');
    const deletedSubTrash = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, deletedSubTrash.trashItem);
    assert.strictEqual(
      (await repo.git('ls-files', '--stage', '--', 'deps/existing')).trim(),
      '',
    );
    assert.strictEqual(
      fs.readFileSync(
        path.join(repo.root, 'deps', 'existing', 'lib.txt'),
        'utf8',
      ),
      'v3\n',
    );
    assert.deepStrictEqual(deletedSubTrash.trashed, []);

    fs.writeFileSync(path.join(repo.root, 'staged-dir'), 'file\n');
    await repo.git('add', 'staged-dir');
    fs.unlinkSync(path.join(repo.root, 'staged-dir'));
    fs.mkdirSync(path.join(repo.root, 'staged-dir'));
    fs.writeFileSync(path.join(repo.root, 'staged-dir', 'keep.log'), 'keep\n');
    const dirGuardTrash = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, dirGuardTrash.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'staged-dir', 'keep.log'), 'utf8'),
      'keep\n',
    );
    assert.deepStrictEqual(dirGuardTrash.trashed, []);
  });

  test('discards unstaged path lists exceeding the Windows 32 KB command-line limit without touching unselected siblings', async () => {
    const repo = await tempRepository(path.join(folder, 'many-discard'));
    await repo.git('config', 'core.autocrlf', 'false');
    const dir =
      'many-discard-alpha-0123456789/beta-0123456789/gamma-0123456789/delta-0123456789/epsilon-0123456789';
    fs.mkdirSync(path.join(repo.root, dir), { recursive: true });
    const overlapDir = 'overlap-dir';
    fs.mkdirSync(path.join(repo.root, overlapDir), { recursive: true });
    const overlapTracked = `${overlapDir}/tracked.txt`;
    const overlapUntracked = `${overlapDir}/untracked.txt`;
    fs.writeFileSync(path.join(repo.root, overlapTracked), 'ov-base\n');
    const tracked: string[] = [];
    for (let i = 0; i < 150; i++) {
      const rel = `${dir}/tracked-pad-${String(i).padStart(4, '0')}.txt`;
      tracked.push(rel);
      fs.writeFileSync(path.join(repo.root, rel), `base-${i}\n`);
    }
    const keepTracked = `${dir}/keep-tracked.txt`;
    fs.writeFileSync(path.join(repo.root, keepTracked), 'orig\n');
    await repo.git('add', '-A');
    await repo.git('commit', '-m', 'many-base');

    fs.writeFileSync(path.join(repo.root, overlapTracked), 'ov-dirty\n');
    fs.writeFileSync(path.join(repo.root, overlapUntracked), 'ov-new\n');
    for (let i = 0; i < tracked.length; i++) {
      fs.writeFileSync(path.join(repo.root, tracked[i]), `dirty-${i}\n`);
    }
    fs.writeFileSync(path.join(repo.root, keepTracked), 'keep-dirty\n');

    const untracked: string[] = [];
    for (let i = 0; i < 150; i++) {
      const rel = `${dir}/untracked-pad-${String(i).padStart(4, '0')}.txt`;
      untracked.push(rel);
      fs.writeFileSync(path.join(repo.root, rel), `new-${i}\n`);
    }
    const keepUntracked = `${dir}/keep-untracked.txt`;
    fs.writeFileSync(path.join(repo.root, keepUntracked), 'keep-new\n');

    const scoped = [
      overlapDir,
      ...tracked,
      ...untracked,
      overlapTracked,
      overlapUntracked,
    ];
    assert.ok(scoped.join(' ').length > 34_000);
    const recorder = trashRecorder();
    await discardUnstagedPaths(
      repo.gitPath,
      repo.root,
      scoped,
      recorder.trashItem,
    );

    assert.strictEqual(recorder.trashed.length, untracked.length + 1);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, overlapTracked), 'utf8'),
      'ov-base\n',
    );
    assert.strictEqual(
      fs.existsSync(path.join(repo.root, overlapUntracked)),
      false,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, tracked[0]), 'utf8'),
      'base-0\n',
    );
    assert.strictEqual(
      fs.readFileSync(
        path.join(repo.root, tracked[tracked.length - 1]),
        'utf8',
      ),
      'base-149\n',
    );
    assert.strictEqual(
      fs.existsSync(path.join(repo.root, untracked[0])),
      false,
    );
    assert.strictEqual(
      fs.existsSync(path.join(repo.root, untracked[untracked.length - 1])),
      false,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, keepTracked), 'utf8'),
      'keep-dirty\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, keepUntracked), 'utf8'),
      'keep-new\n',
    );
  }, 20_000);

  test('moves a file only added by intent to the trash, whole or by all of its lines, as it was left empty or deleted with no copy', async () => {
    const repo = await tempRepository(path.join(folder, 'intent'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', { 'base.txt': 'base\n' });
    const file = path.join(repo.root, 'new.txt');
    for (const discard of [
      (trashItem: (item: string) => Promise<void>) =>
        discardUnstagedPaths(repo.gitPath, repo.root, ['new.txt'], trashItem),
      (trashItem: (item: string) => Promise<void>) =>
        discardAllUnstaged(repo.gitPath, repo.root, trashItem),
      (trashItem: (item: string) => Promise<void>) =>
        discardLineSelection(
          repo.gitPath,
          repo.root,
          {
            path: 'new.txt',
            selection: { removed: new Set(), added: new Set([1, 2]) },
          },
          trashItem,
        ),
    ]) {
      fs.writeFileSync(file, 'one\ntwo\n');
      await repo.git('add', '-N', 'new.txt');
      const { trashed, trashItem } = trashRecorder();
      await discard(trashItem);
      assert.deepStrictEqual(trashed, [file]);
      assert.strictEqual(await repo.git('status', '--porcelain'), '');
    }
  });

  test('brings back no deleted file over what stands in its place that git has no copy of, naming it', async () => {
    const repo = await tempRepository(path.join(folder, 'obstacles'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', {
      '.gitignore': '*.log\n',
      'dir/a.txt': 'a\n',
      foo: 'foo\n',
    });
    const at = (name: string) => path.join(repo.root, name);
    fs.rmSync(at('dir'), { recursive: true });
    fs.writeFileSync(at('dir'), 'my notes\n');
    fs.rmSync(at('foo'));
    fs.mkdirSync(at('foo'));
    fs.writeFileSync(at('foo/kept.log'), 'log\n');
    const { trashed, trashItem } = trashRecorder();
    for (const [file, obstacle] of [
      ['dir/a.txt', 'dir'],
      ['foo', 'foo/kept.log'],
    ]) {
      await assert.rejects(
        discardUnstagedPaths(repo.gitPath, repo.root, [file], trashItem),
        { message: plainOf(strings.discard.inTheWay(file, obstacle)) },
      );
    }
    assert.deepStrictEqual(trashed, []);
    assert.strictEqual(fs.readFileSync(at('dir'), 'utf8'), 'my notes\n');
    assert.strictEqual(fs.readFileSync(at('foo/kept.log'), 'utf8'), 'log\n');
    fs.rmSync(at('foo'), { recursive: true });
    await discardAllUnstaged(repo.gitPath, repo.root, trashItem);
    assert.deepStrictEqual(trashed, [at('dir')]);
    assert.strictEqual(fs.readFileSync(at('dir/a.txt'), 'utf8'), 'a\n');
  });

  test('keeps the line endings of a file as one of its lines is discarded, as git wrote every line anew with those of its settings', async () => {
    const repo = await tempRepository(path.join(folder, 'endings'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', { 'a.txt': 'one\ntwo\nthree\n' });
    const file = path.join(repo.root, 'a.txt');
    for (const [autocrlf, ending] of [
      ['true', '\n'],
      ['input', '\r\n'],
    ]) {
      await repo.git('config', 'core.autocrlf', autocrlf);
      fs.writeFileSync(file, ['ONE', 'two', 'THREE', ''].join(ending));
      assert.strictEqual(
        await discardLineSelection(
          repo.gitPath,
          repo.root,
          {
            path: 'a.txt',
            selection: { removed: new Set([1]), added: new Set([1]) },
          },
          trashRecorder().trashItem,
        ),
        'applied',
      );
      assert.strictEqual(
        fs.readFileSync(file, 'utf8'),
        ['one', 'two', 'THREE', ''].join(ending),
        autocrlf,
      );
    }
  });
});
