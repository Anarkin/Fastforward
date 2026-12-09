import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  readFileFlags,
  writeFileFlags,
} from '../../../../../tools/commander/main/fileFlags';
import { setFileTimes } from '../../../../../tools/commander/main/fileTimes';
import { keepAllFlags } from '../../../../../tools/commander/shared/mediaTypes';
import { fs as appFs } from '../../../../../lib/main/files';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('fileTimes and fileFlags', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('file-times-flags');
  });

  afterEach(() => {
    vi.restoreAllMocks();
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

  test('preserves POSIX special mode bits and mirrors read bits when setting executable', async () => {
    const file = path.join(folder, 'script.sh');
    fs.writeFileSync(file, '#!/bin/sh\n');

    const cases: readonly {
      readonly initial: number;
      readonly changes: typeof keepAllFlags;
      readonly expected: number | undefined;
    }[] = [
      {
        initial: 0o100600,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: 0o0700,
      },
      {
        initial: 0o100640,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: 0o0750,
      },
      {
        initial: 0o100644,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: 0o0755,
      },
      {
        initial: 0o100000,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: 0o0100,
      },
      {
        initial: 0o100200,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: 0o0300,
      },
      {
        initial: 0o102640,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: 0o2750,
      },
      {
        initial: 0o104755,
        changes: { ...keepAllFlags, readOnly: 'set' },
        expected: 0o4555,
      },
      {
        initial: 0o041755,
        changes: { ...keepAllFlags, readOnly: 'set' },
        expected: 0o1555,
      },
      {
        initial: 0o102755,
        changes: { ...keepAllFlags, executable: 'clear' },
        expected: 0o2644,
      },
      {
        initial: 0o100700,
        changes: { ...keepAllFlags, executable: 'set' },
        expected: undefined,
      },
      {
        initial: 0o104755,
        changes: keepAllFlags,
        expected: undefined,
      },
    ];

    for (const each of cases) {
      let written: number | undefined;
      vi.restoreAllMocks();
      const fakeStat = fs.lstatSync(file);
      fakeStat.mode = each.initial;
      vi.spyOn(appFs.promises, 'lstat').mockResolvedValue(fakeStat);
      vi.spyOn(appFs.promises, 'chmod').mockImplementation(
        async (_target, mode) => {
          written = Number(mode);
        },
      );

      await writeFileFlags(file, each.changes, 'linux');
      assert.strictEqual(
        written,
        each.expected,
        `initial ${each.initial.toString(8)}`,
      );
    }

    vi.restoreAllMocks();
    if (process.platform !== 'win32') {
      const privateScript = path.join(folder, 'private.sh');
      fs.writeFileSync(privateScript, '#!/bin/sh\n', { mode: 0o600 });
      await writeFileFlags(privateScript, {
        ...keepAllFlags,
        executable: 'set',
      });
      assert.strictEqual(fs.lstatSync(privateScript).mode & 0o7777, 0o700);

      const stickyDir = path.join(folder, 'sticky');
      fs.mkdirSync(stickyDir, { mode: 0o755 });
      fs.chmodSync(stickyDir, 0o1755);
      await writeFileFlags(stickyDir, { ...keepAllFlags, readOnly: 'set' });
      try {
        assert.strictEqual(fs.lstatSync(stickyDir).mode & 0o7777, 0o1555);
      } finally {
        fs.chmodSync(stickyDir, 0o755);
      }
    }
  });
});
