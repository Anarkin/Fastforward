import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  readFileFlags,
  writeFileFlags,
} from '../../../../../tools/commander/main/fileFlags';
import { setFileTimes } from '../../../../../tools/commander/main/fileTimes';
import { keepAllFlags } from '../../../../../tools/commander/shared/mediaTypes';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('fileTimes and fileFlags', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('file-times-flags');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('updates modified and created timestamps on disk', async () => {
    const file = path.join(folder, 'note.txt');
    fs.writeFileSync(file, 'hello');
    const modified = new Date(2024, 5, 15, 14, 30, 0).getTime();
    const created = new Date(2023, 2, 10, 9, 15, 0).getTime();

    await setFileTimes(file, { modified, created });
    const stat = fs.statSync(file);
    assert.ok(Math.abs(stat.mtimeMs - modified) < 2000);
    if (process.platform === 'win32') {
      assert.ok(Math.abs(stat.birthtimeMs - created) < 2000);
    }
  });

  test('reads and updates OS file attributes while preserving untouched flags', async () => {
    const file = path.join(folder, 'item.txt');
    fs.writeFileSync(file, 'hello');
    const initial = await readFileFlags(file);
    assert.strictEqual(initial.readOnly, false);

    await writeFileFlags(file, {
      ...keepAllFlags,
      readOnly: 'set',
      ...(process.platform === 'win32' && { hidden: 'set' }),
    });
    const afterSet = await readFileFlags(file);
    assert.strictEqual(afterSet.readOnly, true);
    if (process.platform === 'win32') {
      assert.strictEqual(afterSet.hidden, true);
    }

    await writeFileFlags(file, {
      ...keepAllFlags,
      readOnly: 'clear',
    });
    const afterClear = await readFileFlags(file);
    assert.strictEqual(afterClear.readOnly, false);
    if (process.platform === 'win32') {
      assert.strictEqual(afterClear.hidden, true);
    }
  });

  test('rejects missing files when setting timestamps or attributes', async () => {
    const missing = path.join(folder, 'missing.txt');
    const when = new Date(2024, 5, 15, 14, 30, 0).getTime();

    await assert.rejects(setFileTimes(missing, { modified: when }));
    if (process.platform === 'win32') {
      await assert.rejects(setFileTimes(missing, { created: when }));
    }
    await assert.rejects(
      writeFileFlags(missing, { ...keepAllFlags, readOnly: 'set' }),
    );
  });

  test('refuses to overwrite symbolic link targets on POSIX', async () => {
    const target = path.join(folder, 'real.txt');
    const link = path.join(folder, 'sym.txt');
    fs.writeFileSync(target, 'real');
    let linked = false;
    try {
      fs.symlinkSync(target, link, 'file');
      linked = true;
    } catch {
      linked = false;
    }
    if (!linked) {
      return;
    }
    await assert.rejects(
      writeFileFlags(link, { ...keepAllFlags, readOnly: 'set' }, 'linux'),
      /symbolic link/i,
    );
  });
});
