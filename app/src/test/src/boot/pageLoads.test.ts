import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { replacedLoad } from '../../../boot/pageLoads';

const failure = (code: string, errno: number) =>
  Object.assign(
    new Error(`${code} (${errno}) loading 'fastforward://app/index.html'`),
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
});
