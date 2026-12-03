import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  loadFailed,
  replacedLoad,
  reportFailedLoad,
} from '../../../boot/pageLoads';

const failure = (code: string, errno: number) =>
  Object.assign(
    new Error(`${code} (${errno}) loading 'app://app/index.html'`),
    { code, errno },
  );

suite('Loading the page of a window', () => {
  test('takes a load that another one or the closing of its window cut short for no failure, as a page the settings reload while it loads, and every other for one', () => {
    assert.deepStrictEqual(
      [
        replacedLoad(failure('ERR_ABORTED', -3)),
        replacedLoad(failure('ERR_FAILED', -2)),
        replacedLoad(failure('ERR_FILE_NOT_FOUND', -6)),
        replacedLoad(new Error('ERR_ABORTED')),
        replacedLoad('ERR_ABORTED'),
      ],
      [true, false, false, false, false],
    );
  });

  test('takes no load for failed once its window is gone or the app quits, whatever it ended with, as a spare window still loading as the app quit ended with ERR_FAILED and was logged as an error', () => {
    const failed = failure('ERR_FAILED', -2);
    assert.deepStrictEqual(
      [
        loadFailed(failed, { windowGone: false, quitting: false }),
        loadFailed(failed, { windowGone: true, quitting: false }),
        loadFailed(failed, { windowGone: false, quitting: true }),
        loadFailed(failure('ERR_ABORTED', -3), {
          windowGone: false,
          quitting: false,
        }),
      ],
      [true, false, false, false],
    );
  });

  test('reports a failed load only once its window had the time to close, and not when it closed meanwhile, as quitting closes a spare window still loading while the question of quitting holds the quit, its load failing just before the window is gone', () => {
    const timers: (() => void)[] = [];
    const timer = (run: () => void) => {
      timers.push(run);
      return () => undefined;
    };
    const reported: unknown[] = [];
    const states = [
      { windowGone: false, quitting: false },
      { windowGone: false, quitting: false },
    ];
    const failed = failure('ERR_FAILED', -2);
    for (const at of [0, 1]) {
      reportFailedLoad(
        failed,
        () => states[at] ?? { windowGone: true, quitting: true },
        (error) => reported.push(error),
        timer,
      );
    }
    assert.deepStrictEqual(reported, []);
    states[0] = { windowGone: true, quitting: false };
    for (const run of timers) {
      run();
    }
    assert.deepStrictEqual(reported, [failed]);
  });
});
