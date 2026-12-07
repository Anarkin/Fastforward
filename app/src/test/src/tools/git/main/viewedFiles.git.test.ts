import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test, vi } from 'vitest';
import { fsPromises } from '../../../../../lib/main/files';
import {
  maxViewedSize,
  versionCopy,
  viewedFile,
} from '../../../../../tools/git/main/viewedFiles';
import { batchMaxOutput } from '../../../../../tools/git/main/objects';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Repository files', () => {
  let parent: string;
  let gitPath: string;
  let repository: TempRepository;
  let cwd: string;

  beforeAll(async () => {
    parent = tempFolder('files');
    repository = await tempRepository(path.join(parent, 'repository'));
    gitPath = repository.gitPath;
    cwd = repository.root;
    await repository.commit('initial', { 'src/tracked.txt': 'one\n' });
    fs.writeFileSync(path.join(cwd, 'src', 'tracked.txt'), 'two\n');
    fs.writeFileSync(path.join(cwd, 'untracked.txt'), 'new\n');
  });

  afterAll(() => removeFolder(parent));

  test('gives a file to view from the working tree where it is, and from a commit as a copy kept by its blob, written once', async () => {
    const copies = path.join(parent, 'viewed');
    const blob = (
      await repository.git('rev-parse', 'HEAD:src/tracked.txt')
    ).trim();

    assert.deepStrictEqual(
      await viewedFile(gitPath, cwd, 'src/tracked.txt', undefined, copies),
      { kind: 'file', file: path.join(cwd, 'src', 'tracked.txt') },
    );
    const committed = await viewedFile(
      gitPath,
      cwd,
      'src/tracked.txt',
      blob,
      copies,
    );
    assert.deepStrictEqual(committed, {
      kind: 'file',
      file: path.join(copies, blob, 'tracked.txt'),
    });
    assert.strictEqual(
      fs.readFileSync(path.join(copies, blob, 'tracked.txt'), 'utf8'),
      'one\n',
    );
    fs.writeFileSync(path.join(copies, blob, 'tracked.txt'), 'kept');
    await viewedFile(gitPath, cwd, 'src/tracked.txt', blob, copies);
    assert.strictEqual(
      fs.readFileSync(path.join(copies, blob, 'tracked.txt'), 'utf8'),
      'kept',
    );
  });

  test('gives a copy of a blob asked for many times at once, as two copies at once clashed on one file', async () => {
    const copies = path.join(parent, 'viewed-at-once');
    const blob = (
      await repository.git('rev-parse', 'HEAD:src/tracked.txt')
    ).trim();
    const viewed = await Promise.all(
      Array.from({ length: 20 }, () =>
        viewedFile(gitPath, cwd, 'src/tracked.txt', blob, copies),
      ),
    );
    for (const each of viewed) {
      assert.deepStrictEqual(each, {
        kind: 'file',
        file: path.join(copies, blob, 'tracked.txt'),
      });
    }
    assert.deepStrictEqual(fs.readdirSync(path.join(copies, blob)), [
      'tracked.txt',
    ]);
  });

  test('gives a copy of a blob whose name Windows takes no file by, as a file another system named so could not be viewed', async () => {
    const copies = path.join(parent, 'viewed-named');
    const blob = (
      await repository.git('rev-parse', 'HEAD:src/tracked.txt')
    ).trim();
    const viewed = await viewedFile(
      gitPath,
      cwd,
      'src/what?.txt',
      blob,
      copies,
    );
    assert.ok(viewed.kind === 'file');
    assert.strictEqual(
      path.basename(viewed.file),
      process.platform === 'win32' ? 'what_.txt' : 'what?.txt',
    );
    assert.strictEqual(fs.readFileSync(viewed.file, 'utf8'), 'one\n');
  });

  test('gives a copy of a blob whose name Windows keeps for a device or ends in a dot or a space, under a name Windows takes, keeping its extension', async () => {
    const copies = path.join(parent, 'viewed-reserved');
    const blob = (
      await repository.git('rev-parse', 'HEAD:src/tracked.txt')
    ).trim();
    const names = ['aux.c', 'CON', 'com1.txt', 'lpt9', 'notes ', 'ends.'];
    const viewed = await Promise.all(
      names.map((name) =>
        viewedFile(gitPath, cwd, `src/${name}`, blob, copies),
      ),
    );
    assert.deepStrictEqual(
      viewed.map((each) =>
        each.kind === 'file' ? path.basename(each.file) : each.kind,
      ),
      process.platform === 'win32'
        ? ['_aux.c', '_CON', '_com1.txt', '_lpt9', 'notes_', 'ends_']
        : names,
    );
    for (const each of viewed) {
      assert.ok(each.kind === 'file');
      assert.strictEqual(fs.readFileSync(each.file, 'utf8'), 'one\n');
    }
  });

  test('gives no file to view outside the repository, missing from the working tree, or of a blob it does not have', async () => {
    const copies = path.join(parent, 'viewed');
    await assert.rejects(
      viewedFile(gitPath, cwd, '../outside.txt', undefined, copies),
    );
    assert.deepStrictEqual(
      await viewedFile(gitPath, cwd, 'src/missing.txt', undefined, copies),
      { kind: 'missing' },
    );
    assert.deepStrictEqual(
      await viewedFile(gitPath, cwd, 'src/tracked.txt', '1'.repeat(40), copies),
      { kind: 'missing' },
    );
    assert.deepStrictEqual(
      await viewedFile(gitPath, cwd, 'src/tracked.txt', 'not-a-hash', copies),
      { kind: 'missing' },
    );
    assert.ok(!fs.existsSync(path.join(copies, '1'.repeat(40))));
  });

  test('gives no file to view reached through a junction or a linked folder leading out of the repository, as git sees no file there', async () => {
    const outside = path.join(parent, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret\n');
    const link = path.join(cwd, 'out');
    fs.symlinkSync(outside, link, 'junction');
    try {
      assert.deepStrictEqual(
        await viewedFile(
          gitPath,
          cwd,
          'out/secret.txt',
          undefined,
          path.join(parent, 'viewed'),
        ),
        { kind: 'missing' },
      );
    } finally {
      fs.rmSync(link, { force: true, recursive: false });
    }
  });

  test('gives a copy of a file on disk as a version has it, by its path on disk, in a folder gone since too, and nothing outside a repository or for a version it does not take', async () => {
    const copies = path.join(parent, 'versions');
    const head = (await repository.git('rev-parse', 'HEAD')).trim();
    const tracked = path.join(cwd, 'src', 'tracked.txt');
    const copy = await versionCopy(gitPath, tracked, head, copies);
    assert.strictEqual(copy.kind, 'file');
    assert.strictEqual(
      copy.kind === 'file' && fs.readFileSync(copy.file, 'utf8'),
      'one\n',
    );

    const moved = await tempRepository(path.join(parent, 'moved'));
    await moved.commit('old', { 'gone/old.txt': 'old\n' });
    const old = (await moved.git('rev-parse', 'HEAD')).trim();
    await moved.git('rm', '-r', 'gone');
    await moved.git('commit', '-m', 'gone');
    const gone = await versionCopy(
      gitPath,
      path.join(moved.root, 'gone', 'old.txt'),
      old,
      copies,
    );
    assert.strictEqual(
      gone.kind === 'file' && fs.readFileSync(gone.file, 'utf8'),
      'old\n',
    );

    assert.deepStrictEqual(
      await Promise.all([
        versionCopy(gitPath, path.join(parent, 'outside.txt'), head, copies),
        versionCopy(gitPath, tracked, 'main', copies),
        versionCopy(gitPath, path.join(cwd, 'untracked.txt'), head, copies),
      ]),
      [{ kind: 'missing' }, { kind: 'missing' }, { kind: 'missing' }],
    );
  });

  test('deduplicates concurrent writes differing only by case on case-insensitive platforms, cleans up .part on failure, and budgets batch headers above maxViewedSize', async () => {
    assert.ok(batchMaxOutput(1, maxViewedSize) > maxViewedSize + 128);

    const blob = (
      await repository.git('rev-parse', 'HEAD:src/tracked.txt')
    ).trim();
    const failCopies = path.join(parent, 'viewed-fail');
    const renameSpy = vi
      .spyOn(fsPromises, 'rename')
      .mockRejectedValueOnce(new Error('rename failed'));
    try {
      await assert.rejects(
        viewedFile(gitPath, cwd, 'src/tracked.txt', blob, failCopies),
        /rename failed/,
      );
      const dir = path.join(failCopies, blob);
      assert.deepStrictEqual(fs.existsSync(dir) ? fs.readdirSync(dir) : [], []);
    } finally {
      renameSpy.mockRestore();
    }

    if (process.platform === 'win32' || process.platform === 'darwin') {
      const caseCopies = path.join(parent, 'viewed-case');
      const writeSpy = vi.spyOn(fsPromises, 'writeFile');
      try {
        const [upper, lower] = await Promise.all([
          viewedFile(gitPath, cwd, 'src/Tracked.txt', blob, caseCopies),
          viewedFile(gitPath, cwd, 'src/tracked.txt', blob, caseCopies),
        ]);
        assert.strictEqual(upper.kind, 'file');
        assert.strictEqual(lower.kind, 'file');
        assert.strictEqual(writeSpy.mock.calls.length, 1);
      } finally {
        writeSpy.mockRestore();
      }
    }
  });
});
