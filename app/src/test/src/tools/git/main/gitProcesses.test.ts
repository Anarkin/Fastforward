import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { leftByStopped } from '../../../../../tools/git/main/gitProcesses';

suite('Locks a stopped git left', () => {
  test('takes for left by a git it stopped only a lock made since that git started, a second early allowed for the clock of the file system, never an older one another git may hold', () => {
    const since = 1_000_000;
    assert.deepStrictEqual(
      [since + 5, since, since - 1000, since - 1001, since - 60_000].map(
        (lockedAt) => leftByStopped(lockedAt, since),
      ),
      [true, true, true, false, false],
    );
  });
});
