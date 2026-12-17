import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { crossingDrives, run, write } from './transferFixtures';
import { strings } from '../../../../../lib/shared/strings';
import { unpackedKoffi } from '../../../../../lib/main/unpacked';
import { isDirectoryLinkOnWindows } from '../../../../../tools/commander/main/windowsFileMetadata';
import { isHidden, markHidden } from '../../../../helpers/fileAttributes';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;
let source: string;
let target: string;

beforeEach(() => {
  folder = tempFolder('transfer-safety');
  source = path.join(folder, 'source');
  target = path.join(folder, 'target');
  fs.mkdirSync(source);
  fs.mkdirSync(target);
});

afterEach(() => {
  vi.restoreAllMocks();
  removeFolder(folder);
});

suite('Transfer safety', () => {
  test('detects self-move and descendant-folder cycles via canonical paths even when ino is 0n, without conflating a symlink with its target', async () => {
    const file = write(path.join(source, 'same.txt'), 'keep');
    const dir = path.join(source, 'loop');
    fs.mkdirSync(path.join(dir, 'inner'), { recursive: true });
    write(path.join(dir, 'inner', 'a.txt'), 'a');
    const linkedParent = path.join(folder, 'linked-inner');
    fs.symlinkSync(path.join(dir, 'inner'), linkedParent, 'junction');
    const lstat = fs.promises.lstat.bind(fs.promises);
    vi.spyOn(fs.promises, 'lstat').mockImplementation(
      async (targetPath, options) => {
        const stats = await lstat(targetPath, options);
        if (options?.bigint) {
          return Object.assign(stats, { ino: 0n });
        }
        return stats;
      },
    );

    const selfMove = await run({ sources: [file], target: source, move: true });
    assert.deepStrictEqual(selfMove.failures, [
      `same.txt: ${strings.commander.itselfThere}`,
    ]);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'keep');

    const intoSelf = await run({
      sources: [dir],
      target: linkedParent,
      move: false,
    });
    assert.ok(
      intoSelf.failures.some((failure) =>
        failure.includes(strings.commander.madeByThisCopy),
      ),
    );
  });

  test('never runs chmod through a symlink when overwriting a symlink target and fails cleanly on zero-byte writes in copyInPieces', async () => {
    const src = write(path.join(source, 'item.txt'), 'new');
    const link = write(path.join(target, 'item.txt'), 'placeholder');
    const realLink = fs.realpathSync.native(link);
    const lstat = fs.promises.lstat.bind(fs.promises);
    const lstatSpy = vi
      .spyOn(fs.promises, 'lstat')
      .mockImplementation(async (targetPath, options) => {
        const stats = await lstat(targetPath, options);
        if (String(targetPath) === link || String(targetPath) === realLink) {
          return Object.assign(stats, {
            mode: options?.bigint ? 0o120444n : 0o120444,
            isSymbolicLink: () => true,
            isFile: () => false,
            isDirectory: () => false,
          });
        }
        return stats;
      });
    const chmodSpy = vi.spyOn(fs.promises, 'chmod');
    await run(
      { sources: [src], target, move: false },
      { answers: [{ answer: 'overwrite', all: false }] },
    );
    assert.strictEqual(
      chmodSpy.mock.calls.some(
        ([called]) => String(called) === link || String(called) === realLink,
      ),
      false,
    );
    assert.strictEqual(fs.readFileSync(link, 'utf8'), 'new');
    lstatSpy.mockRestore();
    chmodSpy.mockRestore();

    const big = write(path.join(source, 'zero.bin'), 'x'.repeat(2048));
    const open = fs.promises.open.bind(fs.promises);
    vi.spyOn(fs.promises, 'open').mockImplementation(
      async (targetPath, flags, mode) => {
        const handle = await open(targetPath, flags, mode);
        if (flags === 'wx') {
          vi.spyOn(handle, 'write').mockResolvedValue({
            bytesWritten: 0,
            buffer: '',
          });
        }
        return handle;
      },
    );
    const zeroResult = await run(
      { sources: [big], target, move: false },
      { piecesFrom: 1024, pieceBytes: 512, cloning: false },
    );
    assert.strictEqual(zeroResult.failures.length, 1);
  });

  test('resolves koffi from app.asar.unpacked even when given an app.asar path', () => {
    const fakeAsarRoot = tempFolder('asar-unpacked');
    try {
      const unpackedKoffiDir = path.join(
        fakeAsarRoot,
        'app.asar.unpacked',
        'node_modules',
        'koffi',
      );
      fs.mkdirSync(unpackedKoffiDir, { recursive: true });
      fs.writeFileSync(
        path.join(unpackedKoffiDir, 'package.json'),
        JSON.stringify({ name: 'koffi', main: 'index.js' }),
      );
      fs.writeFileSync(path.join(unpackedKoffiDir, 'index.js'), '');
      const resolved = unpackedKoffi(
        path.join(fakeAsarRoot, 'app.asar', 'dist', 'transferHost.js'),
      );
      assert.strictEqual(
        fs.realpathSync.native(resolved),
        fs.realpathSync.native(path.join(unpackedKoffiDir, 'index.js')),
      );
    } finally {
      removeFolder(fakeAsarRoot);
    }
  });

  test.runIf(process.platform === 'win32')(
    'preserves Windows Hidden attribute, alternate data streams, and broken directory link detection',
    async () => {
      const src = write(path.join(source, 'big.bin'), 'x'.repeat(2048));
      fs.writeFileSync(`${src}:extra`, 'stream-data');
      fs.writeFileSync(
        `${src}:Zone.Identifier`,
        '[ZoneTransfer]\r\nZoneId=3\r\n',
      );
      markHidden(src);
      const goneTarget = path.join(folder, 'gone-dir');
      fs.mkdirSync(goneTarget);
      const brokenJunction = path.join(source, 'broken-junction');
      fs.symlinkSync(goneTarget, brokenJunction, 'junction');
      fs.rmdirSync(goneTarget);
      try {
        await run(
          { sources: [src], target, move: false },
          { piecesFrom: 1024, pieceBytes: 512, cloning: false },
        );
        const copied = path.join(target, 'big.bin');
        assert.strictEqual(isHidden(copied), true);
        assert.strictEqual(
          fs.readFileSync(`${copied}:extra`, 'utf8'),
          'stream-data',
        );
        assert.match(
          fs.readFileSync(`${copied}:Zone.Identifier`, 'utf8'),
          /ZoneId=3/,
        );
        markHidden(copied, false);

        assert.strictEqual(isDirectoryLinkOnWindows(brokenJunction), true);
        const copyBroken = await run({
          sources: [brokenJunction],
          target,
          move: false,
        });
        assert.deepStrictEqual(copyBroken.failures, []);
        assert.ok(
          fs.lstatSync(path.join(target, 'broken-junction')).isSymbolicLink(),
        );
      } finally {
        markHidden(src, false);
      }
    },
  );

  test.runIf(process.platform === 'win32')(
    'overwrites Windows NTFS junctions cleanly without touching link targets and restores on failure',
    async () => {
      const keepDir = path.join(folder, 'keep-dir');
      fs.mkdirSync(keepDir);
      write(path.join(keepDir, 'inside.txt'), 'safe');
      const otherDir = path.join(folder, 'other-dir');
      fs.mkdirSync(otherDir);
      write(path.join(otherDir, 'other.txt'), 'target2');

      const copySrc = write(path.join(source, 'replace-copy.txt'), 'copied');
      const copyDest = path.join(target, 'replace-copy.txt');
      fs.symlinkSync(keepDir, copyDest, 'junction');
      const copyRes = await run(
        { sources: [copySrc], target, move: false },
        { answers: [{ answer: 'overwrite', all: false }] },
      );
      assert.deepStrictEqual(copyRes.failures, []);
      assert.strictEqual(fs.lstatSync(copyDest).isSymbolicLink(), false);
      assert.strictEqual(fs.readFileSync(copyDest, 'utf8'), 'copied');
      assert.strictEqual(
        fs.readFileSync(path.join(keepDir, 'inside.txt'), 'utf8'),
        'safe',
      );

      const moveSrc = write(path.join(source, 'replace-move.txt'), 'moved');
      const moveDest = path.join(target, 'replace-move.txt');
      fs.symlinkSync(keepDir, moveDest, 'junction');
      const moveRes = await run(
        { sources: [moveSrc], target, move: true },
        { answers: [{ answer: 'overwrite', all: false }] },
      );
      assert.deepStrictEqual(moveRes.failures, []);
      assert.strictEqual(fs.existsSync(moveSrc), false);
      assert.strictEqual(fs.lstatSync(moveDest).isSymbolicLink(), false);
      assert.strictEqual(fs.readFileSync(moveDest, 'utf8'), 'moved');
      assert.strictEqual(
        fs.readFileSync(path.join(keepDir, 'inside.txt'), 'utf8'),
        'safe',
      );

      const juncSrc = path.join(source, 'replace-link');
      fs.symlinkSync(otherDir, juncSrc, 'junction');
      const juncDest = path.join(target, 'replace-link');
      fs.symlinkSync(keepDir, juncDest, 'junction');
      const juncCopy = await run(
        { sources: [juncSrc], target, move: false },
        { answers: [{ answer: 'overwrite', all: false }] },
      );
      assert.deepStrictEqual(juncCopy.failures, []);
      assert.strictEqual(fs.lstatSync(juncDest).isSymbolicLink(), true);
      assert.strictEqual(
        fs.realpathSync.native(juncDest),
        fs.realpathSync.native(otherDir),
      );
      assert.strictEqual(
        fs.readFileSync(path.join(keepDir, 'inside.txt'), 'utf8'),
        'safe',
      );

      const juncMoveSrc = path.join(source, 'replace-link-move');
      fs.symlinkSync(otherDir, juncMoveSrc, 'junction');
      const juncMoveDest = path.join(target, 'replace-link-move');
      fs.symlinkSync(keepDir, juncMoveDest, 'junction');
      const juncMove = await run(
        { sources: [juncMoveSrc], target, move: true },
        { answers: [{ answer: 'overwrite', all: false }] },
      );
      assert.deepStrictEqual(juncMove.failures, []);
      assert.strictEqual(fs.existsSync(juncMoveSrc), false);
      assert.strictEqual(fs.lstatSync(juncMoveDest).isSymbolicLink(), true);
      assert.strictEqual(
        fs.realpathSync.native(juncMoveDest),
        fs.realpathSync.native(otherDir),
      );
      assert.strictEqual(
        fs.readFileSync(path.join(keepDir, 'inside.txt'), 'utf8'),
        'safe',
      );

      const goneDir = path.join(folder, 'gone-for-overwrite');
      fs.mkdirSync(goneDir);
      const brokenDest = path.join(target, 'broken-dest.txt');
      fs.symlinkSync(goneDir, brokenDest, 'junction');
      fs.rmdirSync(goneDir);
      const brokenSrc = write(
        path.join(source, 'broken-dest.txt'),
        'over-broken',
      );
      const brokenRes = await run(
        { sources: [brokenSrc], target, move: false },
        { answers: [{ answer: 'overwrite', all: false }] },
      );
      assert.deepStrictEqual(brokenRes.failures, []);
      assert.strictEqual(fs.readFileSync(brokenDest, 'utf8'), 'over-broken');

      const rollbackSrc = write(path.join(source, 'rollback.txt'), 'keep-src');
      const rollbackDest = path.join(target, 'rollback.txt');
      fs.symlinkSync(keepDir, rollbackDest, 'junction');
      let rollbackAttempts = 0;
      let backedUpDuringRetry = false;
      const rollbackRes = await run(
        { sources: [rollbackSrc], target, move: true },
        {
          answers: [{ answer: 'overwrite', all: false }],
          rename: () => {
            rollbackAttempts++;
            if (rollbackAttempts === 2) {
              backedUpDuringRetry =
                !fs.existsSync(rollbackDest) &&
                fs.readdirSync(target).some((entry) => entry.endsWith('.part'));
            }
            const code = rollbackAttempts === 1 ? 'EPERM' : 'EBUSY';
            return Promise.reject(Object.assign(new Error(code), { code }));
          },
        },
      );
      assert.strictEqual(rollbackAttempts, 2);
      assert.strictEqual(backedUpDuringRetry, true);
      assert.strictEqual(rollbackRes.failures.length, 1);
      assert.match(rollbackRes.failures[0] ?? '', /EBUSY/);
      assert.strictEqual(fs.lstatSync(rollbackDest).isSymbolicLink(), true);
      assert.strictEqual(
        fs.realpathSync.native(rollbackDest),
        fs.realpathSync.native(keepDir),
      );
      assert.strictEqual(fs.readFileSync(rollbackSrc, 'utf8'), 'keep-src');
      assert.strictEqual(
        fs.readdirSync(target).some((entry) => entry.endsWith('.part')),
        false,
      );

      const nonLinkSrc = write(path.join(source, 'plain.txt'), 'new-plain');
      const nonLinkDest = write(path.join(target, 'plain.txt'), 'old-plain');
      let nonLinkAttempts = 0;
      const nonLinkRes = await run(
        { sources: [nonLinkSrc], target, move: true },
        {
          answers: [{ answer: 'overwrite', all: false }],
          rename: () => {
            nonLinkAttempts++;
            return Promise.reject(
              Object.assign(new Error('EPERM'), { code: 'EPERM' }),
            );
          },
        },
      );
      assert.strictEqual(nonLinkAttempts, 1);
      assert.strictEqual(nonLinkRes.failures.length, 1);
      assert.strictEqual(fs.readFileSync(nonLinkDest, 'utf8'), 'old-plain');
      assert.strictEqual(
        fs.readdirSync(target).some((entry) => entry.endsWith('.part')),
        false,
      );

      const exdevSrc = write(path.join(source, 'exdev.txt'), 'cross-vol');
      const exdevDest = path.join(target, 'exdev.txt');
      fs.symlinkSync(keepDir, exdevDest, 'junction');
      let exdevAttempts = 0;
      const exdevRes = await run(
        { sources: [exdevSrc], target, move: true },
        {
          answers: [{ answer: 'overwrite', all: false }],
          rename: () => {
            exdevAttempts++;
            const code = exdevAttempts === 1 ? 'EPERM' : 'EXDEV';
            return Promise.reject(Object.assign(new Error(code), { code }));
          },
        },
      );
      assert.strictEqual(exdevAttempts, 2);
      assert.deepStrictEqual(exdevRes.failures, []);
      assert.strictEqual(fs.existsSync(exdevSrc), false);
      assert.strictEqual(fs.lstatSync(exdevDest).isSymbolicLink(), false);
      assert.strictEqual(fs.readFileSync(exdevDest, 'utf8'), 'cross-vol');
      assert.strictEqual(
        fs.readFileSync(path.join(keepDir, 'inside.txt'), 'utf8'),
        'safe',
      );
      assert.strictEqual(
        fs.readdirSync(target).some((entry) => entry.endsWith('.part')),
        false,
      );
    },
  );

  test.runIf(process.platform === 'win32')(
    'keeps a folder hidden as it is copied or moved to another drive, as the .git of a repository copied came out visible',
    async () => {
      for (const move of [false, true]) {
        const hidden = path.join(source, 'repository', '.git');
        fs.mkdirSync(hidden, { recursive: true });
        write(path.join(hidden, 'HEAD'), 'ref');
        markHidden(hidden);
        await run(
          { sources: [path.join(source, 'repository')], target, move },
          {
            rename: crossingDrives,
          },
        );
        const copied = path.join(target, 'repository');
        assert.strictEqual(isHidden(path.join(copied, '.git')), true);
        assert.strictEqual(isHidden(copied), false);
        assert.strictEqual(
          fs.readFileSync(path.join(copied, '.git', 'HEAD'), 'utf8'),
          'ref',
        );
        assert.strictEqual(fs.existsSync(hidden), !move);
        fs.rmSync(copied, { recursive: true, force: true });
      }
    },
  );

  test('asks nothing of a file already there once it was told to stop, as its question could not be closed anymore', async () => {
    const from = write(path.join(source, 'a.txt'), 'new');
    write(path.join(target, 'a.txt'), 'old');
    let looked = 0;
    const { end, clashes } = await run(
      { sources: [from], target, move: false },
      {
        stopped: () => {
          looked += 1;
          return looked > 1;
        },
      },
    );
    assert.strictEqual(end, 'stopped');
    assert.deepStrictEqual(clashes, []);
    assert.strictEqual(
      fs.readFileSync(path.join(target, 'a.txt'), 'utf8'),
      'old',
    );
  });

  test('refuses root or dot-dot basenames directly inside Transfer.targetOf', async () => {
    const nested = path.join(source, 'nested');
    fs.mkdirSync(nested);
    write(path.join(source, 'escape.txt'), 'stay');
    const dotDot = `${nested}${path.sep}..`;
    const dotDotRes = await run({
      sources: [dotDot],
      target,
      move: false,
    });
    assert.strictEqual(dotDotRes.failures.length, 1);
    assert.strictEqual(fs.existsSync(path.join(folder, 'escape.txt')), false);

    const rootRes = await run({
      sources: [path.parse(folder).root],
      target,
      move: false,
    });
    assert.strictEqual(rootRes.failures.length, 1);

    if (process.platform === 'win32') {
      const shareRootRes = await run({
        sources: ['\\\\server\\share'],
        target,
        move: false,
      });
      assert.deepStrictEqual(shareRootRes.failures, [
        `\\\\server\\share: ${strings.commander.notCopied}`,
      ]);
    } else {
      const backslashFile = write(path.join(source, 'a\\b.txt'), 'ok');
      const backslashRes = await run({
        sources: [backslashFile],
        target,
        move: false,
      });
      assert.deepStrictEqual(backslashRes.failures, []);
      assert.strictEqual(
        fs.readFileSync(path.join(target, 'a\\b.txt'), 'utf8'),
        'ok',
      );
    }
  });

  test('preserves a pre-existing colliding .part file on EEXIST during copyFile and copyLink', async () => {
    const src = write(path.join(source, 'item.txt'), 'fresh');
    const takenPart = write(path.join(target, '.taken.part'), 'do-not-delete');
    const res = await run(
      { sources: [src], target, move: false },
      { partOf: () => takenPart },
    );
    assert.strictEqual(res.failures.length, 1);
    assert.strictEqual(fs.readFileSync(takenPart, 'utf8'), 'do-not-delete');

    let tries = 0;
    const retryRes = await run(
      { sources: [src], target, move: false },
      {
        partOf: (dest) =>
          ++tries === 1
            ? takenPart
            : path.join(path.dirname(dest), '.free-retry.part'),
      },
    );
    assert.deepStrictEqual(retryRes.failures, []);
    assert.strictEqual(fs.readFileSync(takenPart, 'utf8'), 'do-not-delete');
    assert.strictEqual(
      fs.readFileSync(path.join(target, 'item.txt'), 'utf8'),
      'fresh',
    );

    const linkTarget = path.join(folder, 'link-dir');
    fs.mkdirSync(linkTarget);
    const linkSrc = path.join(source, 'j');
    const linkDest = path.join(target, 'j');
    fs.symlinkSync(linkTarget, linkSrc, 'junction');
    fs.symlinkSync(linkTarget, linkDest, 'junction');
    const linkRes = await run(
      { sources: [linkSrc], target, move: false },
      {
        answers: [{ answer: 'overwrite', all: false }],
        partOf: () => takenPart,
      },
    );
    assert.strictEqual(linkRes.failures.length, 1);
    assert.strictEqual(fs.readFileSync(takenPart, 'utf8'), 'do-not-delete');
  });

  test('reports non-empty-unrelated rmdir errors during cross-device folder moves while ignoring ENOTEMPTY when children remain', async () => {
    const dir = path.join(source, 'empty');
    fs.mkdirSync(dir);
    const realRmdir = fs.promises.rmdir.bind(fs.promises);
    vi.spyOn(fs.promises, 'rmdir').mockImplementation(async (candidate) => {
      if (candidate === dir) {
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      }
      return realRmdir(candidate);
    });
    const busyRes = await run(
      { sources: [dir], target, move: true },
      { rename: crossingDrives },
    );
    assert.strictEqual(busyRes.failures.length, 1);
    assert.match(busyRes.failures[0] ?? '', /busy/i);
    vi.restoreAllMocks();

    const keptDir = path.join(source, 'partial');
    fs.mkdirSync(keptDir);
    write(path.join(keptDir, 'clash.txt'), 'new');
    fs.mkdirSync(path.join(target, 'partial'));
    write(path.join(target, 'partial', 'clash.txt'), 'old');
    const partialRes = await run(
      { sources: [keptDir], target, move: true },
      {
        rename: crossingDrives,
        answers: [{ answer: 'skip', all: false }],
      },
    );
    assert.deepStrictEqual(partialRes.failures, []);
    assert.strictEqual(fs.existsSync(keptDir), true);
  });
});
