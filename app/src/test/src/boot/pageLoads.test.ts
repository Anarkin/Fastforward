import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { loadFailed, replacedLoad } from '../../../boot/pageLoads';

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
});
