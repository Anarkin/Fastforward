import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { answered } from '../../../../lib/main/webReach';

suite('Reaching the web', () => {
  test('takes a request for answered only by a success with a body to read, as a 204 or a 205 given a body threw in the main process and left the request hanging', () => {
    assert.deepStrictEqual(
      [200, 203, 206, 204, 205, 301, 404, 500].map(answered),
      [true, true, true, false, false, false, false, false],
    );
  });
});
