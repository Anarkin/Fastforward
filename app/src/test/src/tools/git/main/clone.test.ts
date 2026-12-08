import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  cloneTargetProblem,
  cloneUrlProblem,
  cloningFolder,
  placeClone,
  progressOf,
  progressReader,
  removeClone,
} from '../../../../../tools/git/main/clone';
import { isLocalShare } from '../../../../../lib/main/paths';
import { strings } from '../../../../../lib/shared/strings';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import type { CloneProgress } from '../../../../../tools/git/shared/clone';

const trustedNas = (server: string) => server === 'nas';

suite('Clone progress', () => {
  test("reads the phase, percent and what git says beside them from git's progress lines, from the remote's too", () => {
    assert.deepStrictEqual(
      progressOf('Receiving objects:  45% (450/1000), 1.20 MiB | 600.00 KiB/s'),
      {
        phase: 'Receiving objects',
        percent: 45,
        detail: '1.20 MiB | 600.00 KiB/s',
      },
    );
    assert.deepStrictEqual(
      progressOf(
        'Receiving objects: 100% (1000/1000), 2.50 MiB | 1.20 MiB/s, done.',
      ),
      {
        phase: 'Receiving objects',
        percent: 100,
        detail: '2.50 MiB | 1.20 MiB/s',
      },
    );
    assert.deepStrictEqual(progressOf('Resolving deltas:  30% (30/100)'), {
      phase: 'Resolving deltas',
      percent: 30,
    });
    assert.deepStrictEqual(
      progressOf('remote: Compressing objects: 100% (5/5), done.'),
      { phase: 'Compressing objects', percent: 100 },
    );
  });

  test('reads nothing from lines without a percent', () => {
    for (const line of [
      '',
      "Cloning into 'app'...",
      'remote: Enumerating objects: 10, done.',
      'fatal: repository not found',
    ]) {
      assert.strictEqual(progressOf(line), undefined, line);
    }
  });

  test('reads the lines git ends with a carriage return or a newline, however the output is cut, keeping a character split between chunks', () => {
    const read: CloneProgress[] = [];
    const take = progressReader((progress) => read.push(progress));
    const output = Buffer.from(
      "Cloning into 'app'...\nReceiéving objects:  10% (1/10)\rReceiving objects:  20% (2/10)\rUpdating files: 100% (3/3), done.\n",
    );
    const split = output.indexOf(0xa9);
    take(output.subarray(0, split));
    take(output.subarray(split, split + 30));
    take(output.subarray(split + 30));
    assert.deepStrictEqual(read, [
      { phase: 'Receiéving objects', percent: 10 },
      { phase: 'Receiving objects', percent: 20 },
      { phase: 'Updating files', percent: 100 },
    ]);
  });
});

suite('Putting a clone in place', () => {
  test('puts the folder cloned into where the clone was to go, in place of an empty folder too', async () => {
    const folder = tempFolder('placing-clone');
    try {
      for (const [name, emptyThere] of [
        ['missing', false],
        ['empty', true],
      ] as const) {
        const target = path.join(folder, name);
        if (emptyThere) {
          fs.mkdirSync(target);
        }
        const cloned = cloningFolder(target);
        fs.mkdirSync(path.join(cloned, '.git'), { recursive: true });
        assert.strictEqual(await placeClone(cloned, target), true);
        assert.deepStrictEqual(fs.readdirSync(target), ['.git']);
        assert.strictEqual(fs.existsSync(cloned), false);
      }
    } finally {
      removeFolder(folder);
    }
  });

  test('leaves the clone where it was made once something took its place meanwhile, as putting it there would delete what was put there', async () => {
    const folder = tempFolder('placing-clone-taken');
    try {
      const target = path.join(folder, 'app');
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(target, 'kept.txt'), 'kept');
      const cloned = cloningFolder(target);
      fs.mkdirSync(path.join(cloned, '.git'), { recursive: true });
      assert.strictEqual(await placeClone(cloned, target), false);
      assert.deepStrictEqual(fs.readdirSync(target), ['kept.txt']);
      assert.deepStrictEqual(fs.readdirSync(cloned), ['.git']);
    } finally {
      removeFolder(folder);
    }
  });

  test('leaves the clone where it was made once a file took its place meanwhile, as Windows renames a folder over a file and deleted it', async () => {
    const folder = tempFolder('placing-clone-file');
    try {
      const target = path.join(folder, 'app');
      fs.writeFileSync(target, 'a file of that name');
      const cloned = cloningFolder(target);
      fs.mkdirSync(path.join(cloned, '.git'), { recursive: true });
      assert.strictEqual(await placeClone(cloned, target), false);
      assert.strictEqual(
        fs.readFileSync(target, 'utf8'),
        'a file of that name',
      );
      assert.deepStrictEqual(fs.readdirSync(cloned), ['.git']);
    } finally {
      removeFolder(folder);
    }
  });

  test('rejects relative, drive-relative, NUL-containing, device, and untrusted UNC folders before touching the filesystem, while allowing WSL and trusted shares', async () => {
    for (const badWin of [
      '',
      'relative',
      'C:relative',
      '\\Windows',
      '/Windows',
      'C:\\bad\0path',
      '\\\\?\\C:\\temp',
      '\\\\.\\pipe\\x',
      '\\\\attacker\\share',
      '//attacker/share',
      '\\\\wsl$\\Ubuntu\\home',
    ]) {
      assert.deepStrictEqual(
        await cloneTargetProblem(badWin, 'app', () => false, 'win32'),
        strings.clone.notFullPath(badWin),
        badWin,
      );
    }
    assert.strictEqual(isLocalShare('wsl.localhost'), true);
    assert.strictEqual(isLocalShare('WSL$'), false);
    assert.strictEqual(isLocalShare('attacker'), false);

    for (const badPosix of [
      '',
      'relative',
      'C:/temp',
      '//attacker/share',
      '/bad\0path',
    ]) {
      assert.deepStrictEqual(
        await cloneTargetProblem(badPosix, 'app', () => false, 'darwin'),
        strings.clone.notFullPath(badPosix),
        badPosix,
      );
    }
  });

  test('rejects remote helpers, unsupported schemes, device paths, and untrusted UNC or file:// share URLs while allowing safe URLs and trusted shares', () => {
    for (const okWin of [
      'https://github.com/org/repo.git',
      'http://127.0.0.1:8080/repo.git',
      'ssh://git@example.com/repo.git',
      'git://example.com/repo.git',
      'git@github.com:org/repo.git',
      'file:///C:/Code/repo',
      'C:\\Code\\repo',
      '\\\\nas\\work\\repo.git',
      'file://nas/work/repo.git',
    ]) {
      assert.strictEqual(
        cloneUrlProblem(okWin, trustedNas, 'win32'),
        undefined,
        okWin,
      );
    }
    for (const badWin of [
      'fd::7/repo',
      'custom::payload',
      '::payload',
      'ftp://example.com/repo.git',
      'file:C:/Code/repo',
      'file://localhost/C:/Code/repo',
      'file://l\tocalhost/C:/Code/repo',
      '\\\\attacker\\share\\repo.git',
      '//attacker/share/repo.git',
      'file://attacker/share/repo.git',
      'file://\\\\attacker\\share\\repo.git',
      'file://./pipe/x',
      'file:///C:/Code/repo?q=1',
      'file://user:pass@localhost/C:/Code/repo',
      '\\\\.\\C:\\repo',
      '\\\\?\\C:\\repo',
      'https://example.com/a\0b',
    ]) {
      assert.strictEqual(
        cloneUrlProblem(badWin, trustedNas, 'win32'),
        strings.clone.urlUnsupported,
        badWin,
      );
    }
    for (const okPosix of [
      'https://github.com/org/repo.git',
      'file:///srv/git/repo.git',
      'file://localhost/srv/git/repo.git',
      '/srv/git/repo.git',
    ]) {
      assert.strictEqual(
        cloneUrlProblem(okPosix, trustedNas, 'darwin'),
        undefined,
        okPosix,
      );
    }
    for (const badPosix of [
      'file:/srv/git/repo.git',
      'file://l\tocalhost/srv/git/repo.git',
      'file://attacker/share/repo.git',
      'file:////attacker/share/repo.git',
      '//attacker/share/repo.git',
      '\\\\nas\\work\\repo.git',
      'fd::7/repo',
      '::payload',
    ]) {
      assert.strictEqual(
        cloneUrlProblem(badPosix, trustedNas, 'darwin'),
        strings.clone.urlUnsupported,
        badPosix,
      );
    }
  });

  test('removes a partial clone containing read-only packfiles and read-only directories', async () => {
    const folder = tempFolder('remove-readonly-clone');
    const cloned = path.join(folder, '.app.cloning-1234');
    const packDir = path.join(cloned, '.git', 'objects', 'pack');
    try {
      fs.mkdirSync(packDir, { recursive: true });
      const pack = path.join(packDir, 'pack-1.pack');
      fs.writeFileSync(pack, 'packdata');
      fs.chmodSync(pack, 0o444);
      fs.chmodSync(packDir, 0o555);

      await removeClone(cloned);
      assert.strictEqual(fs.existsSync(cloned), false);
    } finally {
      try {
        fs.chmodSync(packDir, 0o755);
      } catch {}
      removeFolder(folder);
    }
  });

  test('rejects a symlink target pointing to an empty directory and does not delete it during placeClone', async () => {
    const folder = tempFolder('clone-symlink-target');
    try {
      const realEmpty = path.join(folder, 'real-empty');
      const linkTarget = path.join(folder, 'app');
      fs.mkdirSync(realEmpty);
      fs.symlinkSync(
        realEmpty,
        linkTarget,
        process.platform === 'win32' ? 'junction' : 'dir',
      );

      assert.deepStrictEqual(
        await cloneTargetProblem(folder, 'app'),
        strings.clone.taken(linkTarget),
      );

      const cloned = cloningFolder(linkTarget);
      fs.mkdirSync(path.join(cloned, '.git'), { recursive: true });
      assert.strictEqual(await placeClone(cloned, linkTarget), false);
      assert.strictEqual(fs.lstatSync(linkTarget).isSymbolicLink(), true);
    } finally {
      removeFolder(folder);
    }
  });
});
