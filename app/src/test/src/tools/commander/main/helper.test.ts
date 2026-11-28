import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { isRequest } from '../../../../../tools/commander/main/helper';

suite('Requests to the elevated helper', () => {
  test('takes only a numbered request for a whole path, to list or watch, or to stop watching, as what runs elevated must read no folder relative to where it was started', () => {
    const folder = path.resolve('/secret');
    assert.deepStrictEqual(
      [
        { id: 1, folder },
        { id: 2, folder, watch: true },
        { id: 3, unwatch: true },
        { id: 4, folder: 'relative' },
        { id: 5, folder: '.' },
        { id: 6, folder, watch: false },
        { id: '7', folder },
        { id: 8, folder: 9 },
        { id: 9, unwatch: true, folder },
        null,
      ].map(isRequest),
      [true, true, true, false, false, false, false, false, false, false],
    );
  });
});
