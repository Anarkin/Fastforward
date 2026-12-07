import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  changesShown,
  emptyTabView,
  reduceTabView,
  type TabView,
} from '../../../../../tools/git/page/shownTab';
import { comparisonOf } from '../../../../../lib/shared/comparisons';
import {
  commitPageSize,
  workingTreeHash,
} from '../../../../../tools/git/shared/protocol';
import { commitInfo, fileChange } from '../../../../helpers/gitValues';

const openTab = (view: TabView, worktree: string) =>
  reduceTabView(view, {
    type: 'worktrees',
    worktree,
    worktrees: [],
  });

const paths = (view: TabView) => changesShown(view).map((file) => file.path);

function busyTab(): TabView {
  let view = reduceTabView(openTab(emptyTabView, 'one'), {
    type: 'commits',
    generation: 1,
    total: 2,
    decorations: [],
    crowded: [],
    start: 0,
    commits: [commitInfo('a')],
    graph: [],
    workingTreeGraph: { lane: 0, color: 0, lines: [] },
    selectedIndex: 0,
    scrollTarget: { index: 0 },
  });
  view = reduceTabView(view, {
    type: 'files',
    hash: 'a',
    files: [fileChange('x.ts')],
  });
  view = reduceTabView(view, {
    type: 'diff',
    hash: 'a',
    path: 'x.ts',
    patch: 'patch',
  });
  view = reduceTabView(view, { type: 'fetching', running: true });
  view = reduceTabView(view, { type: 'pulling', running: true });
  view = reduceTabView(view, { type: 'pushing', running: true });
  view = reduceTabView(view, { type: 'pushingTag', names: ['v1'] });
  view = reduceTabView(view, { type: 'pullingBranch', names: ['side'] });
  view = reduceTabView(view, { type: 'pushingBranch', names: ['other'] });
  view = reduceTabView(view, { type: 'applyingSolo', running: true });
  return reduceTabView(view, { type: 'error', message: 'failed' });
}

suite('Tab view', () => {
  test('hands out the same empty list while the staged changes are picked before they are listed, as the diff reads it through a selector that must not change on every call', () => {
    const picked: TabView = { ...emptyTabView, area: 'staged' };
    assert.deepStrictEqual(changesShown(picked), []);
    assert.strictEqual(changesShown(picked), changesShown(picked));
  });

  test('lets go of the selected commit, its files and diff when the app does', () => {
    const view = reduceTabView(busyTab(), { type: 'unselect' });
    assert.strictEqual(view.hash, undefined);
    assert.strictEqual(view.path, undefined);
    assert.deepStrictEqual(view.files, []);
    assert.strictEqual(view.patch, '');
    assert.strictEqual(view.history?.at(0)?.hash, 'a');
  });

  test('keeps the view when the tabs change but not the worktree shown, and starts over when another is shown', () => {
    const view = busyTab();
    assert.strictEqual(openTab(view, 'one'), view);
    assert.deepStrictEqual(openTab(view, 'two'), {
      ...emptyTabView,
      root: 'two',
    });
  });

  test('keeps the selected commit, its files and diff when a reloaded history comes', () => {
    const view = busyTab();
    const reloaded = reduceTabView(view, {
      type: 'commits',
      generation: 2,
      total: 3,
      decorations: [],
      crowded: [],
      start: 0,
      commits: [commitInfo('new'), commitInfo('a')],
      graph: [],
      workingTreeGraph: { lane: 0, color: 0, lines: [] },
      selectedIndex: 1,
      scrollTarget: { index: 1, offset: 7 },
    });
    assert.strictEqual(reloaded.hash, view.hash);
    assert.strictEqual(reloaded.files, view.files);
    assert.strictEqual(reloaded.path, view.path);
    assert.strictEqual(reloaded.patch, view.patch);
    assert.strictEqual(reloaded.history?.selectedIndex, 1);
  });

  test('loads the files and the diff of a selected commit, ending only the files on an empty list, and nothing with no commit selected', () => {
    const loading = reduceTabView(busyTab(), { type: 'showCommit', hash: 'b' });
    assert.ok(loading.filesLoading && loading.patchLoading);
    const empty = reduceTabView(loading, {
      type: 'files',
      hash: 'b',
      files: [],
    });
    assert.ok(!empty.filesLoading && empty.patchLoading);
    const done = reduceTabView(empty, {
      type: 'diff',
      hash: 'b',
      path: undefined,
      patch: '',
    });
    assert.ok(!done.patchLoading);
    const none = reduceTabView(done, { type: 'showCommit', hash: undefined });
    assert.ok(!none.filesLoading && !none.patchLoading);
  });

  test('clears the previous commit and error when selecting another', () => {
    const view = reduceTabView(busyTab(), { type: 'showCommit', hash: 'b' });
    assert.strictEqual(view.hash, 'b');
    assert.deepStrictEqual(view.files, []);
    assert.strictEqual(view.path, undefined);
    assert.strictEqual(view.patch, '');
    assert.strictEqual(view.error, undefined);
    assert.strictEqual(view.fetching, true);
    assert.strictEqual(view.pulling, true);
    assert.strictEqual(view.pushing, true);
    assert.deepStrictEqual(view.pushingTag, ['v1']);
    assert.deepStrictEqual(view.pullingBranch, ['side']);
    assert.deepStrictEqual(view.pushingBranch, ['other']);
  });

  test('keeps a name running while another one finishes', () => {
    let view = emptyTabView;
    for (const type of [
      'pushingTag',
      'pullingBranch',
      'pushingBranch',
    ] as const) {
      view = reduceTabView(view, { type, names: ['a'] });
      view = reduceTabView(view, { type, names: ['a', 'b'] });
      view = reduceTabView(view, { type, names: ['b'] });
      assert.deepStrictEqual(view[type], ['b']);
    }
  });

  test('clears the error when selecting another file', () => {
    const view = reduceTabView(busyTab(), { type: 'showFile', path: 'y.ts' });
    assert.strictEqual(view.error, undefined);
  });

  test('fills in pages of the history, re-rendering for the selected commit', () => {
    const before = busyTab();
    const after = reduceTabView(before, {
      type: 'commitPage',
      generation: 1,
      start: 1,
      count: 1,
      commits: [commitInfo('b')],
      graph: [],
    });
    assert.strictEqual(after.history?.at(1)?.hash, 'b');
    assert.strictEqual(after.history?.getVersion(), 2);
    assert.strictEqual(after, before);
    const shown = reduceTabView(after, { type: 'showCommit', hash: 'c' });
    const selected = reduceTabView(shown, {
      type: 'commitPage',
      generation: 1,
      start: 2,
      count: 1,
      commits: [commitInfo('c')],
      graph: [],
    });
    assert.notStrictEqual(selected, shown);
  });

  test('scrolls again to a commit revealed twice at the same position', () => {
    const first = reduceTabView(busyTab(), {
      type: 'reveal',
      hash: 'a',
      index: 0,
    });
    const second = reduceTabView(first, {
      type: 'reveal',
      hash: 'a',
      index: 0,
    });
    assert.deepStrictEqual(first.scrollTarget, { index: 0 });
    assert.deepStrictEqual(second.scrollTarget, { index: 0 });
    assert.notStrictEqual(second.scrollTarget, first.scrollTarget);
  });

  test('selects a revealed commit and knows where it is before its page loads', () => {
    const view = reduceTabView(busyTab(), {
      type: 'reveal',
      hash: 'z',
      index: 1,
    });
    assert.strictEqual(view.hash, 'z');
    assert.ok(view.filesLoading && view.patchLoading);
    assert.strictEqual(view.history?.positionOf('z'), 1);
    assert.strictEqual(view.history?.at(1), undefined);
  });

  test('scrolls to the selection it was told where it is, keeping it and the file selected in it, a comparison too, as closing the filter selected it again', () => {
    const selection = comparisonOf('a', 'z');
    const tab = {
      ...reduceTabView(busyTab(), {
        type: 'reveal',
        hash: selection,
        index: 1,
      }),
      path: 'kept.txt',
    };
    const view = reduceTabView(tab, {
      type: 'revealed',
      hash: selection,
      index: 1,
    });
    assert.strictEqual(view.hash, selection);
    assert.strictEqual(view.path, 'kept.txt');
    assert.strictEqual(view.files, tab.files);
    assert.deepStrictEqual(view.scrollTarget, { index: 1 });
    assert.notStrictEqual(view.scrollTarget, tab.scrollTarget);
    assert.strictEqual(
      reduceTabView(tab, {
        type: 'revealed',
        hash: 'b',
        index: 1,
      }),
      tab,
    );
  });

  test('selects a revealed comparison and knows where the commit compared to is', () => {
    const selection = comparisonOf('a', 'z');
    const view = reduceTabView(busyTab(), {
      type: 'reveal',
      hash: selection,
      index: 1,
    });
    assert.strictEqual(view.hash, selection);
    assert.strictEqual(view.history?.positionOf('z'), 1);
    assert.strictEqual(view.history?.positionOf(selection), undefined);
  });

  test('scrolls to the offset in a row where the extension says the history was scrolled', () => {
    const view = reduceTabView(emptyTabView, {
      type: 'commits',
      generation: 1,
      total: 10,
      decorations: [],
      crowded: [],
      start: 0,
      commits: [commitInfo('a')],
      graph: [],
      workingTreeGraph: { lane: 0, color: 0, lines: [] },
      selectedIndex: 0,
      scrollTarget: { index: 5, offset: 3 },
    });
    assert.deepStrictEqual(view.scrollTarget, { index: 5, offset: 3 });
  });

  test('scrolls nowhere for a new history the extension gives no place in', () => {
    const view = reduceTabView(busyTab(), {
      type: 'commits',
      generation: 2,
      total: 10,
      decorations: [],
      crowded: [],
      start: 0,
      commits: [commitInfo('a')],
      graph: [],
      workingTreeGraph: { lane: 0, color: 0, lines: [] },
      selectedIndex: undefined,
      scrollTarget: undefined,
    });
    assert.strictEqual(view.scrollTarget, undefined);
  });

  test('asks again for the pages that came back empty', () => {
    const before = reduceTabView(emptyTabView, {
      type: 'commits',
      generation: 1,
      total: 4 * commitPageSize,
      decorations: [],
      crowded: [],
      start: 0,
      commits: [commitInfo('a')],
      graph: [],
      workingTreeGraph: { lane: 0, color: 0, lines: [] },
      selectedIndex: 0,
      scrollTarget: undefined,
    });
    const pages = () =>
      before.history?.takeMissingRuns(2 * commitPageSize, 2 * commitPageSize);
    const run = { start: commitPageSize, count: 3 * commitPageSize };
    assert.deepStrictEqual(pages(), [run]);
    const after = reduceTabView(before, {
      type: 'commitPage',
      generation: 1,
      ...run,
      commits: [],
      graph: [],
    });
    assert.strictEqual(after, before);
    assert.deepStrictEqual(pages(), [run]);
  });

  test('stops loading the selected commit when an error comes', () => {
    const loading = reduceTabView(busyTab(), { type: 'showCommit', hash: 'b' });
    const failed = reduceTabView(loading, { type: 'error', message: 'failed' });
    assert.ok(!failed.filesLoading && !failed.patchLoading);
    assert.strictEqual(failed.error, 'failed');
  });

  test('takes back an error the app says is over, but not another one shown since', () => {
    const failed = busyTab();
    assert.strictEqual(
      reduceTabView(failed, { type: 'clearError', message: 'failed' }).error,
      undefined,
    );
    assert.strictEqual(
      reduceTabView(failed, { type: 'clearError', message: 'earlier' }),
      failed,
    );
  });

  test('re-renders only when the count of working tree changes changes', () => {
    const view = reduceTabView(emptyTabView, { type: 'workingTree', files: 2 });
    assert.strictEqual(
      reduceTabView(view, { type: 'workingTree', files: 2 }),
      view,
    );
    assert.strictEqual(
      reduceTabView(view, { type: 'workingTree', files: 3 }).workingTree,
      3,
    );
  });

  test('counts the refreshes of a working tree shown, so the images its documents link load again, still counting once another tab is open', () => {
    const shown = reduceTabView(openTab(emptyTabView, 'one'), {
      type: 'showCommit',
      hash: comparisonOf('c'.repeat(40), workingTreeHash),
    });
    const once = reduceTabView(shown, { type: 'workingTree', files: 2 });
    const twice = reduceTabView(once, { type: 'workingTree', files: 2 });
    assert.strictEqual(twice.refreshes, once.refreshes + 1);
    const other = openTab(twice, 'two');
    assert.strictEqual(other.refreshes, twice.refreshes);
    const commit = reduceTabView(other, { type: 'showCommit', hash: 'c' });
    const refreshed = reduceTabView(commit, { type: 'workingTree', files: 2 });
    assert.strictEqual(
      reduceTabView(refreshed, { type: 'workingTree', files: 2 }),
      refreshed,
    );
  });

  test('drops a page of a history laid out before the current one', () => {
    const before = busyTab();
    const after = reduceTabView(before, {
      type: 'commitPage',
      generation: 0,
      start: 1,
      count: 1,
      commits: [commitInfo('b')],
      graph: [],
    });
    assert.strictEqual(after, before);
    assert.strictEqual(after.history?.at(1), undefined);
  });

  test('keeps the staged changes of the working tree apart from the unstaged ones and from all of them, starting on all of them, and ignores a late answer for a side no longer picked, All Changes included', () => {
    let view = reduceTabView(busyTab(), {
      type: 'showCommit',
      hash: workingTreeHash,
    });
    view = reduceTabView(view, {
      type: 'files',
      hash: workingTreeHash,
      files: [fileChange('a.ts')],
      staged: [fileChange('b.ts')],
      all: [fileChange('a.ts'), fileChange('b.ts')],
    });
    assert.deepStrictEqual(
      [
        view.files.map((file) => file.path),
        view.staged?.map((file) => file.path),
        view.all?.map((file) => file.path),
      ],
      [['a.ts'], ['b.ts'], ['a.ts', 'b.ts']],
    );
    view = reduceTabView(view, {
      type: 'diff',
      hash: workingTreeHash,
      path: undefined,
      patch: 'all',
    });
    assert.deepStrictEqual([view.area, view.patch], [undefined, 'all']);
    const staged = reduceTabView(view, {
      type: 'showFile',
      path: undefined,
      area: 'staged',
    });
    const header = reduceTabView(staged, { type: 'showFile', path: undefined });
    assert.strictEqual(
      reduceTabView(header, {
        type: 'diff',
        hash: workingTreeHash,
        path: undefined,
        area: 'staged',
        patch: 'late',
      }),
      header,
    );
    const picked = reduceTabView(view, {
      type: 'showFile',
      path: 'a.ts',
      area: 'unstaged',
    });
    assert.strictEqual(
      reduceTabView(picked, {
        type: 'diff',
        hash: workingTreeHash,
        path: 'a.ts',
        area: 'staged',
        patch: 'late',
      }),
      picked,
    );
    assert.strictEqual(
      reduceTabView(picked, {
        type: 'diff',
        hash: workingTreeHash,
        path: 'a.ts',
        area: 'unstaged',
        patch: 'a',
      }).patch,
      'a',
    );
    const other = reduceTabView(picked, { type: 'showCommit', hash: 'b' });
    assert.deepStrictEqual(
      [other.staged, other.all, other.area],
      [undefined, undefined, undefined],
    );
  });

  test('ignores a late answer for All Changes once Staged or Unstaged is picked, keeping the files of the side picked', () => {
    let view = reduceTabView(busyTab(), {
      type: 'showCommit',
      hash: workingTreeHash,
    });
    view = reduceTabView(view, {
      type: 'files',
      hash: workingTreeHash,
      files: [fileChange('a.ts')],
      staged: [fileChange('b.ts')],
      all: [fileChange('a.ts'), fileChange('b.ts')],
    });
    for (const [area, path] of [
      ['staged', 'b.ts'],
      ['unstaged', 'a.ts'],
    ] as const) {
      const picked = reduceTabView(view, { type: 'showFile', path, area });
      const late = [
        { type: 'diff', hash: workingTreeHash, path, patch: 'all' },
        {
          type: 'fileContent',
          hash: workingTreeHash,
          path,
          content: 'all',
          binary: false,
        },
      ] as const;
      for (const answer of late) {
        const answered = reduceTabView(picked, answer);
        assert.strictEqual(answered, picked);
        assert.deepStrictEqual(paths(answered), [path]);
      }
    }
  });

  test('shows the diff of the files of the side picked, every one for All Changes, and those of a commit as they are', () => {
    const workingTree = {
      ...emptyTabView,
      files: [fileChange('a.ts')],
      staged: [fileChange('b.ts')],
      all: [fileChange('a.ts'), fileChange('b.ts')],
    };
    assert.deepStrictEqual(paths(workingTree), ['a.ts', 'b.ts']);
    assert.deepStrictEqual(paths({ ...workingTree, area: 'staged' }), ['b.ts']);
    assert.deepStrictEqual(paths({ ...workingTree, area: 'unstaged' }), [
      'a.ts',
    ]);
    assert.deepStrictEqual(
      paths({ ...emptyTabView, files: [fileChange('c.ts')] }),
      ['c.ts'],
    );
  });

  test('ignores late answers about the commit or file selected before', () => {
    const moved = reduceTabView(busyTab(), { type: 'showCommit', hash: 'b' });
    const late = [
      { type: 'files', hash: 'a', files: [] },
      { type: 'diff', hash: 'a', path: undefined, patch: 'a' },
      {
        type: 'fileContent',
        hash: 'a',
        path: 'x.ts',
        content: 'a',
        binary: false,
      },
    ] as const;
    for (const answer of late) {
      assert.strictEqual(reduceTabView(moved, answer), moved);
    }
    const file = reduceTabView(moved, { type: 'showFile', path: 'y.ts' });
    assert.strictEqual(
      reduceTabView(file, {
        type: 'diff',
        hash: 'b',
        path: undefined,
        patch: 'b',
      }),
      file,
    );
    assert.strictEqual(
      reduceTabView(file, { type: 'diff', hash: 'b', path: 'y.ts', patch: 'y' })
        .patch,
      'y',
    );
    const none = reduceTabView(moved, { type: 'showCommit', hash: undefined });
    assert.strictEqual(reduceTabView(none, late[0]), none);
  });

  test('keeps a commit picked while a selection the app made before it was on its way', () => {
    const picked = reduceTabView(busyTab(), {
      type: 'showCommit',
      hash: 'y',
      selection: 2,
    });
    const crossed = reduceTabView(picked, {
      type: 'reveal',
      hash: 'head',
      index: 0,
      selection: 1,
    });
    assert.strictEqual(crossed.hash, 'y');
    const loaded = reduceTabView(crossed, {
      type: 'files',
      hash: 'y',
      files: [fileChange('y.ts')],
    });
    assert.deepStrictEqual(
      loaded.files.map((file) => file.path),
      ['y.ts'],
    );
    assert.ok(!loaded.filesLoading);
    for (const earlier of [1, undefined]) {
      assert.strictEqual(
        reduceTabView(picked, {
          type: 'unselect',
          ...(earlier !== undefined && { selection: earlier }),
        }),
        picked,
      );
    }
    assert.strictEqual(
      reduceTabView(picked, {
        type: 'reveal',
        hash: 'head',
        index: 0,
        selection: 2,
      }).hash,
      'head',
    );
    assert.strictEqual(
      reduceTabView(picked, { type: 'unselect', selection: 2 }).hash,
      undefined,
    );
  });

  test('drops what the previous selection showed while a file loads', () => {
    const diff = reduceTabView(busyTab(), {
      type: 'fileDiff',
      hash: 'a',
      path: 'large.json',
      diff: busyTab().diffs,
      patch: 'large',
    });
    const whole = reduceTabView(busyTab(), {
      type: 'fileContent',
      hash: 'a',
      path: 'x.ts',
      content: 'x',
      binary: false,
    });
    for (const before of [diff, whole]) {
      const view = reduceTabView(before, { type: 'showFile', path: 'y.ts' });
      assert.strictEqual(view.patch, '');
      assert.strictEqual(view.fileContent, undefined);
      assert.strictEqual(view.largeFiles.size, 0);
      assert.ok(view.patchLoading);
    }
  });

  test('drops the whole file, large files and texts of the commit selected before', () => {
    let shown = reduceTabView(busyTab(), {
      type: 'fileDiff',
      hash: 'a',
      path: 'large.json',
      diff: busyTab().diffs,
      patch: 'large',
    });
    shown = reduceTabView(shown, {
      type: 'texts',
      hash: 'a',
      diff: shown.diffs,
      texts: [{ path: 'x.ts', side: 'old', blob: '1', text: 'old' }],
    });
    shown = reduceTabView(shown, {
      type: 'fileContent',
      hash: 'a',
      path: 'x.ts',
      content: 'x',
      binary: false,
    });
    assert.ok(shown.fileContent && shown.largeFiles.size && shown.texts.size);
    for (const action of [
      { type: 'showCommit', hash: 'b' },
      { type: 'unselect' },
      { type: 'reveal', hash: 'b', index: 1 },
    ] as const) {
      const view = reduceTabView(shown, action);
      assert.strictEqual(view.fileContent, undefined, action.type);
      assert.strictEqual(view.largeFiles.size, 0, action.type);
      assert.strictEqual(view.texts.size, 0, action.type);
    }
  });

  test('shows what the extension says is selected after another tab opens', () => {
    const cleared = openTab(busyTab(), 'two');
    const view = reduceTabView(
      reduceTabView(cleared, { type: 'files', hash: 'a', files: [] }),
      { type: 'diff', hash: 'a', path: 'x.ts', patch: 'x' },
    );
    assert.strictEqual(view.hash, 'a');
    assert.strictEqual(view.path, 'x.ts');
    assert.strictEqual(view.patch, 'x');
  });

  test('shows a whole file instead of a diff, and the other way round', () => {
    const whole = reduceTabView(busyTab(), {
      type: 'fileContent',
      hash: 'a',
      path: 'y.ts',
      content: 'y',
      binary: false,
    });
    assert.strictEqual(whole.patch, '');
    assert.strictEqual(whole.fileContent?.path, 'y.ts');
    const diff = reduceTabView(whole, {
      type: 'diff',
      hash: 'a',
      path: 'x.ts',
      patch: 'patch',
    });
    assert.strictEqual(diff.fileContent, undefined);
  });

  test('keeps the files a diff names as only changed in whitespace until the next diff or selection, and notes a large file loaded so', () => {
    const view = reduceTabView(busyTab(), {
      type: 'diff',
      hash: 'a',
      path: undefined,
      patch: '',
      whitespaceOnly: ['x.ts'],
    });
    assert.deepStrictEqual(view.whitespaceOnly, ['x.ts']);
    for (const action of [
      { type: 'diff', hash: 'a', path: undefined, patch: 'saved' },
      { type: 'showFile', path: 'y.ts' },
      { type: 'showCommit', hash: 'b' },
      {
        type: 'fileContent',
        hash: 'a',
        path: 'y.ts',
        content: 'y',
        binary: false,
      },
    ] as const) {
      assert.deepStrictEqual(
        reduceTabView(view, action).whitespaceOnly,
        [],
        action.type,
      );
    }
    const loaded = (whitespaceOnly?: boolean) =>
      reduceTabView(view, {
        type: 'fileDiff',
        hash: 'a',
        path: 'big.json',
        patch: '',
        diff: view.diffs,
        ...(whitespaceOnly ? { whitespaceOnly } : {}),
      }).largeFiles.get('big.json')?.whitespaceOnly;
    assert.strictEqual(loaded(true), true);
    assert.strictEqual(loaded(), undefined);
  });

  test('counts the diffs, which the large files are fetched again for, showing those loaded until then while the same diff is read again, as a refresh of the uncommitted changes folded every one expanded and lost the place', () => {
    const view = reduceTabView(busyTab(), {
      type: 'fileDiff',
      hash: 'a',
      path: 'big.json',
      patch: '',
      diff: busyTab().diffs,
    });
    assert.ok(view.largeFiles.has('big.json'));
    assert.strictEqual(view.largeFileDiffs.get('big.json'), busyTab().diffs);
    const again = reduceTabView(view, {
      type: 'diff',
      hash: 'a',
      path: 'x.ts',
      patch: 'saved',
    });
    assert.strictEqual(again.diffs, view.diffs + 1);
    assert.strictEqual(again.largeFiles, view.largeFiles);
    assert.strictEqual(again.largeFileDiffs.get('big.json'), view.diffs);

    const answer = (hash: string, diff: number) =>
      reduceTabView(again, {
        type: 'fileDiff',
        hash,
        path: 'x.ts',
        patch: '',
        diff,
      });
    assert.strictEqual(answer('a', view.diffs), again);
    assert.ok(answer('a', again.diffs).largeFiles.has('x.ts'));
    assert.strictEqual(
      answer('a', again.diffs).largeFileDiffs.get('x.ts'),
      again.diffs,
    );
    assert.strictEqual(answer('b', again.diffs), again);
  });

  test('keeps the texts sent for the current diff with the blob each was read for, and which of them could not be read, through the next diffs of the same file', () => {
    const view = reduceTabView(busyTab(), {
      type: 'diff',
      hash: 'a',
      path: 'x.ts',
      patch: 'x',
    });
    const answer = (hash: string, diff: number) =>
      reduceTabView(view, {
        type: 'texts',
        hash,
        diff,
        texts: [
          { path: 'x.ts', side: 'old', blob: '1', text: 'old' },
          { path: 'x.ts', side: 'new', blob: '2', text: undefined },
        ],
      });
    const answered = answer('a', view.diffs);
    assert.deepStrictEqual(
      answered.texts,
      new Map([
        ['old:x.ts', { blob: '1', text: 'old' }],
        ['new:x.ts', { blob: '2', text: undefined }],
      ]),
    );
    assert.strictEqual(answer('a', view.diffs - 1), view);
    assert.strictEqual(answer('b', view.diffs), view);
    const next = reduceTabView(answered, {
      type: 'diff',
      hash: 'a',
      path: 'x.ts',
      patch: 'y',
    });
    assert.strictEqual(next.texts, answered.texts);
    const other = reduceTabView(answered, {
      type: 'diff',
      hash: 'a',
      path: 'y.ts',
      patch: 'y',
    });
    assert.deepStrictEqual(other.texts, new Map());
  });
});
