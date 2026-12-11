import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  KeptBeside,
  NoRoomToSave,
  ReadOnlyFile,
  saveFile,
} from '../../../../lib/main/fileSaving';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';
import { isHidden, markHidden } from '../../../helpers/fileAttributes';

const bytes = (text: string) => new TextEncoder().encode(text);

function linksMade(): boolean {
  const folder = tempFolder('links');
  try {
    fs.writeFileSync(path.join(folder, 'target'), '');
    fs.symlinkSync(path.join(folder, 'target'), path.join(folder, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    removeFolder(folder);
  }
}

const windows = process.platform === 'win32';
const superUser = process.getuid?.() === 0;

suite('Saving a file', () => {
  let folder: string;
  let file: string;

  beforeEach(() => {
    folder = tempFolder('saving');
    file = path.join(folder, 'notes.txt');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(folder);
  });

  test('replaces a file with the new bytes through a file of its own beside it, leaving nothing else behind', async () => {
    fs.writeFileSync(file, 'old text that is longer');
    assert.strictEqual(await saveFile(file, bytes('new')), 'replaced');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new');
    assert.deepStrictEqual(fs.readdirSync(folder), ['notes.txt']);
  });

  test('saves a file whose name is as long as a name may be, through a file of its own of a short name, as the name of its own file passed the longest name the system takes and no save could succeed', async () => {
    const long = path.join(folder, `${'n'.repeat(240)}.txt`);
    fs.writeFileSync(long, 'old');
    assert.strictEqual(await saveFile(long, bytes('new')), 'replaced');
    assert.strictEqual(fs.readFileSync(long, 'utf8'), 'new');
    assert.deepStrictEqual(fs.readdirSync(folder), [path.basename(long)]);
  });

  test('makes a file that is not there yet', async () => {
    assert.strictEqual(await saveFile(file, bytes('made')), 'created');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'made');
    assert.deepStrictEqual(fs.readdirSync(folder), ['notes.txt']);
  });

  test('leaves the files beside it alone, those named as a temporary file of it might be too', async () => {
    fs.writeFileSync(file, 'old');
    const beside = [
      'notes.txt.tmp',
      '.notes.txt.tmp',
      '~notes.txt',
      'notes.txt~',
    ];
    for (const name of beside) {
      fs.writeFileSync(path.join(folder, name), name);
    }
    await saveFile(file, bytes('new'));
    for (const name of beside) {
      assert.strictEqual(
        fs.readFileSync(path.join(folder, name), 'utf8'),
        name,
      );
    }
    assert.deepStrictEqual(
      fs.readdirSync(folder).toSorted(),
      [...beside, 'notes.txt'].toSorted(),
    );
  });

  test('writes a file of several names in place, so that each of them reads the new bytes', async () => {
    fs.writeFileSync(file, 'old text');
    const other = path.join(folder, 'other name.txt');
    fs.linkSync(file, other);
    assert.strictEqual(await saveFile(file, bytes('new')), 'inPlace');
    assert.strictEqual(fs.readFileSync(other, 'utf8'), 'new');
    assert.strictEqual(
      fs.statSync(file, { bigint: true }).ino,
      fs.statSync(other, { bigint: true }).ino,
    );
  });

  test.skipIf(!linksMade())(
    'writes through a symbolic link into the file it points to, keeping the link',
    async () => {
      const target = path.join(folder, 'target.txt');
      fs.writeFileSync(target, 'old');
      fs.symlinkSync(target, file);
      await saveFile(file, bytes('new'));
      assert.ok(fs.lstatSync(file).isSymbolicLink());
      assert.strictEqual(fs.readFileSync(target, 'utf8'), 'new');
    },
  );

  test.skipIf(windows)(
    'keeps the mode of the file it replaces, so a script stays one that runs',
    async () => {
      fs.writeFileSync(file, '#!/bin/sh\n');
      fs.chmodSync(file, 0o751);
      await saveFile(file, bytes('#!/bin/sh\necho hi\n'));
      assert.strictEqual(fs.statSync(file).mode & 0o777, 0o751);
    },
  );

  test('turns a read-only file away unless told to write it, and keeps it read-only once written', async () => {
    fs.writeFileSync(file, 'old');
    fs.chmodSync(file, 0o444);
    await assert.rejects(saveFile(file, bytes('new')), ReadOnlyFile);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'old');
    await saveFile(file, bytes('new'), { overwriteReadOnly: true });
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new');
    assert.strictEqual(fs.statSync(file).mode & 0o222, 0);
    fs.chmodSync(file, 0o644);
  });

  test.skipIf(windows || superUser)(
    'writes in place in a folder that lets no file be made in it, as the file itself may still be written',
    async () => {
      fs.writeFileSync(file, 'old');
      fs.chmodSync(folder, 0o555);
      try {
        assert.strictEqual(await saveFile(file, bytes('new')), 'inPlace');
        assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new');
      } finally {
        fs.chmodSync(folder, 0o755);
      }
    },
  );

  test('turns away writing in place more than its drive has room for, leaving the file as it was', async () => {
    fs.writeFileSync(file, 'old');
    fs.linkSync(file, path.join(folder, 'other.txt'));
    await assert.rejects(
      saveFile(file, bytes('a longer text'), {
        freeBytes: () => Promise.resolve(3),
      }),
      NoRoomToSave,
    );
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'old');
  });

  test('writes in place, leaving no file of its own behind, once the system cannot replace the file', async () => {
    fs.writeFileSync(file, 'old text');
    assert.strictEqual(
      await saveFile(file, bytes('new'), {
        replaceFile: () => Promise.resolve(false),
      }),
      'inPlace',
    );
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new');
    assert.deepStrictEqual(fs.readdirSync(folder), ['notes.txt']);
  });

  test('puts its own file in the place of the file once the system failed to replace it but moved it away, deleted or under another name, as ReplaceFile does when it cannot move the new one in', async () => {
    fs.writeFileSync(file, 'old text');
    assert.strictEqual(
      await saveFile(file, bytes('new'), {
        replaceFile: (replaced) => {
          fs.rmSync(replaced);
          return Promise.resolve(false);
        },
      }),
      'replaced',
    );
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new');
    assert.deepStrictEqual(fs.readdirSync(folder), ['notes.txt']);

    const away = path.join(folder, 'moved away.txt');
    assert.strictEqual(
      await saveFile(file, bytes('newer'), {
        replaceFile: (replaced) => {
          fs.renameSync(replaced, away);
          return Promise.resolve(false);
        },
      }),
      'replaced',
    );
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'newer');
    assert.deepStrictEqual(fs.readdirSync(folder).toSorted(), [
      'moved away.txt',
      'notes.txt',
    ]);
  });

  test.skipIf(windows || superUser)(
    'keeps its own file beside the file moved away, a read-only one too, saying where, once it cannot take its place either',
    async () => {
      for (const mode of [0o644, 0o444]) {
        fs.writeFileSync(file, 'old');
        fs.chmodSync(file, mode);
        try {
          await assert.rejects(
            saveFile(file, bytes('new'), {
              overwriteReadOnly: true,
              replaceFile: (replaced) => {
                fs.rmSync(replaced);
                fs.chmodSync(folder, 0o555);
                return Promise.resolve(false);
              },
            }),
            (error: unknown) =>
              error instanceof KeptBeside &&
              fs.readFileSync(error.beside, 'utf8') === 'new' &&
              fs.readdirSync(folder).join() === path.basename(error.beside),
          );
        } finally {
          fs.chmodSync(folder, 0o755);
        }
        for (const name of fs.readdirSync(folder)) {
          fs.rmSync(path.join(folder, name));
        }
      }
    },
  );

  test.skipIf(!windows)(
    'keeps the attributes and the streams of a file on Windows, its Mark of the Web too, as ReplaceFile carries them over to the new one',
    async () => {
      const { windowsReplaceFile } =
        await import('../../../../boot/windowsReplaceFile');
      fs.writeFileSync(file, 'old');
      fs.writeFileSync(
        `${file}:Zone.Identifier`,
        '[ZoneTransfer]\r\nZoneId=3\r\n',
      );
      markHidden(file);
      assert.strictEqual(
        await saveFile(file, bytes('new'), {
          replaceFile: windowsReplaceFile(),
        }),
        'replaced',
      );
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'new');
      assert.match(
        fs.readFileSync(`${file}:Zone.Identifier`, 'utf8'),
        /ZoneId=3/,
      );
      assert.strictEqual(isHidden(file), true);
      markHidden(file, false);
    },
  );

  test('opens temporary replacement files with 0o600, measures temp names by UTF-8 bytes, and falls back to short names on ENAMETOOLONG', async () => {
    const unicode = path.join(folder, `${'字'.repeat(83)}.txt`);
    fs.writeFileSync(unicode, 'old');
    const opened: { readonly path: string; readonly mode: unknown }[] = [];
    const open = fs.promises.open.bind(fs.promises);
    const openSpy = vi
      .spyOn(fs.promises, 'open')
      .mockImplementation((target, flags, mode) => {
        opened.push({ path: String(target), mode });
        return open(target, flags, mode);
      });
    await saveFile(unicode, bytes('new'));
    assert.strictEqual(opened.length, 1);
    assert.strictEqual(opened[0]?.mode, 0o600);
    const tempName = path.basename(opened[0]?.path ?? '');
    assert.ok(tempName.startsWith('.saving-'));
    assert.ok(Buffer.byteLength(tempName, 'utf8') <= 255);
    openSpy.mockRestore();

    fs.writeFileSync(file, 'old');
    const attempts: string[] = [];
    let failFirst = true;
    vi.spyOn(fs.promises, 'open').mockImplementation((target, flags, mode) => {
      attempts.push(path.basename(String(target)));
      if (failFirst) {
        failFirst = false;
        return Promise.reject(
          Object.assign(new Error('name too long'), { code: 'ENAMETOOLONG' }),
        );
      }
      return open(target, flags, mode);
    });
    assert.strictEqual(await saveFile(file, bytes('short')), 'replaced');
    assert.strictEqual(attempts.length, 2);
    assert.ok(attempts[0]?.startsWith('.notes.txt.saving-'));
    assert.ok(attempts[1]?.startsWith('.saving-'));
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'short');
  });

  test.skipIf(windows)(
    'preserves file mode even when a custom replaceFile callback performs the rename',
    async () => {
      for (const mode of [0o600, 0o751]) {
        fs.writeFileSync(file, 'old');
        fs.chmodSync(file, mode);
        await saveFile(file, bytes('new'), {
          replaceFile: async (target, beside) => {
            await fs.promises.rename(beside, target);
            return true;
          },
        });
        assert.strictEqual(fs.statSync(file).mode & 0o777, mode);
      }
    },
  );

  test('fails cleanly on zero-byte writes, non-ENOENT stat errors, and cleanup errors without masking the primary error', async () => {
    fs.writeFileSync(file, 'old');
    const open = fs.promises.open.bind(fs.promises);
    const openSpy = vi
      .spyOn(fs.promises, 'open')
      .mockImplementation(async (target, flags, mode) => {
        const handle = await open(target, flags, mode);
        vi.spyOn(handle, 'write').mockResolvedValue({
          bytesWritten: 0,
          buffer: '',
        });
        return handle;
      });
    await assert.rejects(saveFile(file, bytes('new')));
    openSpy.mockRestore();

    const realFile = fs.realpathSync.native(file);
    const stat = fs.promises.stat.bind(fs.promises);
    let failNextStat = false;
    const statSpy = vi
      .spyOn(fs.promises, 'stat')
      .mockImplementation((target, options) => {
        if (
          failNextStat &&
          (String(target) === file || String(target) === realFile)
        ) {
          failNextStat = false;
          return Promise.reject(
            Object.assign(new Error('denied'), { code: 'EACCES' }),
          );
        }
        return stat(target, options);
      });
    const renameSpy = vi.spyOn(fs.promises, 'rename');
    await assert.rejects(
      saveFile(file, bytes('new'), {
        replaceFile: () => {
          failNextStat = true;
          return Promise.resolve(false);
        },
      }),
      { code: 'EACCES' },
    );
    assert.strictEqual(renameSpy.mock.calls.length, 0);
    statSpy.mockRestore();
    renameSpy.mockRestore();

    const primary = Object.assign(new Error('disk full'), { code: 'ENOSPC' });
    vi.spyOn(fs.promises, 'rm').mockRejectedValue(
      Object.assign(new Error('rm failed'), { code: 'EIO' }),
    );
    await assert.rejects(
      saveFile(file, bytes('new'), {
        replaceFile: () => Promise.reject(primary),
      }),
      (error: unknown) => error === primary,
    );
  });

  test('runs beforeCommit conflict checks on new files without invoking replaceFile', async () => {
    let replaceCalled = false;
    await saveFile(file, bytes('created'), {
      replaceFile: () => {
        replaceCalled = true;
        return Promise.resolve(true);
      },
    });
    assert.strictEqual(replaceCalled, false);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'created');
    fs.rmSync(file);

    let checked = false;
    const conflict = new Error('created concurrently');
    await assert.rejects(
      saveFile(file, bytes('first'), {
        beforeCommit: () => {
          checked = true;
          return Promise.reject(conflict);
        },
      }),
      (error: unknown) => error === conflict,
    );
    assert.strictEqual(checked, true);
    assert.deepStrictEqual(fs.readdirSync(folder), []);

    fs.writeFileSync(file, 'original');
    const link = path.join(folder, 'linked.txt');
    fs.linkSync(file, link);
    let linkChecked = false;
    const linkConflict = new Error('hardlink changed');
    await assert.rejects(
      saveFile(file, bytes('updated'), {
        beforeCommit: () => {
          linkChecked = true;
          return Promise.reject(linkConflict);
        },
      }),
      (error: unknown) => error === linkConflict,
    );
    assert.strictEqual(linkChecked, true);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'original');
  });

  test('re-runs beforeCommit and keeps the staged file beside on write failure when replaceFile falls back to in-place save', async () => {
    fs.writeFileSync(file, 'original');
    let checks = 0;
    const conflict = new Error('changed during replace retries');
    await assert.rejects(
      saveFile(file, bytes('new'), {
        replaceFile: () => Promise.resolve(false),
        beforeCommit: () => {
          checks++;
          return checks === 2 ? Promise.reject(conflict) : Promise.resolve();
        },
      }),
      (error: unknown) => error === conflict,
    );
    assert.strictEqual(checks, 2);
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'original');
    assert.deepStrictEqual(fs.readdirSync(folder), ['notes.txt']);

    const open = fs.promises.open.bind(fs.promises);
    const busyError = Object.assign(new Error('locked'), { code: 'EBUSY' });
    fs.chmodSync(file, 0o444);
    const lockSpy = vi
      .spyOn(fs.promises, 'open')
      .mockImplementation((target, flags, mode) => {
        if (flags === 'r+') {
          return Promise.reject(busyError);
        }
        return open(target, flags, mode);
      });
    try {
      await assert.rejects(
        saveFile(file, bytes('locked-out'), {
          overwriteReadOnly: true,
          replaceFile: () => Promise.resolve(false),
        }),
        (error: unknown) =>
          error === busyError && !(error instanceof KeptBeside),
      );
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'original');
      assert.strictEqual(fs.statSync(file).mode & 0o222, 0);
      assert.deepStrictEqual(fs.readdirSync(folder), ['notes.txt']);
    } finally {
      lockSpy.mockRestore();
      fs.chmodSync(file, 0o644);
    }

    const openSpy = vi
      .spyOn(fs.promises, 'open')
      .mockImplementation(async (target, flags, mode) => {
        const handle = await open(target, flags, mode);
        if (flags === 'r+') {
          vi.spyOn(handle, 'write').mockRejectedValue(
            Object.assign(new Error('disk error'), { code: 'EIO' }),
          );
        }
        return handle;
      });
    try {
      await assert.rejects(
        saveFile(file, bytes('recovered'), {
          replaceFile: () => Promise.resolve(false),
        }),
        (error: unknown) =>
          error instanceof KeptBeside &&
          fs.readFileSync(error.beside, 'utf8') === 'recovered',
      );
    } finally {
      openSpy.mockRestore();
    }
  });
});
