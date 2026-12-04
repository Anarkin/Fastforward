import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  fsyncTook,
  processesOfGroup,
  processSectionOf,
  processTreeOf,
} from './hangSample';

suite('Sampling an app that did not quit', () => {
  test('times a write of 4 KB and its flush beside a profile and leaves nothing there, so a quit that hung says whether the disk stalled', () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'probe-'));
    try {
      const took = fsyncTook(folder);
      assert.ok(Number.isFinite(took) && took >= 0, String(took));
      assert.deepStrictEqual(fs.readdirSync(folder), []);
    } finally {
      fs.rmSync(folder, { recursive: true, force: true });
    }
  });

  test('keeps the processes of the group of the app, with their states, as the end of the app is told only once every process holding its output has ended, its helpers too', () => {
    const listed = [
      '  PID  PPID  PGID STAT     ELAPSED COMMAND',
      '  700     1   700 Ss    01:00:00 /sbin/launchd',
      '15967 15628 15967 E        00:17 Electron --inspect=0 /app',
      '15970 15967 15967 S        00:16 Electron Helper (GPU) --type=gpu-process',
      '15999 15628 15628 S        00:30 node vitest',
      '16001 15970 15967 Z        00:01 (Electron Helper)',
    ].join('\n');
    assert.deepStrictEqual(processesOfGroup(listed, 15967), [
      '  PID  PPID  PGID STAT     ELAPSED COMMAND',
      '15967 15628 15967 E        00:17 Electron --inspect=0 /app',
      '15970 15967 15967 S        00:16 Electron Helper (GPU) --type=gpu-process',
      '16001 15970 15967 Z        00:01 (Electron Helper)',
    ]);
  });

  test('keeps the tree of processes the app started on Windows, its own process first, each with its command line, and its helpers once it exited, as Windows has no groups of processes and a quit that hung there listed none', () => {
    const listed = [
      '0\t0\t0\tSystem Idle Process\t',
      '4\t0\t0\tSystem\t',
      '3000\t700\t1700000000000\tnode.exe\tnode vitest',
      '5000\t3000\t1700000100000\telectron.exe\t"electron.exe" --inspect=0 app',
      '5010\t5000\t1700000100500\telectron.exe\t"electron.exe" --type=gpu-process',
      '5030\t5000\t1690000000000\tgit.exe\tgit cat-file --batch',
      '5020\t5010\t1700000101000\tconhost.exe\tconhost.exe 0xffffffff\t-ForceV1',
      '5040\t5000\t1700000102000\tgit.exe\tgit status',
      '6000\t3000\t1700000200000\tnode.exe\tnode worker',
      '7010\t6999\t1700000300000\telectron.exe\t"electron.exe" --type=crashpad-handler',
      '',
    ].join('\r\n');
    assert.deepStrictEqual(processTreeOf(listed, 5000), [
      'PID PPID NAME COMMAND',
      '5000 3000 electron.exe "electron.exe" --inspect=0 app',
      '5010 5000 electron.exe "electron.exe" --type=gpu-process',
      '5020 5010 conhost.exe conhost.exe 0xffffffff\t-ForceV1',
      '5040 5000 git.exe git status',
    ]);
    assert.deepStrictEqual(processTreeOf(listed, 4999), [
      'PID PPID NAME COMMAND',
    ]);
    assert.deepStrictEqual(processTreeOf(listed, 6999), [
      'PID PPID NAME COMMAND',
      '7010 6999 electron.exe "electron.exe" --type=crashpad-handler',
    ]);
    assert.deepStrictEqual(processTreeOf(listed, 0), [
      'PID PPID NAME COMMAND',
      '0 0 System Idle Process ',
      '4 0 System ',
    ]);
  });

  test('keeps the section of the app in a spindump, its kernel frames too, as an app on macOS sampled with no thread left was stuck in the kernel ending it', () => {
    const spindump = [
      'Date/Time:        2026-12-04 08:11:13 +0000',
      '',
      'Process:          node [15619]',
      '  Thread 0x10    1000 samples (1-1000)',
      '  1000  start + 52 (dyld)',
      '',
      'Process:          Electron [15681]',
      'Footprint:        12 MB',
      '  Thread 0x20    Thread name "exiting"    1000 samples (1-1000)',
      '  *1000  proc_exit + 1024 (kernel)',
      '    *1000  IOGPUDevice::release + 64 (AppleParavirtGPU)',
      '',
      'Process:          launchd [1]',
      '  Thread 0x30    1000 samples (1-1000)',
    ].join('\n');
    assert.deepStrictEqual(processSectionOf(spindump, 15681, 100), [
      'Process:          Electron [15681]',
      'Footprint:        12 MB',
      '  Thread 0x20    Thread name "exiting"    1000 samples (1-1000)',
      '  *1000  proc_exit + 1024 (kernel)',
      '    *1000  IOGPUDevice::release + 64 (AppleParavirtGPU)',
    ]);
    assert.strictEqual(processSectionOf(spindump, 15681, 2).length, 2);
    assert.deepStrictEqual(processSectionOf('spindump: not permitted', 1, 5), [
      'spindump: not permitted',
    ]);
  });
});
