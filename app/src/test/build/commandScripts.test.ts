import { brand } from '../../lib/shared/brand';
import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { scriptForAppImage } from '../../boot/terminalCommand';
import {
  ensureWindowsLauncher,
  windowsLauncherSource,
} from '../../../scripts/windowsLauncher.mts';
import { waitFor } from '../helpers/fixtures';
import { installedGit } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

const appFolder = path.join(__dirname, '..', '..', '..');
const command = brand.command;
const program = `${brand.name}.exe`;
const posixScript = path.join(appFolder, 'build', 'bin', command);
const windowsLauncher = path.join(
  appFolder,
  'build',
  'launcher',
  `${command}.exe`,
);

const shellRecorder = [
  '#!/bin/sh',
  '{ pwd -P; for arg do printf \'%s\\n\' "$arg"; done; } > "$RECORDED_TO.tmp"',
  'mv "$RECORDED_TO.tmp" "$RECORDED_TO"',
  '',
].join('\n');

const windowsRecorder = `
public static class Recorder {
  public static void Main(string[] args) {
    string recorded = System.Environment.GetEnvironmentVariable("RECORDED_TO");
    var lines = new System.Collections.Generic.List<string>();
    lines.Add(System.Environment.CurrentDirectory);
    lines.AddRange(args);
    System.IO.File.WriteAllLines(recorded + ".tmp", lines.ToArray());
    System.IO.File.Move(recorded + ".tmp", recorded);
    for (int waited = 0; waited < 600 && !System.IO.File.Exists(recorded + ".release"); waited++) {
      System.Threading.Thread.Sleep(50);
    }
  }
}
`;

function writeRunnable(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, { mode: 0o755 });
}

function compileWindowsRecorder(file: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const compiled = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Add-Type -OutputType WindowsApplication -OutputAssembly '${file}' -TypeDefinition $env:RECORDER_SOURCE`,
    ],
    { env: { ...process.env, RECORDER_SOURCE: windowsRecorder } },
  );
  assert.strictEqual(compiled.status, 0, String(compiled.stderr));
}

async function shellFolder(): Promise<string | undefined> {
  if (process.platform !== 'win32') {
    return undefined;
  }
  let folder = path.dirname(await installedGit());
  while (!fs.existsSync(path.join(folder, 'usr', 'bin', 'sh.exe'))) {
    const parent = path.dirname(folder);
    assert.notStrictEqual(parent, folder, 'no sh beside git');
    folder = parent;
  }
  return path.join(folder, 'usr', 'bin');
}

function asSeen(file: string): string {
  return process.platform === 'win32' ? path.resolve(file) : file;
}

function forShell(file: string): string {
  return file.replaceAll('\\', '/');
}

async function recorded(file: string): Promise<string[]> {
  await waitFor(() => fs.existsSync(file), `${file} to be recorded`);
  return fs.readFileSync(file, 'utf8').trimEnd().split(/\r?\n/);
}

suite('The command of the terminal', () => {
  let folder: string;
  let work: string;
  let tools: string | undefined;
  let sh: string;
  let shellWork: string;
  let recordings = 0;

  beforeAll(async () => {
    folder = fs.realpathSync.native(tempFolder(command));
    work = path.join(folder, 'work');
    fs.mkdirSync(work);
    tools = await shellFolder();
    sh = tools === undefined ? 'sh' : path.join(tools, 'sh.exe');
    shellWork = String(
      spawnSync(sh, ['-c', 'pwd -P'], { cwd: work }).stdout,
    ).trim();
  });

  afterAll(() => removeFolder(folder));

  function nextRecording(): string {
    recordings++;
    return path.join(folder, `recorded-${recordings}`);
  }

  let compiledRecorder: string | undefined;

  function placeWindowsRecorder(file: string): void {
    if (compiledRecorder === undefined) {
      compiledRecorder = path.join(folder, 'recorder', program);
      compileWindowsRecorder(compiledRecorder);
    }
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(compiledRecorder, file);
  }

  function runPosix(
    script: string,
    system: string,
    args: readonly string[],
    recording: string,
  ): void {
    const fakes = path.join(folder, `fakes-${system}`);
    writeRunnable(path.join(fakes, 'uname'), `#!/bin/sh\necho ${system}\n`);
    writeRunnable(path.join(fakes, 'open'), shellRecorder);
    const searched = [fakes, ...(tools === undefined ? [] : [tools])];
    const ran = spawnSync(sh, [script, ...args], {
      cwd: work,
      env: {
        ...process.env,
        PATH: [...searched, process.env.PATH].join(path.delimiter),
        RECORDED_TO: forShell(recording),
      },
      timeout: 10_000,
    });
    assert.strictEqual(ran.status, 0, String(ran.stderr));
  }

  test('opens the folder it is run in when given none, and the folders given, made absolute, after -- so none passes for a switch', async () => {
    const launcher = path.join(folder, 'linux', 'sample.AppImage');
    writeRunnable(launcher, shellRecorder);
    const copy = path.join(folder, 'linux', 'bin', command);
    writeRunnable(
      copy,
      scriptForAppImage(
        fs.readFileSync(posixScript, 'utf8'),
        forShell(launcher),
      ),
    );
    const none = nextRecording();
    runPosix(copy, 'Linux', [], none);
    assert.deepStrictEqual((await recorded(none)).slice(1), ['--', shellWork]);
    const given = nextRecording();
    runPosix(copy, 'Linux', ['a b', '/elsewhere/x', '--flag'], given);
    assert.deepStrictEqual((await recorded(given)).slice(1), [
      '--',
      `${shellWork}/a b`,
      '/elsewhere/x',
      `${shellWork}/--flag`,
    ]);
  });

  test('starts the app the .deb installs, at /opt/<product name>/<name>, where electron-builder puts it', () => {
    const { name, productName } = JSON.parse(
      fs.readFileSync(path.join(appFolder, 'package.json'), 'utf8'),
    );
    assert.ok(
      fs
        .readFileSync(posixScript, 'utf8')
        .includes(
          `\${${brand.identifier}_appimage:-/opt/${productName}/${name}}`,
        ),
    );
  });

  test('opens the folders through open on macOS, starting another copy of the app bundle it is in, by any link to it, as open passes no folders to the copy running, while the new one hands them over', async () => {
    const app = path.join(folder, 'mac', 'Sample.app');
    const bundled = path.join(app, 'Contents', 'Resources', 'bin', command);
    writeRunnable(bundled, fs.readFileSync(posixScript, 'utf8'));
    const shellApp = String(
      spawnSync(sh, ['-c', 'pwd -P'], { cwd: app }).stdout,
    ).trim();
    const runs = [bundled];
    if (process.platform !== 'win32') {
      const linked = path.join(folder, 'mac', 'usr', 'local', 'bin', command);
      fs.mkdirSync(path.dirname(linked), { recursive: true });
      fs.symlinkSync(bundled, linked);
      const chained = path.join(folder, 'mac', 'links', command);
      fs.mkdirSync(path.dirname(chained), { recursive: true });
      fs.symlinkSync(path.join('..', 'usr', 'local', 'bin', command), chained);
      runs.push(linked, chained);
    }
    for (const run of runs) {
      const recording = nextRecording();
      runPosix(run, 'Darwin', ['repo'], recording);
      assert.deepStrictEqual((await recorded(recording)).slice(1), [
        '-n',
        '-a',
        shellApp,
        '--args',
        '--',
        `${shellWork}/repo`,
      ]);
    }
  });

  test(
    'starts the program of the app beside its folder from Git Bash on Windows, keeping Windows paths as they are',
    { timeout: 30_000 },
    async () => {
      const bin = path.join(folder, 'windows', 'bin');
      writeRunnable(
        path.join(bin, command),
        fs.readFileSync(posixScript, 'utf8'),
      );
      if (process.platform === 'win32') {
        ensureWindowsLauncher(windowsLauncher);
        fs.copyFileSync(windowsLauncher, path.join(bin, `${command}.exe`));
      }
      const app = path.join(folder, 'windows', program);
      if (process.platform === 'win32') {
        placeWindowsRecorder(app);
      } else {
        writeRunnable(app, shellRecorder);
      }
      const recording = nextRecording();
      try {
        runPosix(
          path.join(bin, command),
          'MINGW64_NT-10.0-26300',
          ['repo', 'C:/elsewhere', '\\\\server\\share\\file.txt'],
          recording,
        );
        const [, terminator, ...folders] = await recorded(recording);
        assert.strictEqual(terminator, '--');
        assert.deepStrictEqual(folders.map(asSeen), [
          asSeen(
            process.platform === 'win32'
              ? path.join(work, 'repo')
              : `${shellWork}/repo`,
          ),
          asSeen('C:/elsewhere'),
          asSeen('\\\\server\\share\\file.txt'),
        ]);
      } finally {
        fs.writeFileSync(`${recording}.release`, '');
      }
    },
  );

  test('ships beside the program of the app on Windows, with its .exe launcher, among the resources on macOS and Linux, for the app to link or copy, and in /usr/bin in the .deb', () => {
    const { build } = JSON.parse(
      fs.readFileSync(path.join(appFolder, 'package.json'), 'utf8'),
    );
    assert.deepStrictEqual(build.win.extraFiles, [
      { from: 'build/bin', to: 'bin', filter: [command] },
      { from: 'build/launcher', to: 'bin', filter: [`${command}.exe`] },
    ]);
    for (const platform of ['mac', 'linux']) {
      assert.deepStrictEqual(
        build[platform].extraResources.filter(
          (resource: { readonly to: string }) =>
            resource.to === `bin/${command}`,
        ),
        [{ from: `build/bin/${command}`, to: `bin/${command}` }],
        platform,
      );
    }
    assert.deepStrictEqual(build.deb.fpm, [
      `build/bin/${command}=/usr/bin/${command}`,
    ]);
    assert.strictEqual(build.nsis.include, 'build/installer.nsh');
  });

  test('launches the Windows app directly via CreateProcessW with no batch shim in build/bin', () => {
    assert.strictEqual(
      fs.existsSync(path.join(appFolder, 'build', 'bin', `${command}.cmd`)),
      false,
    );
    const source = windowsLauncherSource(program);
    assert.ok(source.includes('CreateProcessW'));
    assert.ok(source.includes(`"${program}"`));
  });

  test('is kept runnable in git, as the macOS and Linux builds take its mode from the checkout', async () => {
    const listed = spawnSync(
      await installedGit(),
      ['ls-files', '--stage', '--', `build/bin/${command}`],
      { cwd: appFolder },
    );
    assert.match(String(listed.stdout), /^100755 /);
  });

  test('handles root PWD, dash-prefixed script paths, missing script folders, and symlink cycles', async () => {
    const dashDir = path.join(folder, '-dash');
    const launcher = path.join(dashDir, 'sample.AppImage');
    writeRunnable(launcher, shellRecorder);
    const copy = path.join(dashDir, 'bin', command);
    writeRunnable(
      copy,
      scriptForAppImage(
        fs.readFileSync(posixScript, 'utf8'),
        forShell(launcher),
      ),
    );
    const fakes = path.join(folder, 'fakes-Linux');
    writeRunnable(path.join(fakes, 'uname'), '#!/bin/sh\necho Linux\n');
    const searched = [fakes, ...(tools === undefined ? [] : [tools])];
    const envOf = (recording: string) => ({
      ...process.env,
      PATH: [...searched, process.env.PATH].join(path.delimiter),
      RECORDED_TO: forShell(recording),
    });

    const dashRun = nextRecording();
    const fromDash = spawnSync(sh, ['--', `-dash/bin/${command}`, 'sub'], {
      cwd: folder,
      env: { ...envOf(dashRun), CDPATH: forShell(folder) },
      timeout: 10_000,
    });
    assert.strictEqual(fromDash.status, 0, String(fromDash.stderr));
    const shellFolderPath = String(
      spawnSync(sh, ['-c', 'pwd -P'], { cwd: folder }).stdout,
    ).trim();
    assert.deepStrictEqual((await recorded(dashRun)).slice(1), [
      '--',
      `${shellFolderPath}/sub`,
    ]);

    const darwinApp = path.join(folder, '-mac.app');
    const darwinScript = path.join(
      darwinApp,
      'Contents',
      'Resources',
      'bin',
      command,
    );
    writeRunnable(darwinScript, fs.readFileSync(posixScript, 'utf8'));
    const darwinFakes = path.join(folder, 'fakes-Darwin-cdpath');
    writeRunnable(path.join(darwinFakes, 'uname'), '#!/bin/sh\necho Darwin\n');
    writeRunnable(path.join(darwinFakes, 'open'), shellRecorder);
    const darwinRun = nextRecording();
    const fromDarwinCdpath = spawnSync(
      sh,
      ['--', `-mac.app/Contents/Resources/bin/${command}`, 'sub'],
      {
        cwd: folder,
        env: {
          ...process.env,
          PATH: [
            darwinFakes,
            ...(tools === undefined ? [] : [tools]),
            process.env.PATH,
          ].join(path.delimiter),
          CDPATH: forShell(folder),
          RECORDED_TO: forShell(darwinRun),
        },
        timeout: 10_000,
      },
    );
    assert.strictEqual(
      fromDarwinCdpath.status,
      0,
      String(fromDarwinCdpath.stderr),
    );
    const shellDarwinApp = String(
      spawnSync(sh, ['-c', 'pwd -P'], { cwd: darwinApp }).stdout,
    ).trim();
    assert.deepStrictEqual((await recorded(darwinRun)).slice(1), [
      '-n',
      '-a',
      shellDarwinApp,
      '--args',
      '--',
      `${shellFolderPath}/sub`,
    ]);

    const rootRun = nextRecording();
    const fromRoot = spawnSync(
      sh,
      ['-c', 'cd / && "$1" repo', '--', forShell(copy)],
      {
        cwd: work,
        env: envOf(rootRun),
        timeout: 10_000,
      },
    );
    assert.strictEqual(fromRoot.status, 0, String(fromRoot.stderr));
    assert.deepStrictEqual((await recorded(rootRun)).slice(1), ['--', '/repo']);

    const missingRun = nextRecording();
    const missingDir = spawnSync(
      sh,
      [
        '-c',
        'script=$1; set -- repo; . "$script"',
        `missing-dir/${command}`,
        forShell(copy),
      ],
      {
        cwd: work,
        env: envOf(missingRun),
        timeout: 10_000,
      },
    );
    assert.notStrictEqual(missingDir.status, 0);
    assert.match(String(missingDir.stderr), /missing-dir/);
    assert.ok(!fs.existsSync(missingRun));

    if (process.platform !== 'win32') {
      const dashLink = path.join(folder, `-link-${command}`);
      fs.symlinkSync(`-dash/bin/${command}`, dashLink);
      const dashLinkRun = nextRecording();
      const fromDashLink = spawnSync(sh, ['--', `-link-${command}`, 'sub'], {
        cwd: folder,
        env: { ...envOf(dashLinkRun), CDPATH: forShell(folder) },
        timeout: 10_000,
      });
      assert.strictEqual(fromDashLink.status, 0, String(fromDashLink.stderr));
      assert.deepStrictEqual((await recorded(dashLinkRun)).slice(1), [
        '--',
        `${shellFolderPath}/sub`,
      ]);

      const loopA = path.join(folder, 'loop-a');
      const loopB = path.join(folder, 'loop-b');
      fs.symlinkSync(loopB, loopA);
      fs.symlinkSync(loopA, loopB);
      const loopRun = nextRecording();
      const looped = spawnSync(
        sh,
        ['-c', 'script=$1; set -- repo; . "$script"', loopA, forShell(copy)],
        {
          cwd: work,
          env: envOf(loopRun),
          timeout: 10_000,
        },
      );
      assert.notStrictEqual(looped.status, 0);
      assert.strictEqual(looped.signal, null);
      assert.match(String(looped.stderr), /too many levels of symbolic links/);
      assert.ok(!fs.existsSync(loopRun));
    }
  });

  suite.skipIf(process.platform !== 'win32')(
    `${command}.exe`,
    { timeout: 30_000 },
    () => {
      let bin: string;

      beforeAll(() => {
        ensureWindowsLauncher(windowsLauncher);
        bin = path.join(folder, 'cmd', 'bin');
        fs.mkdirSync(bin, { recursive: true });
        fs.copyFileSync(windowsLauncher, path.join(bin, `${command}.exe`));
        placeWindowsRecorder(path.join(folder, 'cmd', program));
      });

      async function runCmd(line: string, cwd = work): Promise<string[]> {
        const recording = nextRecording();
        try {
          const ran = spawnSync('cmd.exe', ['/d', '/c', line], {
            cwd,
            env: {
              ...process.env,
              PATH: [bin, process.env.PATH].join(path.delimiter),
              RECORDED_TO: recording,
            },
            windowsVerbatimArguments: true,
            timeout: 10_000,
          });
          assert.strictEqual(ran.status, 0, String(ran.stderr));
          return await recorded(recording);
        } finally {
          fs.writeFileSync(`${recording}.release`, '');
        }
      }

      test('opens the folder it is run in when given none, starting the program of the app beside its folder with none of its handles, so neither the terminal nor a program reading its output waits for the app to quit', async () => {
        assert.deepStrictEqual(await runCmd(command), [work, '--', '.']);
      });

      test('passes the folders given after --, as given, for the app to resolve from the folder it starts in', async () => {
        assert.deepStrictEqual(
          await runCmd(`${command} "a b" --flag "C:\\Program Files (x86)\\x"`),
          [work, '--', 'a b', '--flag', 'C:\\Program Files (x86)\\x'],
        );
        const unicodeApp = path.join(folder, 'my app Café');
        const unicodeBin = path.join(unicodeApp, 'bin');
        const unicodeWork = path.join(folder, 'work über');
        fs.mkdirSync(unicodeBin, { recursive: true });
        fs.mkdirSync(unicodeWork, { recursive: true });
        const unicodeExe = path.join(unicodeBin, `${command}.exe`);
        fs.copyFileSync(windowsLauncher, unicodeExe);
        placeWindowsRecorder(path.join(unicodeApp, program));
        const recording = nextRecording();
        try {
          const ran = spawnSync(
            'cmd.exe',
            ['/d', '/c', `""${unicodeExe}" "über dir" sub"`],
            {
              cwd: unicodeWork,
              env: {
                ...process.env,
                RECORDED_TO: recording,
              },
              windowsVerbatimArguments: true,
              timeout: 10_000,
            },
          );
          assert.strictEqual(ran.status, 0, String(ran.stderr));
          assert.deepStrictEqual(await recorded(recording), [
            unicodeWork,
            '--',
            'über dir',
            'sub',
          ]);
        } finally {
          fs.writeFileSync(`${recording}.release`, '');
        }
        const missingDir = path.join(folder, 'missing-target', 'bin');
        fs.mkdirSync(missingDir, { recursive: true });
        const orphan = path.join(missingDir, `${command}.exe`);
        fs.copyFileSync(windowsLauncher, orphan);
        const failed = spawnSync(orphan, [], {
          cwd: work,
          encoding: 'utf8',
          timeout: 10_000,
        });
        assert.strictEqual(failed.status, 1);
        assert.match(failed.stderr, /Could not start/);
      });

      test('passes the folders as given though they hold what cmd reads as its own, such as & ^ |, as cmd would run what follows an & as a command', async () => {
        const marker = path.join(folder, 'cmd-injected.txt');
        const trap = path.join(folder, 'trap');
        fs.mkdirSync(trap, { recursive: true });
        fs.writeFileSync(
          path.join(trap, 'injected.cmd'),
          `@echo yes>"${marker}"\r\n`,
        );
        assert.deepStrictEqual(
          await runCmd(`${command} "R & echo D" "Q&A" "a^b" "x|y"`),
          [work, '--', 'R & echo D', 'Q&A', 'a^b', 'x|y'],
        );
        const recording = nextRecording();
        try {
          const ran = spawnSync(
            'cmd.exe',
            ['/d', '/c', `${command} R^&injected`],
            {
              cwd: work,
              env: {
                ...process.env,
                PATH: [bin, trap, process.env.PATH].join(path.delimiter),
                RECORDED_TO: recording,
              },
              windowsVerbatimArguments: true,
              timeout: 10_000,
            },
          );
          assert.strictEqual(ran.status, 0, String(ran.stderr));
          assert.strictEqual(fs.existsSync(marker), false);
          assert.deepStrictEqual(await recorded(recording), [
            work,
            '--',
            'R&injected',
          ]);
        } finally {
          fs.writeFileSync(`${recording}.release`, '');
        }
      });

      test('passes a quoted folder ending in a backslash as that folder, as the app would read the backslash before the quote as a quote', async () => {
        assert.deepStrictEqual(
          await runCmd(
            `${command} "D:\\" "C:\\My Repo\\" other "C:\\Doubled\\\\"`,
          ),
          [work, '--', 'D:\\.', 'C:\\My Repo\\.', 'other', 'C:\\Doubled\\\\.'],
        );
      });

      test('starts the app in the folder it is run in though its name holds [ or ], which Windows PowerShell cannot take as its location', async () => {
        const bracketed = path.join(folder, 'work [x]');
        fs.mkdirSync(bracketed);
        assert.deepStrictEqual(await runCmd(command, bracketed), [
          bracketed,
          '--',
          '.',
        ]);
        assert.deepStrictEqual(await runCmd(`${command} sub`, bracketed), [
          bracketed,
          '--',
          'sub',
        ]);
      });

      test('runs safely from Windows PowerShell and PowerShell 7 without command injection on metacharacters', async () => {
        const trap = path.join(folder, 'ps-trap');
        fs.mkdirSync(trap, { recursive: true });
        const shells = ['powershell.exe'];
        if (spawnSync('pwsh', ['-Version'], { timeout: 5_000 }).status === 0) {
          shells.push('pwsh');
        }
        for (const shell of shells) {
          const marker = path.join(folder, `${shell}-injected.txt`);
          fs.writeFileSync(
            path.join(trap, 'injected.cmd'),
            `@echo yes>"${marker}"\r\n`,
          );
          const recording = nextRecording();
          try {
            const ran = spawnSync(
              shell,
              [
                '-NoProfile',
                '-NonInteractive',
                '-Command',
                `& ${command} 'R&injected' '.\\R&D' 'a|b' 'a^b' 'C:\\My Repo\\'`,
              ],
              {
                cwd: work,
                env: {
                  ...process.env,
                  PATH: [bin, trap, process.env.PATH].join(path.delimiter),
                  RECORDED_TO: recording,
                },
                timeout: 15_000,
              },
            );
            assert.strictEqual(
              ran.status,
              0,
              `${shell}: ${String(ran.stderr)}`,
            );
            assert.strictEqual(fs.existsSync(marker), false, shell);
            const [cwd, terminator, ...args] = await recorded(recording);
            assert.strictEqual(cwd, work, shell);
            assert.strictEqual(terminator, '--', shell);
            assert.deepStrictEqual(
              args.slice(0, 4),
              ['R&injected', '.\\R&D', 'a|b', 'a^b'],
              shell,
            );
            assert.strictEqual(
              path.win32.resolve(args[4] ?? ''),
              path.win32.resolve('C:\\My Repo\\'),
              shell,
            );
          } finally {
            fs.writeFileSync(`${recording}.release`, '');
          }
        }
      });
    },
  );
});
