import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  findGit,
  isSupported,
  onPath,
  parseVersion,
  versionOutput,
} from '../../../../../tools/git/main/locate';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Finding git', () => {
  let folder: string;
  const git = process.platform === 'win32' ? 'git.exe' : 'git';

  beforeEach(() => {
    folder = tempFolder('locate');
  });

  afterEach(() => removeFolder(folder));

  function executable(name: string): string {
    const file = path.join(folder, name);
    fs.writeFileSync(file, '');
    fs.chmodSync(file, 0o755);
    return file;
  }

  test('finds a command in the first folder of the PATH that has it', () => {
    const inner = path.join(folder, 'inner');
    fs.mkdirSync(inner);
    const found = executable(git);
    executable(path.join('inner', git));
    assert.strictEqual(
      onPath(
        'git',
        { PATH: [folder, inner].join(path.delimiter) },
        process.platform,
      ),
      found,
    );
  });

  test('finds a command by its Windows extensions, whatever the case of Path or PathExt', () => {
    const probed: string[] = [];
    assert.strictEqual(
      onPath(
        'git',
        {
          Path: 'C:\\Git\\cmd;',
          PATH: undefined,
          pathext: '.COM;.EXE',
          PATHEXT: undefined,
        },
        'win32',
        (candidate) => {
          probed.push(candidate);
          return candidate === 'C:\\Git\\cmd\\git.exe';
        },
      ),
      'C:\\Git\\cmd\\git.exe',
    );
    assert.deepStrictEqual(probed, [
      'C:\\Git\\cmd\\git.com',
      'C:\\Git\\cmd\\git.exe',
    ]);
  });

  test('finds a command in a quoted folder of the Windows Path, including semicolons, and rejects UNC, drive-relative, root-relative, device, and NUL entries', () => {
    const probed: string[] = [];
    const found = onPath(
      'git',
      {
        Path: [
          '.',
          'relative\\bin',
          'C:drive-relative',
          '\\root-relative',
          '/root-relative',
          '\\\\attacker\\share\\git',
          '//attacker/share/git',
          '\\\\?\\C:\\Git\\cmd',
          '\\\\.\\pipe\\git',
          'C:\\Bad\0Dir',
          '"C:\\Apps;v1\\Git\\cmd"',
        ].join(';'),
      },
      'win32',
      (candidate) => {
        probed.push(candidate);
        return candidate === 'C:\\Apps;v1\\Git\\cmd\\git.exe';
      },
    );
    assert.strictEqual(found, 'C:\\Apps;v1\\Git\\cmd\\git.exe');
    assert.deepStrictEqual(probed, ['C:\\Apps;v1\\Git\\cmd\\git.exe']);

    const posixProbed: string[] = [];
    assert.strictEqual(
      onPath(
        'git',
        {
          PATH: ['relative/bin', '//host/share', '/bad\0dir', '/usr/bin'].join(
            ':',
          ),
          path: '/ignored/lowercase',
        },
        'linux',
        (candidate) => {
          posixProbed.push(candidate);
          return candidate === '/usr/bin/git';
        },
      ),
      '/usr/bin/git',
    );
    assert.deepStrictEqual(posixProbed, ['/usr/bin/git']);

    const lowercaseOnlyProbed: string[] = [];
    assert.strictEqual(
      onPath('git', { path: '/ignored/lowercase' }, 'linux', (candidate) => {
        lowercaseOnlyProbed.push(candidate);
        return true;
      }),
      undefined,
    );
    assert.deepStrictEqual(lowercaseOnlyProbed, []);
  });

  test('skips a relative folder of the PATH, which each git would resolve inside the repository it runs in', () => {
    const inner = path.join(folder, 'inner');
    fs.mkdirSync(inner);
    executable(path.join('inner', git));
    const found = executable(git);
    const cwd = process.cwd();
    process.chdir(folder);
    try {
      assert.strictEqual(
        onPath(
          'git',
          { PATH: ['inner', folder].join(path.delimiter) },
          process.platform,
        ),
        found,
      );
    } finally {
      process.chdir(cwd);
    }
  });

  test('skips a folder named like the command', () => {
    fs.mkdirSync(path.join(folder, git));
    assert.strictEqual(
      onPath('git', { PATH: folder }, process.platform),
      undefined,
    );
  });

  test('skips a file it cannot run', (context) => {
    if (process.platform === 'win32') {
      context.skip();
    }
    fs.writeFileSync(path.join(folder, 'git'), '', { mode: 0o644 });
    assert.strictEqual(onPath('git', { PATH: folder }, 'linux'), undefined);
  });

  test('skips a .cmd or .bat wrapper on Windows, which it cannot run without a shell', () => {
    const existing = new Set([
      'C:\\wrappers\\git.cmd',
      'C:\\wrappers\\git.bat',
      'C:\\installed\\git.exe',
    ]);
    assert.strictEqual(
      onPath(
        'git',
        {
          PATH: 'C:\\wrappers;C:\\installed',
          PATHEXT: '.COM;.EXE;.BAT;.CMD',
        },
        'win32',
        (candidate) => existing.has(candidate),
      ),
      'C:\\installed\\git.exe',
    );
  });

  test('finds nothing without a PATH', () => {
    assert.strictEqual(onPath('git', {}, 'linux'), undefined);
  });

  test('finds git on the PATH only in a version it supports, telling one too old from one whose version it cannot read', async () => {
    const found = executable(git);
    const search = (output: string) =>
      findGit({ PATH: folder }, process.platform, async (gitPath) => {
        assert.strictEqual(gitPath, found);
        return output;
      });
    assert.deepStrictEqual(await search('git version 2.52.0\n'), {
      kind: 'found',
      path: found,
      version: '2.52.0',
    });
    assert.deepStrictEqual(await search('git version 2.51.2\n'), {
      kind: 'tooOld',
      path: found,
      version: '2.51.2',
    });
    assert.deepStrictEqual(await search('command not found'), {
      kind: 'missing',
    });
  });

  test('finds no git, instead of failing, in a git on the PATH that is no program, which Windows refuses to start at all', async () => {
    executable(git);
    assert.deepStrictEqual(await findGit({ PATH: folder }), {
      kind: 'missing',
    });
  });

  test('waits at most 10 seconds for git --version, counting a git that answers no sooner as missing', async () => {
    executable(git);
    const timeouts: number[] = [];
    const search = await findGit(
      { PATH: folder },
      process.platform,
      (gitPath) =>
        versionOutput(gitPath, (_file, args, { timeout }, callback) => {
          assert.deepStrictEqual(args, ['--version']);
          timeouts.push(timeout);
          callback(Object.assign(new Error('killed'), { killed: true }), '');
        }),
    );
    assert.deepStrictEqual(timeouts, [10_000]);
    assert.deepStrictEqual(search, { kind: 'missing' });
  });

  test('reads the version of git, Windows builds included', () => {
    assert.strictEqual(parseVersion('git version 2.55.0\n'), '2.55.0');
    assert.strictEqual(
      parseVersion('git version 2.55.0.windows.1\n'),
      '2.55.0',
    );
    assert.strictEqual(
      parseVersion('git version 2.39.5 (Apple Git-154)\n'),
      '2.39.5',
    );
    assert.strictEqual(parseVersion('command not found'), undefined);
  });

  test('supports git 2.52 and later', () => {
    assert.strictEqual(isSupported('2.52.0'), true);
    assert.strictEqual(isSupported('2.55.0'), true);
    assert.strictEqual(isSupported('3.0'), true);
    assert.strictEqual(isSupported('2.51.2'), false);
    assert.strictEqual(isSupported('1.99.0'), false);
  });

  test('falls back to .EXE and .COM on Windows when PATHEXT is empty or has no executable extensions', () => {
    assert.strictEqual(
      onPath(
        'git',
        { PATH: 'C:\\Git\\cmd', PATHEXT: '' },
        'win32',
        (candidate) => candidate === 'C:\\Git\\cmd\\git.exe',
      ),
      'C:\\Git\\cmd\\git.exe',
    );
    assert.strictEqual(
      onPath(
        'git',
        { PATH: 'C:\\Git\\cmd', PATHEXT: '.BAT;.CMD' },
        'win32',
        (candidate) => candidate === 'C:\\Git\\cmd\\git.exe',
      ),
      'C:\\Git\\cmd\\git.exe',
    );
  });
});
