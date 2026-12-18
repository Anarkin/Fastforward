import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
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

suite('What discarding keeps', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('discard-keeps');
  });

  afterAll(() => removeFolder(folder));

  test('brings back the line endings of a line or a whole file where they are the change, as git converts none there, rather than saying so with nothing changed', async () => {
    const repo = await tempRepository(path.join(folder, 'ending-changes'));
    await repo.git('config', 'core.autocrlf', 'false');
    const file = path.join(repo.root, 'a.txt');
    for (const [committed, written, lines, restored] of [
      ['a\r\nb\r\nc\r\n', 'a\nb\nc\n', [1, 2, 3], 'a\r\nb\r\nc\r\n'],
      ['a\nb\nc\n', 'a\r\nb\r\nc\r\n', [1, 2, 3], 'a\nb\nc\n'],
      ['a\nb\r\nc\n', 'a\nb\nc\n', [2], 'a\nb\r\nc\n'],
      ['a\r\nb\r\nc\r\n', 'a\nB\nc\n', [2], 'a\nb\r\nc\n'],
    ] as const) {
      await repo.commit(JSON.stringify([committed, written]), {
        'a.txt': committed,
      });
      fs.writeFileSync(file, written);
      assert.strictEqual(
        await discardLineSelection(
          repo.gitPath,
          repo.root,
          {
            path: 'a.txt',
            selection: { removed: new Set(lines), added: new Set(lines) },
          },
          trashRecorder().trashItem,
        ),
        'applied',
      );
      assert.strictEqual(fs.readFileSync(file, 'utf8'), restored);
    }
  });

  test('keeps in the bin a file dropped from the repository and ignored before it brings back the one of HEAD, as it wrote over it with no copy left', async () => {
    const repo = await tempRepository(path.join(folder, 'dropped'));
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('base', {
      '.gitignore': '.env\n',
      'readme.md': 'readme\n',
    });
    fs.writeFileSync(path.join(repo.root, '.env'), 'SECRET=old\n');
    await repo.git('add', '--force', '.env');
    await repo.git('commit', '-m', 'tracks');
    await repo.git('rm', '--cached', '--quiet', '.env');
    await repo.git('mv', '--force', 'readme.md', 'README.md');
    const env = path.join(repo.root, '.env');
    fs.writeFileSync(env, 'SECRET=mine\n');
    const binned: string[] = [];
    await discardAllChanges(repo.gitPath, repo.root, (file) => {
      binned.push(`${path.basename(file)}: ${fs.readFileSync(file, 'utf8')}`);
      fs.rmSync(file);
      return Promise.resolve();
    });
    assert.deepStrictEqual(binned.toSorted(), [
      '.env: SECRET=mine\n',
      'README.md: readme\n',
    ]);
    assert.strictEqual(fs.readFileSync(env, 'utf8'), 'SECRET=old\n');
    assert.strictEqual(await repo.git('status', '--porcelain'), '');
  });

  test('brings back no deleted file over a repository of its own standing in its place, as it went with its history', async () => {
    const repo = await tempRepository(path.join(folder, 'nested'));
    await repo.commit('base', { lib: 'lib\n' });
    fs.rmSync(path.join(repo.root, 'lib'));
    const nested = await tempRepository(path.join(repo.root, 'lib'));
    fs.writeFileSync(path.join(nested.root, 'work.txt'), 'work\n');
    const { trashed, trashItem } = trashRecorder();
    for (const discard of [
      () => discardUnstagedPaths(repo.gitPath, repo.root, ['lib'], trashItem),
      () => discardAllUnstaged(repo.gitPath, repo.root, trashItem),
      () => discardAllChanges(repo.gitPath, repo.root, trashItem),
    ]) {
      await assert.rejects(discard(), {
        message: plainOf(strings.discard.inTheWay('lib', 'lib/')),
      });
    }
    await nested.commit('work', { 'work.txt': 'work\n' });
    await discardAllChanges(repo.gitPath, repo.root, trashItem);
    assert.deepStrictEqual(trashed, []);
    assert.ok(fs.existsSync(path.join(nested.root, 'work.txt')));
  });

  test('refuses discarding a deleted tracked file obstructed by a directory of untracked files without trashing them', async () => {
    const repo = await tempRepository(path.join(folder, 'obstructed-file'));
    await repo.commit('base', { foo: 'tracked\n' });
    fs.rmSync(path.join(repo.root, 'foo'));
    fs.mkdirSync(path.join(repo.root, 'foo'));
    const secret = path.join(repo.root, 'foo', 'secret.txt');
    fs.writeFileSync(secret, 'keep me\n');
    const { trashed, trashItem } = trashRecorder();

    await assert.rejects(
      discardUnstagedPaths(repo.gitPath, repo.root, ['foo'], trashItem, {
        exact: true,
      }),
      { message: plainOf(strings.discard.inTheWay('foo', 'foo/secret.txt')) },
    );
    assert.deepStrictEqual(trashed, []);
    assert.strictEqual(fs.readFileSync(secret, 'utf8'), 'keep me\n');
  });
});
