import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { fsyncTook, processesOfGroup, processSectionOf } from './hangSample';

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
