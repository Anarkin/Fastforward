import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { inProgressFromStates } from '../../../../../tools/git/main/inProgressOps';

suite('In-progress operation precedence', () => {
  test('prefers rebase over coexisting cherry-pick, revert, or merge markers, then merge, cherry-pick, revert', () => {
    assert.strictEqual(
      inProgressFromStates([false, true, false, true, false]),
      'rebase',
    );
    assert.strictEqual(
      inProgressFromStates([false, false, true, true, false]),
      'rebase',
    );
    assert.strictEqual(
      inProgressFromStates([true, true, false, false, false]),
      'rebase',
    );
    assert.strictEqual(
      inProgressFromStates([true, false, false, true, false]),
      'merge',
    );
    assert.strictEqual(
      inProgressFromStates([false, false, false, true, true]),
      'cherry-pick',
    );
    assert.strictEqual(
      inProgressFromStates([false, false, false, false, true]),
      'revert',
    );
    assert.strictEqual(
      inProgressFromStates([false, false, false, false, false]),
      undefined,
    );
  });
});
