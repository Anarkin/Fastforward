import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  everyThreadOf,
  fsyncTook,
  mainThreadOf,
  processesOfGroup,
} from './hangSample';

const sample = [
  'Analysis of sampling Electron (pid 4242) every 1 millisecond',
  'Process:         Electron [4242]',
  '',
  'Call graph:',
  '    2000 Thread_1   DispatchQueue_1: com.apple.main-thread  (serial)',
  '    + 2000 start  (in dyld) + 1942',
  '    +   2000 ElectronMain  (in Electron Framework) + 84',
  '    +     2000 __psynch_cvwait  (in libsystem_kernel.dylib) + 8',
  '    2000 Thread_2: ThreadPoolForegroundWorker',
  '    + 2000 thread_start  (in libsystem_pthread.dylib) + 8',
  '',
  'Total number in stack (recursive counted multiple times):',
].join('\n');

suite('Sampling an app that did not quit', () => {
  test('keeps the stacks of the main thread alone of a sample, as the sample of every thread of Electron runs to thousands of lines and the main thread is the one a quit waits on', () => {
    assert.deepStrictEqual(mainThreadOf(sample, 100), [
      '    2000 Thread_1   DispatchQueue_1: com.apple.main-thread  (serial)',
      '    + 2000 start  (in dyld) + 1942',
      '    +   2000 ElectronMain  (in Electron Framework) + 84',
      '    +     2000 __psynch_cvwait  (in libsystem_kernel.dylib) + 8',
    ]);
  });

  test('cuts the main thread to as many lines as asked, and keeps the start of a sample without one, so a failure stays readable', () => {
    assert.strictEqual(mainThreadOf(sample, 2).length, 2);
    assert.deepStrictEqual(mainThreadOf('sample: no such process', 5), [
      'sample: no such process',
    ]);
  });

  test('keeps the deepest frames of every thread of a sample, as a quit may wait on a thread other than the main one, a flush to the disk or a watcher of files', () => {
    assert.deepStrictEqual(everyThreadOf(sample, 2), [
      '2000 Thread_1   DispatchQueue_1: com.apple.main-thread  (serial)',
      '    +   2000 ElectronMain  (in Electron Framework) + 84',
      '    +     2000 __psynch_cvwait  (in libsystem_kernel.dylib) + 8',
      '2000 Thread_2: ThreadPoolForegroundWorker',
      '    + 2000 thread_start  (in libsystem_pthread.dylib) + 8',
    ]);
  });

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
});
