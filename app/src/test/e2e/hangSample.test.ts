import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { mainThreadOf } from './hangSample';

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
});
