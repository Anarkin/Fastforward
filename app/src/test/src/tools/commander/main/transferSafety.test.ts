import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { run, write } from './transferFixtures';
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
});
