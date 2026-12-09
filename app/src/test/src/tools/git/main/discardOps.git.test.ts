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
import { tempRepository } from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

function trashRecorder() {
  const trashed: string[] = [];
  const trashItem = async (file: string) => {
    trashed.push(file);
    await fs.promises.rm(file, { recursive: true, force: true });
  };
  return { trashed, trashItem };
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
});
