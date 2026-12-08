import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  ensureWindowsLauncher,
  windowsLauncherSource,
  type CompileLauncher,
} from '../../../scripts/windowsLauncher.mts';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

suite('Windows launcher build script', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('windows-launcher');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('skips compilation outside Windows', () => {
    let called = false;
    const output = path.join(folder, 'ff.exe');
    const compile: CompileLauncher = () => {
      called = true;
      return { status: 0, stdout: '', stderr: '' };
    };
    assert.strictEqual(
      ensureWindowsLauncher(output, 'App.exe', 'linux', compile),
      'unsupported',
    );
    assert.strictEqual(
      ensureWindowsLauncher(output, 'App.exe', 'darwin', compile),
      'unsupported',
    );
    assert.strictEqual(called, false);
    assert.strictEqual(fs.existsSync(output), false);
  });

  test('caches by source digest and rebuilds when the stamp or target program changes', () => {
    const output = path.join(folder, 'launcher', 'ff.exe');
    let runs = 0;
    const compile: CompileLauncher = (sourceFile, builtFile) => {
      runs += 1;
      const source = fs.readFileSync(sourceFile, 'utf8');
      fs.writeFileSync(builtFile, `exe:${runs}:${source.length}`, 'utf8');
      return { status: 0, stdout: '', stderr: '' };
    };

    assert.strictEqual(
      ensureWindowsLauncher(output, 'App.exe', 'win32', compile),
      'built',
    );
    assert.strictEqual(
      ensureWindowsLauncher(output, 'App.exe', 'win32', compile),
      'kept',
    );
    assert.strictEqual(runs, 1);

    fs.writeFileSync(`${output}.sha256`, 'stale\n', 'utf8');
    assert.strictEqual(
      ensureWindowsLauncher(output, 'App.exe', 'win32', compile),
      'built',
    );
    assert.strictEqual(runs, 2);

    assert.strictEqual(
      ensureWindowsLauncher(output, 'Other.exe', 'win32', compile),
      'built',
    );
    assert.strictEqual(runs, 3);
    assert.deepStrictEqual(fs.readdirSync(path.dirname(output)).toSorted(), [
      'ff.exe',
      'ff.exe.sha256',
    ]);
  });

  test('surfaces spawn errors with null stdio and cleans up temporary source files on failure', () => {
    const output = path.join(folder, 'launcher', 'ff.exe');

    assert.throws(
      () =>
        ensureWindowsLauncher(output, 'App.exe', 'win32', () => ({
          status: null,
          stdout: null,
          stderr: null,
          error: new Error('spawn EACCES'),
        })),
      /spawn EACCES/,
    );
    assert.deepStrictEqual(fs.readdirSync(path.dirname(output)), []);
  });

  test('tolerates a concurrent build winning the output rename with the same digest', () => {
    const output = path.join(folder, 'launcher', 'ff.exe');
    const winner = ensureWindowsLauncher(
      output,
      'App.exe',
      'win32',
      (_sourceFile, builtFile) => {
        fs.writeFileSync(builtFile, 'winner', 'utf8');
        return { status: 0, stdout: '', stderr: '' };
      },
    );
    assert.strictEqual(winner, 'built');
    const winningStamp = fs.readFileSync(`${output}.sha256`, 'utf8');
    fs.rmSync(`${output}.sha256`);

    const raced = ensureWindowsLauncher(
      output,
      'App.exe',
      'win32',
      (_sourceFile, _builtFile) => {
        fs.writeFileSync(`${output}.sha256`, winningStamp, 'utf8');
        return { status: 0, stdout: '', stderr: '' };
      },
    );

    assert.strictEqual(raced, 'kept');
    assert.strictEqual(fs.readFileSync(output, 'utf8'), 'winner');
    assert.deepStrictEqual(fs.readdirSync(path.dirname(output)).toSorted(), [
      'ff.exe',
      'ff.exe.sha256',
    ]);
  });

  test('escapes the target executable name into CreateProcessW launcher source', () => {
    const source = windowsLauncherSource('Example.exe');
    assert.ok(source.includes('CreateProcessW'));
    assert.ok(source.includes('"Example.exe"'));
    assert.ok(!source.includes('Environment.CurrentDirectory'));
  });
});
