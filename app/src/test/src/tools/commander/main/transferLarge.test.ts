import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { run, tree, write } from './transferFixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;
let source: string;
let target: string;

beforeEach(() => {
  folder = tempFolder('transfer large');
  source = path.join(folder, 'source');
  target = path.join(folder, 'target');
  fs.mkdirSync(source);
  fs.mkdirSync(target);
});

afterEach(() => {
  vi.restoreAllMocks();
  removeFolder(folder);
});

const megabyte = 1024 * 1024;

function cloneFailing(code: string): string[] {
  const asked: string[] = [];
  const copyFile = fs.promises.copyFile.bind(fs.promises);
  vi.spyOn(fs.promises, 'copyFile').mockImplementation((from, to, mode = 0) => {
    if ((mode & fs.constants.COPYFILE_FICLONE_FORCE) !== 0) {
      asked.push(path.basename(String(from)));
      return Promise.reject(
        Object.assign(new Error(`${code}: clone refused`), { code }),
      );
    }
    return copyFile(from, to, mode);
  });
  return asked;
}

async function piecesAsked(size: number): Promise<number> {
  const file = path.join(source, `${size}.bin`);
  fs.writeFileSync(file, Buffer.alloc(size, 7));
  let asked = 0;
  await run(
    { sources: [file], target, move: false },
    {
      cloning: false,
      stopped: () => {
        asked += 1;
        return false;
      },
    },
  );
  assert.strictEqual(fs.statSync(path.join(target, `${size}.bin`)).size, size);
  return asked;
}

suite('Transfer of large files', () => {
  test('copies a file of 16 MB or more in pieces, stopping between them when asked, and a smaller one whole at once', async () => {
    const whole = await piecesAsked(16 * megabyte - 1);
    const inPieces = await piecesAsked(16 * megabyte);
    assert.ok(inPieces - whole >= 16, `${whole} ${inPieces}`);
  });

  test('clones a large file where it can, and copies it in pieces where the drive clones none, as on NTFS', async () => {
    write(path.join(source, 'big.bin'), 'b'.repeat(10_000));
    write(path.join(source, 'small.txt'), 'small');
    const asked = cloneFailing('ENOTSUP');

    const { end, failures } = await run(
      {
        sources: [path.join(source, 'big.bin'), path.join(source, 'small.txt')],
        target,
        move: false,
      },
      { piecesFrom: 4000, pieceBytes: 1000 },
    );

    assert.strictEqual(end, 'done');
    assert.deepStrictEqual(failures, []);
    assert.deepStrictEqual(asked, ['big.bin']);
    assert.deepStrictEqual(tree(target), {
      'big.bin': 'b'.repeat(10_000),
      'small.txt': 'small',
    });
  });

  test('fails a large file whose clone finds its part taken rather than copying over it in pieces, leaving nothing of it', async () => {
    write(path.join(source, 'big.bin'), 'b'.repeat(10_000));
    cloneFailing('EEXIST');

    const { failures } = await run(
      { sources: [path.join(source, 'big.bin')], target, move: false },
      { piecesFrom: 4000, pieceBytes: 1000 },
    );

    assert.strictEqual(failures.length, 1);
    assert.deepStrictEqual(tree(target), {});
  });
});
