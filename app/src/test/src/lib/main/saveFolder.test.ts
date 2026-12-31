import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { reasonOf } from '../../../../lib/main/reasons';
import {
  freshSaveFile,
  isFullFolder,
  nextSavePath,
  resolvedSaveFolder,
  timestampFileName,
  timestampStem,
} from '../../../../lib/main/saveFolder';
import { strings } from '../../../../lib/shared/strings';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

suite('Save folder and timestamped filenames', () => {
  test('formats local timestamps as YYYY-MM-DD--HH-mm-ss', () => {
    const at = new Date(2026, 0, 12, 19, 57, 52);
    assert.strictEqual(timestampStem(at), '2026-01-12--19-57-52');
    assert.strictEqual(
      timestampFileName('png', at),
      '2026-01-12--19-57-52.png',
    );
  });

  test('falls back to the OS downloads folder when saveFolder is blank and resolves configured paths', () => {
    assert.strictEqual(
      resolvedSaveFolder('', () => 'C:\\Users\\Me\\Downloads'),
      'C:\\Users\\Me\\Downloads',
    );
    assert.strictEqual(
      resolvedSaveFolder('   ', () => '/home/me/Downloads'),
      '/home/me/Downloads',
    );
    assert.strictEqual(
      resolvedSaveFolder('  /tmp/captures  ', () => '/unused'),
      path.resolve('/tmp/captures'),
    );
  });

  test('reads ~ as the home folder and saves nowhere a relative path happens to lead, as ~/Pictures became a folder named ~', () => {
    const home = path.resolve('/home/me');
    const folderOf = (configured: string) =>
      resolvedSaveFolder(
        configured,
        () => 'downloads',
        () => home,
      );
    assert.strictEqual(folderOf('~'), home);
    assert.strictEqual(folderOf('~/Pictures'), path.join(home, 'Pictures'));
    assert.strictEqual(folderOf('Pictures'), 'downloads');
    assert.strictEqual(folderOf('./captures'), 'downloads');
    assert.deepStrictEqual(
      ['', ' ', '~', '~/a', path.resolve('/a'), 'a', './a', '~me'].map(
        isFullFolder,
      ),
      [true, true, true, true, true, false, false, false],
    );
  });

  test.runIf(process.platform === 'win32')(
    'takes a drive alone as its root rather than as no whole path',
    () => {
      assert.ok(isFullFolder('D:'));
      assert.strictEqual(
        resolvedSaveFolder(' D: ', () => 'downloads'),
        'D:\\',
      );
    },
  );

  test('rejects untrusted shares, device paths, drive-relative paths, and NUL bytes as save folders', () => {
    const unsafe = [
      '~/bad\0folder',
      `${path.resolve('/tmp')}\0bad`,
      ...(process.platform === 'win32'
        ? [
            '\\\\attacker.example\\share',
            '//attacker.example/share',
            '\\\\.\\C:\\captures',
            '\\\\?\\C:\\captures',
            'C:captures',
          ]
        : ['//attacker.example/share']),
    ];
    for (const candidate of unsafe) {
      assert.strictEqual(isFullFolder(candidate), false, candidate);
      assert.strictEqual(
        resolvedSaveFolder(candidate, () => 'downloads'),
        'downloads',
        candidate,
      );
    }
    if (process.platform === 'win32') {
      assert.strictEqual(isFullFolder('\\\\wsl.localhost\\Ubuntu\\tmp'), true);
    }
  });

  test('rejects Windows-style ~\\ paths on POSIX so saveFolder cannot resolve outside home', () => {
    const original = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', {
      value: 'linux',
      configurable: true,
    });
    try {
      assert.strictEqual(isFullFolder('~\\Pictures'), false);
      assert.strictEqual(
        resolvedSaveFolder(
          '~\\Pictures',
          () => '/home/me/Downloads',
          () => '/home/me',
        ),
        '/home/me/Downloads',
      );
    } finally {
      if (original !== undefined) {
        Object.defineProperty(process, 'platform', original);
      }
    }
  });

  test('picks the next unused numbered filename when a timestamp already exists', async () => {
    const at = new Date(2026, 11, 10, 23, 36, 0);
    const taken = new Set([
      path.join('/saves', '2026-12-10--23-36-00.png'),
      path.join('/saves', '2026-12-10--23-36-00-2.png'),
    ]);

    const chosen = await nextSavePath('/saves', 'png', {
      at,
      exists: (candidate) => Promise.resolve(taken.has(candidate)),
    });

    assert.strictEqual(
      chosen,
      path.join('/saves', '2026-12-10--23-36-00-3.png'),
    );
  });
});

suite('Fresh files in the save folder', () => {
  test.runIf(process.platform === 'win32')(
    'are named in a drive alone, whose root Windows refuses to make though it is there',
    async () => {
      const drive = path.parse(process.cwd()).root;
      const fresh = await freshSaveFile(
        { saveFolder: () => drive },
        'txt',
        () => false,
      );
      assert.ok('file' in fresh, JSON.stringify(fresh));
      assert.strictEqual(path.dirname(fresh.file), drive);
    },
  );

  let root: string;

  beforeEach(() => {
    root = tempFolder('save-folder');
  });

  afterEach(() => removeFolder(root));

  const at = new Date(2026, 11, 13, 9, 50, 27);

  test('names a file not made yet by the date and time, making the save folder if it is missing, without writing the file', async () => {
    const saves = path.join(root, 'saves');
    const fresh = await freshSaveFile(
      { saveFolder: () => saves, now: () => at },
      'txt',
      () => false,
    );
    const file = path.join(saves, '2026-12-13--09-50-27.txt');
    assert.deepStrictEqual(fresh, { file });
    assert.ok(fs.statSync(saves).isDirectory());
    assert.strictEqual(fs.existsSync(file), false);
  });

  test('skips the names of files on disk and of files taken by tabs not saved yet', async () => {
    fs.writeFileSync(path.join(root, '2026-12-13--09-50-27.canvas'), '{}');
    const open = path.join(root, '2026-12-13--09-50-27-2.canvas');
    const fresh = await freshSaveFile(
      { saveFolder: () => root, now: () => at },
      'canvas',
      (candidate) => candidate === open,
    );
    assert.deepStrictEqual(fresh, {
      file: path.join(root, '2026-12-13--09-50-27-3.canvas'),
    });
  });

  test('refuses with the reason when the save folder cannot be made', async () => {
    const saves = path.join(root, 'saves');
    const denied = Object.assign(new Error('denied'), { code: 'EACCES' });
    const fresh = await freshSaveFile(
      {
        saveFolder: () => saves,
        ensureFolder: () => Promise.reject(denied),
        now: () => at,
      },
      'txt',
      () => false,
    );
    assert.deepStrictEqual(fresh, {
      refusal: strings.commander.makeFolderFailed(saves, reasonOf(denied)),
    });
  });
});
