import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { createGitStore } from '../../../../../tools/git/page/store';
import {
  diffShownOf,
  layoutSelectionOf,
  openingOf,
} from '../../../../../tools/git/page/selectors';
import { workingTreeHash } from '../../../../../lib/shared/changes';
import { fileChange } from '../../../../helpers/gitValues';
import { noop } from '../../../../helpers/fixtures';

const store = () => createGitStore(noop).getState();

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

  test('lays the columns out as for nothing selected while the uncommitted changes are selected but there are none, and as for the commit selected otherwise', () => {
    const state = store();
    const laidOut = (
      hash: string | undefined,
      workingTree: number | undefined,
    ) =>
      layoutSelectionOf({ ...state, tab: { ...state.tab, hash, workingTree } });
    assert.deepStrictEqual(
      [
        laidOut(workingTreeHash, undefined),
        laidOut(workingTreeHash, 0),
        laidOut(workingTreeHash, 2),
        laidOut('abc', undefined),
        laidOut(undefined, 2),
      ],
      [undefined, undefined, workingTreeHash, 'abc', undefined],
    );
  });

  test('shows the diff while there is an error, a file, a staged list, a tree shown with all files, or something still loading, and hides it only once nothing is listed', () => {
    const state = store();
    const tab: typeof state.tab = {
      ...state.tab,
      root: undefined,
      hash: 'abc',
    };
    const shown = (
      changed: Partial<typeof tab>,
      showAllFiles = false,
    ): boolean =>
      diffShownOf({ ...state, showAllFiles, tab: { ...tab, ...changed } });
    assert.deepStrictEqual(
      [
        shown({}),
        shown({ error: 'not a repository' }),
        shown({ files: [fileChange('a.ts', { status: 'M' })] }),
        shown({ staged: [] }),
        shown({ filesLoading: true }),
        shown({ root: '/repo', history: undefined }),
        shown({ tree: { type: 'tree', hash: 'abc', paths: ['a.ts'] } }, true),
        shown({ tree: { type: 'tree', hash: 'abc', paths: ['a.ts'] } }),
        shown({ tree: { type: 'tree', hash: 'old', paths: ['a.ts'] } }, true),
      ],
      [false, true, true, true, true, true, true, false, false],
    );
  });
});
