import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, test } from 'vitest';
import { discardAllChanges } from '../../../../../tools/git/main/discardOps';
import { repositoryIgnoresCase } from '../../../../../tools/git/main/refOps';
import { tempRepository } from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { trashRecorder } from './trashRecorder';

async function makeNestedRepo(at: string) {
  const nested = await tempRepository(at);
  await nested.git('config', 'core.autocrlf', 'false');
  await nested.commit('sub1', { 'lib.txt': 'v1\n' });
  return nested;
}

describe('discardOps obstacle and casing guards', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('discard-obstacles');
  });

  afterAll(() => {
    removeFolder(folder);
  });

  test('refuses differently-cased obstructing directory with ignored or untracked files and trashes differently-cased dropped ignored files on case-insensitive filesystems', async () => {
    const repo = await tempRepository(path.join(folder, 'casing'));
    await repo.git('config', 'core.autocrlf', 'false');
    if (!(await repositoryIgnoresCase(repo.gitPath, repo.root))) {
      return;
    }
    await repo.commit('base', {
      foo: 'tracked-foo\n',
      'Config.json': 'tracked-config\n',
    });
    await repo.commit('ignore', {
      '.gitignore': '*.log\nconfig.json\n',
    });

    await repo.git('rm', '-f', 'foo');
    fs.mkdirSync(path.join(repo.root, 'FOO'));
    fs.writeFileSync(path.join(repo.root, 'FOO', 'notes.log'), 'keep-me\n');

    const blockedTrash = trashRecorder();
    await assert.rejects(
      discardAllChanges(repo.gitPath, repo.root, blockedTrash.trashItem),
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'FOO', 'notes.log'), 'utf8'),
      'keep-me\n',
    );
    assert.deepStrictEqual(blockedTrash.trashed, []);

    fs.rmSync(path.join(repo.root, 'FOO'), { recursive: true, force: true });
    await repo.git('restore', '--source=HEAD', '--staged', '--worktree', 'foo');

    await repo.git('rm', '-f', 'Config.json');
    fs.writeFileSync(path.join(repo.root, 'config.json'), 'local-secret\n');

    const droppedTrash = trashRecorder();
    await discardAllChanges(repo.gitPath, repo.root, droppedTrash.trashItem);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'Config.json'), 'utf8'),
      'tracked-config\n',
    );
    assert.ok(
      droppedTrash.trashed.some(
        (trashed) => path.basename(trashed).toLowerCase() === 'config.json',
      ),
    );
  });

  test('does not case-fold dropped ignored files when core.ignorecase is false', async () => {
    const repo = await tempRepository(path.join(folder, 'case-sensitive'));
    await repo.git('config', 'core.autocrlf', 'false');
    const fsIgnoresCase = await repositoryIgnoresCase(repo.gitPath, repo.root);
    await repo.git('config', 'core.ignorecase', 'false');
    await repo.commit('base', { 'Config.json': 'tracked-config\n' });
    await repo.commit('ignore', { '.gitignore': 'config.json\n' });

    await repo.git('rm', '-f', 'Config.json');
    fs.writeFileSync(path.join(repo.root, 'config.json'), 'local-only\n');
    fs.writeFileSync(path.join(repo.root, 'other.txt'), 'untracked\n');

    const droppedTrash = trashRecorder();
    if (fsIgnoresCase) {
      await discardAllChanges(
        repo.gitPath,
        repo.root,
        droppedTrash.trashItem,
      ).catch(() => undefined);
    } else {
      await discardAllChanges(repo.gitPath, repo.root, droppedTrash.trashItem);
      assert.strictEqual(
        fs.readFileSync(path.join(repo.root, 'Config.json'), 'utf8'),
        'tracked-config\n',
      );
      assert.strictEqual(
        fs.readFileSync(path.join(repo.root, 'config.json'), 'utf8'),
        'local-only\n',
      );
    }
    assert.deepStrictEqual(droppedTrash.trashed, [
      path.join(repo.root, 'other.txt'),
    ]);
  });

  test('refuses discarding a deleted HEAD file replaced by a directory holding a staged submodule or unmerged entry', async () => {
    const repo = await tempRepository(path.join(folder, 'staged-sub'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', { foo: 'file\n', bar: 'keep\n' });

    await repo.git('rm', '-f', 'foo');
    fs.mkdirSync(path.join(repo.root, 'foo'));
    await makeNestedRepo(path.join(repo.root, 'foo', 'sub'));
    await repo.git('add', 'foo/sub');

    const subTrash = trashRecorder();
    await assert.rejects(
      discardAllChanges(repo.gitPath, repo.root, subTrash.trashItem),
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'foo', 'sub', 'lib.txt'), 'utf8'),
      'v1\n',
    );
    assert.ok(fs.existsSync(path.join(repo.root, 'foo', 'sub', '.git')));
    assert.deepStrictEqual(subTrash.trashed, []);

    const conflictRepo = await tempRepository(
      path.join(folder, 'unmerged-dir'),
    );
    await conflictRepo.git('config', 'core.autocrlf', 'false');
    await conflictRepo.commit('base', { foo: 'base\n' });
    const blob = (await conflictRepo.git('rev-parse', 'HEAD:foo')).trim();
    await conflictRepo.git('rm', '-f', 'foo');
    fs.mkdirSync(path.join(conflictRepo.root, 'foo'));
    fs.writeFileSync(
      path.join(conflictRepo.root, 'foo', 'conflict.txt'),
      'conflict-work\n',
    );
    const { execFileSync } = await import('node:child_process');
    execFileSync(conflictRepo.gitPath, ['update-index', '--index-info'], {
      cwd: conflictRepo.root,
      input: `100644 ${blob} 2\tfoo/conflict.txt\n100644 ${blob} 3\tfoo/conflict.txt\n`,
    });

    const conflictTrash = trashRecorder();
    await assert.rejects(
      discardAllChanges(
        conflictRepo.gitPath,
        conflictRepo.root,
        conflictTrash.trashItem,
      ),
    );
    assert.strictEqual(
      fs.readFileSync(
        path.join(conflictRepo.root, 'foo', 'conflict.txt'),
        'utf8',
      ),
      'conflict-work\n',
    );
  });
});
