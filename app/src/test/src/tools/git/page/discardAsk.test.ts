import * as assert from 'node:assert';
import { describe, test } from 'vitest';
import {
  discardAllCounts,
  discardAskMessage,
  discardConfirmContent,
  discardFilesCounts,
  discardFolderCounts,
} from '../../../../../tools/git/page/discardAsk';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { createGitStore } from '../../../../../tools/git/page/store';
import type {
  FileChange,
  GitToHost,
} from '../../../../../tools/git/shared/protocol';

const change = (
  path: string,
  status: FileChange['status'] = 'M',
  extra: Partial<FileChange> = {},
): FileChange => ({
  path,
  oldPath: undefined,
  status,
  insertions: 1,
  deletions: 0,
  ...extra,
});

describe('discardAsk', () => {
  test('counts tracked and untracked files in folders and scopes while excluding conflicts, nested repos, and submodules', () => {
    const unstaged = [
      change('src/a.ts', 'M'),
      change('src/new.ts', 'U'),
      change('src/conflicted.ts', 'M', { conflict: true }),
      change('src/nested/', 'U'),
      change('src/sub', 'M', { submodule: true }),
      change('other.ts', 'D'),
    ];
    const staged = [
      change('src/a.ts', 'M'),
      change('staged.ts', 'A'),
      change('src/sub', 'M', { submodule: true }),
    ];

    assert.deepStrictEqual(discardFolderCounts(unstaged, 'src'), {
      trackedCount: 1,
      untrackedCount: 1,
    });
    assert.deepStrictEqual(discardAllCounts(unstaged, staged, 'unstaged'), {
      trackedCount: 2,
      untrackedCount: 1,
    });
    assert.deepStrictEqual(discardAllCounts(unstaged, staged, 'all'), {
      trackedCount: 3,
      untrackedCount: 1,
    });
    assert.deepStrictEqual(
      discardFilesCounts(unstaged, [
        'src/a.ts',
        'src/new.ts',
        'src/conflicted.ts',
        'src/sub',
      ]),
      {
        paths: ['src/a.ts', 'src/new.ts'],
        trackedCount: 1,
        untrackedCount: 1,
      },
    );
  });

  test('builds confirmation messages using the platform bin wording for untracked files', () => {
    const winUntracked = discardConfirmContent(
      { kind: 'file', path: 'new.txt', untracked: true },
      'win32',
    );
    assert.match(winUntracked.message, /the Recycle Bin/);

    const macUntracked = discardConfirmContent(
      { kind: 'file', path: 'new.txt', untracked: true },
      'darwin',
    );
    assert.match(macUntracked.message, /the Trash/);

    const mixedFolder = discardConfirmContent(
      { kind: 'folder', path: 'src', trackedCount: 2, untrackedCount: 1 },
      'win32',
    );
    assert.match(mixedFolder.message, /2 files.*1 untracked file.*Recycle Bin/);

    const allChanges = discardConfirmContent(
      { kind: 'all', scope: 'all', trackedCount: 3, untrackedCount: 2 },
      'linux',
    );
    assert.match(allChanges.message, /3 files.*HEAD.*2 untracked files.*Trash/);

    const fewFiles = discardConfirmContent(
      {
        kind: 'files',
        paths: ['a.ts', 'b.ts'],
        trackedCount: 2,
        untrackedCount: 0,
      },
      'win32',
    );
    assert.match(fewFiles.message, /2 files/);
    assert.strictEqual(fewFiles.lines.length, 2);

    const manyFiles = discardConfirmContent(
      {
        kind: 'files',
        paths: ['1', '2', '3', '4', '5', '6'],
        trackedCount: 6,
        untrackedCount: 0,
      },
      'win32',
    );
    assert.strictEqual(manyFiles.lines.length, 0);
    assert.deepStrictEqual(
      discardAskMessage({
        kind: 'files',
        paths: ['a.ts', 'b.ts'],
        trackedCount: 2,
        untrackedCount: 0,
      }),
      { type: 'discard', paths: ['a.ts', 'b.ts'] },
    );
    assert.deepStrictEqual(
      discardAskMessage({ kind: 'file', path: 'foo', untracked: false }),
      { type: 'discard', paths: ['foo'] },
    );
    assert.deepStrictEqual(
      discardAskMessage({
        kind: 'folder',
        path: 'foo',
        trackedCount: 1,
        untrackedCount: 1,
      }),
      { type: 'discard', paths: ['foo'], folder: true },
    );
  });

  test('store askDiscard and answerDiscard post discard messages only when confirmed', () => {
    const posted: GitToHost[] = [];
    const store = createGitStore((message) => posted.push(message), {
      tab: { ...emptyTabView, root: '/repo' },
    });

    store.getState().askDiscard({
      kind: 'file',
      path: 'a.ts',
      untracked: false,
    });
    assert.ok(store.getState().discardAsked !== undefined);
    store.getState().answerDiscard(false);
    assert.strictEqual(store.getState().discardAsked, undefined);
    assert.deepStrictEqual(posted, []);

    store.getState().askDiscard({
      kind: 'lines',
      label: 'hunk',
      path: 'a.ts',
      removed: [2],
      added: [2, 3],
      oldBlob: 'aaa',
      newBlob: 'bbb',
    });
    store.getState().answerDiscard(true);
    assert.deepStrictEqual(posted, [
      {
        type: 'discardLines',
        root: '/repo',
        path: 'a.ts',
        removed: [2],
        added: [2, 3],
        oldBlob: 'aaa',
        newBlob: 'bbb',
      },
    ]);
  });
});
