import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { createGitStore } from '../../../../../tools/git/page/store';
import { openingOf } from '../../../../../tools/git/page/selectors';
import { noop } from '../../../../helpers/fixtures';

suite('Selectors of the git tab', () => {
  test('takes a repository for opening while its history has not come, but not once opening it failed, as its rows of skeleton and Reading… stayed beside the error for good', () => {
    const state = createGitStore(noop).getState();
    const tab = { ...state.tab, root: '/repo', history: undefined };
    assert.strictEqual(openingOf({ ...state, tab }), true);
    assert.strictEqual(
      openingOf({ ...state, tab: { ...tab, error: 'not a repository' } }),
      false,
    );
  });
});
