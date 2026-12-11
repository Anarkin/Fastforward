import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  applyLineSelection,
  stageAll,
  stagePaths,
  unstageAll,
  unstagePaths,
} from '../../../../../tools/git/main/indexOps';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;
let repo: TempRepository;

const indexBlob = (file: string) =>
  repo.git('show', `:${file}`).catch(() => undefined);

const status = async () =>
  (await repo.git('status', '--porcelain=v1', '-uall'))
    .split('\n')
    .filter((line) => line !== '');

const write = (file: string, content: string | Buffer) => {
  const full = path.join(repo.root, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
};

beforeEach(async () => {
  folder = tempFolder('index-ops');
  repo = await tempRepository(path.join(folder, 'repo'));
});

afterEach(() => {
  removeFolder(folder);
});

suite('Git staging and unstaging operations', () => {
  test('stages and unstages individual files, folders, deleted folders, and all changes', async () => {
    await repo.commit('initial', {
      'src/a.txt': 'a1\n',
      'src/b.txt': 'b1\n',
      'other/c.txt': 'c1\n',
      'gone/d.txt': 'd1\n',
    });
    write('src/a.txt', 'a2\n');
    write('src/new.txt', 'n1\n');
    write('other/c.txt', 'c2\n');
    fs.rmSync(path.join(repo.root, 'gone'), { recursive: true });

    await stagePaths(repo.gitPath, repo.root, ['src']);
    assert.deepStrictEqual(await status(), [
      ' D gone/d.txt',
      ' M other/c.txt',
      'M  src/a.txt',
      'A  src/new.txt',
    ]);

    await stagePaths(repo.gitPath, repo.root, ['gone']);
    assert.deepStrictEqual(await status(), [
      'D  gone/d.txt',
      ' M other/c.txt',
      'M  src/a.txt',
      'A  src/new.txt',
    ]);

    await unstagePaths(repo.gitPath, repo.root, ['src']);
    assert.deepStrictEqual(await status(), [
      'D  gone/d.txt',
      ' M other/c.txt',
      ' M src/a.txt',
      '?? src/new.txt',
    ]);

    await stageAll(repo.gitPath, repo.root);
    assert.deepStrictEqual(await status(), [
      'D  gone/d.txt',
      'M  other/c.txt',
      'M  src/a.txt',
      'A  src/new.txt',
    ]);

    await unstageAll(repo.gitPath, repo.root);
    assert.deepStrictEqual(await status(), [
      ' D gone/d.txt',
      ' M other/c.txt',
      ' M src/a.txt',
      '?? src/new.txt',
    ]);
  });

  test('stages and unstages files, folders, and all changes on an unborn branch with no commits yet', async () => {
    write('src/a.txt', 'a\n');
    write('src/b.txt', 'b\n');
    write('top.txt', 'top\n');

    await stageAll(repo.gitPath, repo.root);
    assert.deepStrictEqual(await status(), [
      'A  src/a.txt',
      'A  src/b.txt',
      'A  top.txt',
    ]);

    await unstagePaths(repo.gitPath, repo.root, ['src']);
    assert.deepStrictEqual(await status(), [
      'A  top.txt',
      '?? src/a.txt',
      '?? src/b.txt',
    ]);

    await unstageAll(repo.gitPath, repo.root);
    assert.deepStrictEqual(await status(), [
      '?? src/a.txt',
      '?? src/b.txt',
      '?? top.txt',
    ]);
  });

  test('treats glob metacharacters and leading dashes in filenames literally and rejects paths outside the repository', async () => {
    await repo.commit('initial', { '[ab].txt': '1\n', '-flag.txt': '1\n' });
    write('[ab].txt', '2\n');
    write('-flag.txt', '2\n');
    write('a.txt', 'untracked\n');

    await stagePaths(repo.gitPath, repo.root, ['[ab].txt', '-flag.txt']);
    assert.deepStrictEqual(await status(), [
      'M  -flag.txt',
      'M  [ab].txt',
      '?? a.txt',
    ]);

    await unstagePaths(repo.gitPath, repo.root, ['[ab].txt', '-flag.txt']);
    assert.deepStrictEqual(await status(), [
      ' M -flag.txt',
      ' M [ab].txt',
      '?? a.txt',
    ]);

    await assert.rejects(
      stagePaths(repo.gitPath, repo.root, ['../escape.txt']),
    );
  });

  test('stages and unstages selected lines across multiple hunks without modifying the working tree', async () => {
    const initial = [
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      '11',
      '12',
      '',
    ].join('\n');
    await repo.commit('initial', { 'lines.txt': initial });
    const modified = [
      '1',
      'TWO',
      'THREE',
      '4',
      '5',
      '6',
      '7',
      '8',
      '9',
      '10',
      'ELEVEN',
      'TWELVE',
      '',
    ].join('\n');
    write('lines.txt', modified);

    const stagedFirst = await applyLineSelection(repo.gitPath, repo.root, {
      path: 'lines.txt',
      area: 'unstaged',
      selection: { removed: new Set([2, 11]), added: new Set([2, 11]) },
    });
    assert.strictEqual(stagedFirst, 'applied');
    assert.strictEqual(
      await indexBlob('lines.txt'),
      [
        '1',
        'TWO',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        'ELEVEN',
        '12',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'lines.txt'), 'utf8'),
      modified,
    );

    const unstagedSecondHunk = await applyLineSelection(
      repo.gitPath,
      repo.root,
      {
        path: 'lines.txt',
        area: 'staged',
        selection: { removed: new Set([11]), added: new Set([11]) },
      },
    );
    assert.strictEqual(unstagedSecondHunk, 'applied');
    assert.strictEqual(
      await indexBlob('lines.txt'),
      [
        '1',
        'TWO',
        '3',
        '4',
        '5',
        '6',
        '7',
        '8',
        '9',
        '10',
        '11',
        '12',
        '',
      ].join('\n'),
    );
  });

  test('partially stages lines from an untracked file and partially or fully unstages them', async () => {
    await repo.commit('initial', { 'base.txt': 'base\n' });
    write('brand-new.txt', 'alpha\nbeta\ngamma\n');

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'brand-new.txt',
        area: 'unstaged',
        selection: { removed: new Set(), added: new Set([1, 3]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('brand-new.txt'), 'alpha\ngamma\n');

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'brand-new.txt',
        area: 'staged',
        selection: { removed: new Set(), added: new Set([2]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('brand-new.txt'), 'alpha\n');

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'brand-new.txt',
        area: 'staged',
        selection: { removed: new Set(), added: new Set([1]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('brand-new.txt'), undefined);
  });

  test('partially and fully stages deletions from a deleted file', async () => {
    await repo.commit('initial', { 'del.txt': 'one\ntwo\nthree\n' });
    fs.rmSync(path.join(repo.root, 'del.txt'));

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'del.txt',
        area: 'unstaged',
        selection: { removed: new Set([2]), added: new Set() },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('del.txt'), 'one\nthree\n');

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'del.txt',
        area: 'unstaged',
        selection: { removed: new Set([1, 2]), added: new Set() },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('del.txt'), undefined);
  });

  test('partially unstages lines of a staged rename while keeping the rename intact', async () => {
    await repo.commit('initial', {
      'old.txt': 'a\nb\nc\nd\ne\nf\ng\n',
    });
    fs.rmSync(path.join(repo.root, 'old.txt'));
    write('new.txt', 'a\nB\nc\nd\ne\nf\ng\n');
    await stageAll(repo.gitPath, repo.root);

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'new.txt',
        oldPath: 'old.txt',
        area: 'staged',
        selection: { removed: new Set([2]), added: new Set([2]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('old.txt'), undefined);
    assert.strictEqual(await indexBlob('new.txt'), 'a\nb\nc\nd\ne\nf\ng\n');
  });

  test('preserves CRLF and handles no-newline-at-EOF when staging lines', async () => {
    await repo.git('config', 'core.autocrlf', 'false');
    await repo.commit('initial', {
      'crlf.txt': 'a\r\nb\r\nc\r\n',
      'noeol.txt': 'first',
    });
    write('crlf.txt', 'a\r\nB\r\nC\r\n');
    write('noeol.txt', 'first\nsecond\n');

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'crlf.txt',
        area: 'unstaged',
        selection: { removed: new Set([2]), added: new Set([2]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('crlf.txt'), 'a\r\nB\r\nc\r\n');

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'noeol.txt',
        area: 'unstaged',
        selection: { removed: new Set(), added: new Set([2]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('noeol.txt'), 'first\nsecond\n');
  });

  test('rejects applying lines when expected blob hashes no longer match', async () => {
    await repo.commit('initial', { 'stale.txt': 'one\ntwo\n' });
    write('stale.txt', 'one\nTWO\n');

    const result = await applyLineSelection(repo.gitPath, repo.root, {
      path: 'stale.txt',
      area: 'unstaged',
      selection: { removed: new Set([2]), added: new Set([2]) },
      blobs: {
        old: '0000000000000000000000000000000000000001',
        new: '0000000000000000000000000000000000000002',
      },
    });
    assert.strictEqual(result, 'stale');
    assert.strictEqual(await indexBlob('stale.txt'), 'one\ntwo\n');
  });

  test('partially unstages a renamed file with spaces, stages an untracked file named -, and rejects directories and symlinked parent paths', async () => {
    await repo.commit('initial', {
      'old name.txt': 'a\nb\nc\nd\ne\nf\ng\n',
      'dir/one.txt': '1\n',
    });
    fs.rmSync(path.join(repo.root, 'old name.txt'));
    write('new name.txt', 'a\nB\nc\nd\ne\nf\ng\n');
    await stageAll(repo.gitPath, repo.root);

    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'new name.txt',
        oldPath: 'old name.txt',
        area: 'staged',
        selection: { removed: new Set([2]), added: new Set([2]) },
      }),
      'applied',
    );
    assert.strictEqual(
      await indexBlob('new name.txt'),
      'a\nb\nc\nd\ne\nf\ng\n',
    );

    write('dir/one.txt', '2\n');
    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'dir',
        area: 'unstaged',
        selection: { removed: new Set([1]), added: new Set([1]) },
      }),
      'empty',
    );
    assert.strictEqual(await indexBlob('dir/one.txt'), '1\n');

    write('-', 'dash1\ndash2\n');
    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: '-',
        area: 'unstaged',
        selection: { removed: new Set(), added: new Set([1]) },
      }),
      'applied',
    );
    assert.strictEqual(await indexBlob('-'), 'dash1\n');

    const outside = path.join(folder, 'outside');
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret\n');
    const linkDir = path.join(repo.root, 'escape-dir');
    try {
      fs.symlinkSync(
        outside,
        linkDir,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }
    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'escape-dir/secret.txt',
        area: 'unstaged',
        selection: { removed: new Set(), added: new Set([1]) },
      }),
      'empty',
    );
    assert.strictEqual(await indexBlob('escape-dir/secret.txt'), undefined);
  });

  test('rejects .git/* and ignored files in applyLineSelection and preserves MERGE_HEAD and conflicts in unstageAll and unstagePaths', async () => {
    await repo.commit('base', {
      '.gitignore': '*.env\n',
      'dir/conflict.txt': 'base\n',
      'dir/staged.txt': 's1\n',
      'top.txt': 't1\n',
    });
    write('secret.env', 'SECRET=1\n');
    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: '.git/HEAD',
        area: 'unstaged',
        selection: { removed: new Set(), added: new Set([1]) },
      }),
      'empty',
    );
    assert.strictEqual(
      await applyLineSelection(repo.gitPath, repo.root, {
        path: 'secret.env',
        area: 'unstaged',
        selection: { removed: new Set(), added: new Set([1]) },
      }),
      'empty',
    );
    assert.strictEqual(await indexBlob('secret.env'), undefined);

    await repo.git('checkout', '-b', 'side');
    await repo.commit('side', { 'dir/conflict.txt': 'side\n' });
    await repo.git('checkout', '-');
    await repo.commit('main', { 'dir/conflict.txt': 'main\n' });
    await assert.rejects(repo.git('merge', 'side'));
    write('dir/staged.txt', 's2\n');
    write('top.txt', 't2\n');
    await stagePaths(repo.gitPath, repo.root, ['dir/staged.txt', 'top.txt']);

    await unstagePaths(repo.gitPath, repo.root, ['dir']);
    assert.strictEqual(await indexBlob('dir/staged.txt'), 's1\n');
    assert.strictEqual(await indexBlob('top.txt'), 't2\n');
    assert.ok(fs.existsSync(path.join(repo.root, '.git', 'MERGE_HEAD')));
    assert.notStrictEqual((await repo.git('ls-files', '-u')).trim(), '');

    await unstageAll(repo.gitPath, repo.root);
    assert.strictEqual(await indexBlob('top.txt'), 't1\n');
    assert.ok(fs.existsSync(path.join(repo.root, '.git', 'MERGE_HEAD')));
    assert.notStrictEqual((await repo.git('ls-files', '-u')).trim(), '');
  });

  test('stages and unstages path lists exceeding the Windows 32 KB command-line limit on unborn and committed branches', async () => {
    const dir =
      'many-paths-alpha-0123456789/beta-0123456789/gamma-0123456789/delta-0123456789/epsilon-0123456789';
    fs.mkdirSync(path.join(repo.root, dir), { recursive: true });
    const overlapDir = 'overlap-dir';
    const overlapFile = `${overlapDir}/shared.txt`;
    write(overlapFile, 'overlap-v1\n');
    const paths: string[] = [];
    for (let i = 0; i < 290; i++) {
      const rel = `${dir}/entry-padding-${String(i).padStart(4, '0')}.txt`;
      paths.push(rel);
      fs.writeFileSync(path.join(repo.root, rel), `v1-${i}\n`);
    }
    const untouched = `${dir}/untouched.txt`;
    fs.writeFileSync(path.join(repo.root, untouched), 'stay\n');
    const scoped = [overlapDir, ...paths, overlapFile];
    assert.ok(scoped.join(' ').length > 34_000);

    await stagePaths(repo.gitPath, repo.root, scoped);
    const stagedUnborn = (await repo.git('diff', '--cached', '--name-only'))
      .split('\n')
      .filter(Boolean);
    assert.strictEqual(stagedUnborn.length, paths.length + 1);
    assert.strictEqual(stagedUnborn.includes(untouched), false);

    await unstagePaths(repo.gitPath, repo.root, scoped);
    assert.strictEqual(
      (await repo.git('diff', '--cached', '--name-only')).trim(),
      '',
    );

    await stagePaths(repo.gitPath, repo.root, scoped);
    await repo.git('commit', '-m', 'base-many');
    write(overlapFile, 'overlap-v2\n');
    for (let i = 0; i < paths.length; i++) {
      fs.writeFileSync(path.join(repo.root, paths[i]), `v2-${i}\n`);
    }

    await stagePaths(repo.gitPath, repo.root, scoped);
    assert.strictEqual(
      (await repo.git('diff', '--cached', '--name-only'))
        .split('\n')
        .filter(Boolean).length,
      paths.length + 1,
    );

    await unstagePaths(repo.gitPath, repo.root, scoped);
    assert.strictEqual(
      (await repo.git('diff', '--cached', '--name-only')).trim(),
      '',
    );
    assert.strictEqual(
      (await repo.git('diff', '--name-only')).split('\n').filter(Boolean)
        .length,
      paths.length + 1,
    );
  }, 20_000);

  test('refuses partial line staging when old and new file encodings differ so raw bytes are never spliced across encodings', async () => {
    await repo.commit('base', { 'mixed.txt': 'café\nline2\n' });
    fs.writeFileSync(
      path.join(repo.root, 'mixed.txt'),
      Buffer.from([
        0x63, 0x61, 0x66, 0xe9, 0x0a, 0x6c, 0x69, 0x6e, 0x65, 0x32, 0x20, 0x78,
        0x0a,
      ]),
    );
    const result = await applyLineSelection(repo.gitPath, repo.root, {
      path: 'mixed.txt',
      area: 'unstaged',
      selection: { removed: new Set(), added: new Set([2]) },
    });
    assert.strictEqual(result, 'empty');
    assert.strictEqual(await indexBlob('mixed.txt'), 'café\nline2\n');
  });
});
