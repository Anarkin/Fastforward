import { brand } from '../../../../../lib/shared/brand';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  isProgram,
  shellLaunch,
  type ShellSystem,
} from '../../../../../tools/terminal/main/shellLaunch';
import type { TerminalSettings } from '../../../../../tools/terminal/shared/settings';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const defaults: TerminalSettings = {
  shell: '',
  shellArgs: [],
  scrollback: 10_000,
  minimumContrastRatio: 4.5,
};

const integration = path.join('data', 'shellIntegration');

function system(overrides: Partial<ShellSystem> = {}): ShellSystem {
  return {
    platform: 'linux',
    env: { SHELL: '/bin/bash', PATH: '/usr/bin' },
    home: '/home/me',
    version: '22.0.0',
    isFolder: () => Promise.resolve(true),
    isFile: () => Promise.resolve(false),
    isProgram: () => Promise.resolve(false),
    integration,
    ...overrides,
  };
}

function launched(overrides: Partial<ShellSystem>, folder?: string) {
  return shellLaunch(defaults, folder, system(overrides));
}

async function windowsShell(
  isFound: (file: string) => Promise<boolean>,
  more: NodeJS.ProcessEnv = {},
): Promise<string> {
  const launch = await launched({
    platform: 'win32',
    env: { Path: 'C:\\Windows;C:\\Program Files\\PowerShell\\7', ...more },
    isProgram: isFound,
  });
  return launch.file;
}

async function command(platform: NodeJS.Platform, env: NodeJS.ProcessEnv) {
  const { file, args } = await launched({ platform, env });
  return [file, args];
}

suite('Shell launch', () => {
  test('starts the shell set in the settings, with the arguments set there', async () => {
    const { file, args } = await shellLaunch(
      { ...defaults, shell: 'C:\\Git\\bin\\bash.exe', shellArgs: ['--login'] },
      undefined,
      system({ platform: 'win32' }),
    );
    assert.deepStrictEqual(
      [file, args],
      ['C:\\Git\\bin\\bash.exe', ['--login']],
    );
  });

  test('takes for a program on the PATH a file, or a link it cannot follow, as PowerShell 7 from the Store is only an alias of the system there, but no folder', async (context) => {
    const folder = tempFolder('programs');
    try {
      const file = path.join(folder, 'pwsh.exe');
      fs.writeFileSync(file, '');
      const alias = path.join(folder, 'alias.exe');
      try {
        fs.symlinkSync(path.join(folder, 'nowhere'), alias, 'file');
      } catch {
        context.skip();
      }

      assert.deepStrictEqual(
        await Promise.all(
          [file, alias, folder, path.join(folder, 'missing.exe')].map(
            isProgram,
          ),
        ),
        [true, true, false, false],
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('starts PowerShell 7 on Windows when it is on the PATH, and Windows PowerShell otherwise, by its whole path in the folder of the system, as Windows looks for a bare name in the folder the app was started in first', async () => {
    assert.strictEqual(
      await windowsShell((file) =>
        Promise.resolve(file === 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'),
      ),
      'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    );
    assert.strictEqual(
      await windowsShell(() => Promise.resolve(false), {
        SystemRoot: 'D:\\Win',
      }),
      'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
    assert.strictEqual(
      await windowsShell(() => Promise.resolve(false)),
      'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );
  });

  test('resolves quoted Windows PATH entries case-insensitively and ignores relative, root-relative, device, and malformed UNC entries', async () => {
    const probed: string[] = [];
    const { file } = await launched({
      platform: 'win32',
      env: {
        PATH: undefined,
        path: [
          '.',
          'relative\\bin',
          'C:drive-relative',
          '\\root-relative',
          '/root-relative',
          '\\\\server',
          '\\\\server\\',
          '\\\\..\\share',
          '\\\\server\\..',
          '\\\\?\\C:\\PowerShell',
          '\\\\.\\pipe\\pwsh',
          'C:\\Bad\0Dir',
          '"C:\\Program Files\\PowerShell\\7"',
          '"C:\\Apps;v1\\PowerShell"',
        ].join(';'),
      },
      isProgram: (candidate) => {
        probed.push(candidate);
        return Promise.resolve(
          candidate === 'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
        );
      },
    });
    assert.strictEqual(file, 'C:\\Program Files\\PowerShell\\7\\pwsh.exe');
    assert.deepStrictEqual(probed, [
      'C:\\Program Files\\PowerShell\\7\\pwsh.exe',
    ]);

    const probedValid: string[] = [];
    const valid = await launched({
      platform: 'win32',
      env: {
        Path: 'C:\\Ignored',
        PATH: '"C:\\Apps;v1\\PowerShell";C:/Tools/PowerShell;\\\\server\\share\\PowerShell;//server/share/PowerShell2',
      },
      isProgram: (candidate) => {
        probedValid.push(candidate);
        return Promise.resolve(
          candidate === '\\\\server\\share\\PowerShell2\\pwsh.exe',
        );
      },
    });
    assert.strictEqual(valid.file, '\\\\server\\share\\PowerShell2\\pwsh.exe');
    assert.deepStrictEqual(probedValid, [
      'C:\\Apps;v1\\PowerShell\\pwsh.exe',
      'C:\\Tools\\PowerShell\\pwsh.exe',
      '\\\\server\\share\\PowerShell\\pwsh.exe',
      '\\\\server\\share\\PowerShell2\\pwsh.exe',
    ]);

    const fallback = await launched({
      platform: 'win32',
      env: {
        PATH: '.;bin;C:rel;\\root',
        SystemRoot: undefined,
        SYSTEMROOT: 'D:\\Win',
      },
      isProgram: () => Promise.resolve(true),
    });
    assert.strictEqual(
      fallback.file,
      'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
    );

    for (const invalidRoot of [
      '',
      'Windows',
      'C:Windows',
      '\\Windows',
      '/Windows',
      '\\\\attacker\\share',
      '//attacker/share',
      '\\\\?\\C:\\Windows',
      'C:\\Win\0dows',
    ]) {
      const invalidFallback = await launched({
        platform: 'win32',
        env: { PATH: '', SystemRoot: invalidRoot },
        isProgram: () => Promise.resolve(false),
      });
      assert.strictEqual(
        invalidFallback.file,
        'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
        `SystemRoot=${JSON.stringify(invalidRoot)}`,
      );
    }
  });

  test('starts the shell of the user, as a login shell on macOS as its Terminal does, or a fallback when it is not known', async () => {
    assert.deepStrictEqual(
      await command('darwin', { SHELL: '/opt/homebrew/bin/nu' }),
      ['/opt/homebrew/bin/nu', ['-l']],
    );
    assert.deepStrictEqual(await command('darwin', {}), ['/bin/zsh', ['-l']]);
    assert.deepStrictEqual(await command('linux', { SHELL: '/bin/bash' }), [
      '/bin/bash',
      [],
    ]);
    assert.deepStrictEqual(await command('linux', {}), ['/bin/sh', []]);
  });

  test('starts in the folder of the tab, or in the home folder for a tab without one or whose folder is gone', async () => {
    assert.strictEqual(
      (await launched({ isFolder: () => Promise.resolve(true) }, '/work/repo'))
        .cwd,
      '/work/repo',
    );
    assert.strictEqual(
      (await launched({ isFolder: () => Promise.resolve(false) }, '/work/gone'))
        .cwd,
      '/home/me',
    );
    assert.strictEqual((await launched({})).cwd, '/home/me');
  });

  test('tells programs they run in a 256-color, true-color terminal of the app, leaving out the variables of Electron and of the app itself', async () => {
    const { env } = await launched({
      env: {
        PATH: '/usr/bin',
        ELECTRON_RUN_AS_NODE: '1',
        [`${brand.envPrefix}DEV`]: '1',
        EMPTY: undefined,
      },
    });
    assert.deepStrictEqual(env, {
      PATH: '/usr/bin',
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: brand.name,
      TERM_PROGRAM_VERSION: '22.0.0',
    });
  });

  test('leaves out what a tmux or screen the app was started in tells its own shells, as tmux refused to start in every terminal', async () => {
    const outer = {
      TMUX: '/tmp/tmux-1000/default,1,0',
      TMUX_PANE: '%0',
      STY: '1.pts-0',
      WINDOW: '0',
      WINDOWID: '7',
      TERMCAP: 'SC|screen',
    };
    const { env } = await launched({ env: { PATH: '/usr/bin', ...outer } });
    assert.deepStrictEqual(
      Object.keys(outer).filter((name) => name in env),
      [],
    );
    assert.strictEqual(env.PATH, '/usr/bin');
  });

  test('leaves out what the AppImage it runs from adds to the environment, as zsh runs every program under the ARGV0 of the AppImage and programs loaded the libraries inside it', async () => {
    const mounted = '/tmp/.mount_SampleAbc';
    const { env } = await launched({
      env: {
        APPIMAGE: '/home/me/Sample.AppImage',
        APPDIR: mounted,
        ARGV0: 'Sample.AppImage',
        OWD: '/home/me',
        PATH: `${mounted}:${mounted}/usr/sbin:/usr/local/bin:/usr/bin`,
        LD_LIBRARY_PATH: `${mounted}/usr/lib`,
        XDG_DATA_DIRS: `${mounted}/usr/share/:/usr/share:/usr/share/gnome`,
        GSETTINGS_SCHEMA_DIR: `${mounted}/usr/share/glib-2.0/schemas:/opt/schemas`,
      },
    });

    assert.deepStrictEqual(
      [
        'APPIMAGE',
        'APPDIR',
        'ARGV0',
        'OWD',
        'PATH',
        'LD_LIBRARY_PATH',
        'XDG_DATA_DIRS',
        'GSETTINGS_SCHEMA_DIR',
      ].map((name) => env[name]),
      [
        undefined,
        undefined,
        undefined,
        undefined,
        '/usr/local/bin:/usr/bin',
        undefined,
        '/usr/share:/usr/share/gnome',
        '/opt/schemas',
      ],
    );
  });

  test('leaves TERM unset on Windows, where programs read the console instead', async () => {
    assert.strictEqual(
      (await launched({ platform: 'win32', env: {} })).env.TERM,
      undefined,
    );
  });

  test('gives a UTF-8 locale on macOS when the app was started without one, as from the Dock', async () => {
    assert.strictEqual(
      (await launched({ platform: 'darwin', env: {} })).env.LANG,
      'en_US.UTF-8',
    );
    assert.strictEqual(
      (await launched({ platform: 'darwin', env: { LANG: 'de_DE.UTF-8' } })).env
        .LANG,
      'de_DE.UTF-8',
    );
  });

  test('gives back the desktop that Electron replaced on Linux', async () => {
    const { env } = await launched({
      env: {
        XDG_CURRENT_DESKTOP: 'Unity',
        ORIGINAL_XDG_CURRENT_DESKTOP: 'GNOME',
      },
    });
    assert.strictEqual(env.XDG_CURRENT_DESKTOP, 'GNOME');
    assert.strictEqual(env.ORIGINAL_XDG_CURRENT_DESKTOP, undefined);
  });

  test('has fish tell its folder at each prompt, once it has read its configuration', async () => {
    const [, args = []] = await command('darwin', {
      SHELL: '/opt/homebrew/bin/fish',
    });
    assert.strictEqual(args[0], '--init-command');
    assert.match(args[1] ?? '', /fish_prompt/);
    assert.deepStrictEqual(args.slice(2), ['-l']);
  });
});
