import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { gitToHostDecoder } from '../../../../../tools/git/shared/protocol';

const wellFormed = (message: unknown): boolean =>
  gitToHostDecoder.decode(message) !== undefined;

const viewing = (more: object) =>
  wellFormed({
    type: 'viewFile',
    root: '/repo',
    path: 'a.ts',
    ...more,
  });

const searching = (more: object) =>
  wellFormed({
    type: 'searchCommits',
    root: '/repo',
    query: 'fix',
    options: { caseSensitive: false, wholeWord: false, regex: false },
    ...more,
  });

const cloning = (more: object) =>
  wellFormed({
    type: 'clone',
    url: 'https://example.com/a.git',
    folder: '/code',
    name: 'a',
    ...more,
  });

suite('Git message checks', () => {
  test('views a file from the working tree, a blob or a version it takes, and nothing else', () => {
    assert.deepStrictEqual(
      [
        {},
        { blob: 'b'.repeat(40) },
        { rev: 'HEAD' },
        { rev: 'index' },
        { rev: `${'c'.repeat(40)}^` },
      ].map(viewing),
      [true, true, true, true, true],
    );
    assert.deepStrictEqual(
      [{ rev: 'main' }, { rev: '--output=x' }, { rev: 5 }].map(viewing),
      [false, false, false],
    );
  });

  test('searches the commits for as many as a filter of the list takes, a whole number up to ten thousand, or as many as the search lists when it gives none, bounding query length', () => {
    assert.deepStrictEqual(
      [
        {},
        { limit: 1 },
        { limit: 1000 },
        { limit: 10_000 },
        { query: 'a'.repeat(1000) },
      ].map(searching),
      [true, true, true, true, true],
    );
    assert.deepStrictEqual(
      [
        { limit: 0 },
        { limit: 10_001 },
        { limit: 2.5 },
        { limit: '1000' },
        { limit: null },
        { query: 'a'.repeat(1001) },
      ].map(searching),
      [false, false, false, false, false, false],
    );
    assert.deepStrictEqual(
      [
        { type: 'lookupHash', root: '/repo', query: 'a'.repeat(64) },
        { type: 'lookupHash', root: '/repo', query: 'a'.repeat(65) },
        {
          type: 'scrolled',
          root: '/repo',
          hash: 'a'.repeat(160),
          offset: 0,
          report: 1,
        },
        {
          type: 'scrolled',
          root: '/repo',
          hash: 'a'.repeat(161),
          offset: 0,
          report: 1,
        },
      ].map(wellFormed),
      [true, false, true, false],
    );
  });

  test('clones only from a URL into a folder under a name, each a string', () => {
    assert.deepStrictEqual(
      [{}, { url: 7 }, { folder: null }, { name: ['a'] }].map(cloning),
      [true, false, false, false],
    );
  });

  test('chooses the folder of a clone from a folder, and checks its target in a folder under a name, each a string', () => {
    assert.deepStrictEqual(
      [
        { type: 'chooseCloneFolder', folder: '/code' },
        { type: 'chooseCloneFolder', folder: 7 },
        { type: 'checkCloneTarget', folder: '/code', name: 'a' },
        { type: 'checkCloneTarget', folder: '/code', name: null },
        { type: 'checkCloneTarget', folder: {}, name: 'a' },
      ].map((message) => wellFormed(JSON.parse(JSON.stringify(message)))),
      [true, false, true, false, false],
    );
  });

  test('accepts only valid pull modes, push modes/options, and finishOperation payloads', () => {
    const hash = 'a'.repeat(40);
    assert.deepStrictEqual(
      [
        { type: 'pull', root: '/repo', mode: 'fast-forward' },
        { type: 'pull', root: '/repo', mode: 'rebase-autostash' },
        { type: 'pull', root: '/repo', mode: 'invalid' },
        { type: 'pullBranch', root: '/repo', name: 'side', mode: 'merge' },
        { type: 'pullBranch', root: '/repo', name: 'side', mode: 123 },
        {
          type: 'push',
          root: '/repo',
          mode: 'force-with-lease',
          expectedCommit: hash,
        },
        { type: 'push', root: '/repo', mode: 'hard' },
        { type: 'push', root: '/repo', expectedCommit: 'x'.repeat(65) },
        { type: 'push', root: '/repo', remote: 'origin' },
        { type: 'push', root: '/repo', remote: 'r'.repeat(257) },
        {
          type: 'pushBranch',
          root: '/repo',
          name: 'side',
          mode: 'force',
        },
        {
          type: 'finishOperation',
          root: '/repo',
          kind: 'rebase',
          step: 'continue',
        },
        {
          type: 'finishOperation',
          root: '/repo',
          kind: 'cherry-pick',
          step: 'abort',
        },
        {
          type: 'finishOperation',
          root: '/repo',
          kind: 'revert',
          step: 'continue',
        },
        {
          type: 'finishOperation',
          root: '/repo',
          kind: 'bisect',
          step: 'abort',
        },
        {
          type: 'finishOperation',
          root: '/repo',
          kind: 'merge',
          step: 'retry',
        },
      ].map(wellFormed),
      [
        true,
        true,
        false,
        true,
        false,
        true,
        false,
        false,
        true,
        false,
        true,
        true,
        true,
        true,
        false,
        false,
      ],
    );
  });

  test('accepts only valid branch and tag management messages', () => {
    const hash = 'a'.repeat(40);
    assert.deepStrictEqual(
      [
        {
          type: 'createBranch',
          root: '/repo',
          name: 'feature',
          commit: hash,
          checkout: true,
          request: 1,
        },
        {
          type: 'createBranch',
          root: '/repo',
          name: 'feature',
          commit: hash,
          checkout: true,
          request: 0,
        },
        {
          type: 'createBranch',
          root: '/repo',
          name: 'x'.repeat(513),
          commit: hash,
          checkout: true,
        },
        {
          type: 'createBranch',
          root: '/repo',
          name: 'feature',
          commit: 'x'.repeat(65),
          checkout: true,
        },
        {
          type: 'createBranch',
          root: '/repo',
          name: 'feature',
          commit: hash,
          checkout: 'yes',
        },
        { type: 'renameBranch', root: '/repo', name: 'old', to: 'new' },
        { type: 'renameBranch', root: '/repo', name: 'old', to: 42 },
        { type: 'deleteBranch', root: '/repo', name: 'side' },
        { type: 'deleteBranch', root: '/repo', name: 'side', force: true },
        { type: 'deleteBranch', root: '/repo', name: 'side', force: 'yes' },
        {
          type: 'deleteRemoteBranch',
          root: '/repo',
          remote: 'origin',
          name: 'side',
        },
        { type: 'deleteRemoteBranch', root: '/repo', remote: 1, name: 'side' },
        { type: 'createTag', root: '/repo', name: 'v1', commit: hash },
        {
          type: 'createTag',
          root: '/repo',
          name: 'v1',
          commit: hash,
          message: 'Release notes',
        },
        {
          type: 'createTag',
          root: '/repo',
          name: 'v1',
          commit: hash,
          message: 'm'.repeat(65_537),
        },
        { type: 'deleteTag', root: '/repo', name: 'v1' },
        {
          type: 'deleteRemoteTag',
          root: '/repo',
          remote: 'origin',
          name: 'v1',
        },
        {
          type: 'deleteRemoteTag',
          root: '/repo',
          remote: 'origin',
          name: null,
        },
      ].map(wellFormed),
      [
        true,
        false,
        false,
        false,
        false,
        true,
        false,
        true,
        true,
        false,
        true,
        false,
        true,
        true,
        false,
        true,
        true,
        false,
      ],
    );
  });

  test('accepts only valid stash and carry-checkout messages', () => {
    const hash = 'a'.repeat(40);
    assert.deepStrictEqual(
      [
        {
          type: 'createStash',
          root: '/repo',
          mode: 'all',
          includeUntracked: true,
          keepIndex: false,
          message: 'wip',
          request: 1,
        },
        {
          type: 'createStash',
          root: '/repo',
          mode: 'staged',
          includeUntracked: false,
          keepIndex: false,
        },
        {
          type: 'createStash',
          root: '/repo',
          mode: 'partial',
          includeUntracked: true,
          keepIndex: false,
        },
        {
          type: 'createStash',
          root: '/repo',
          mode: 'all',
          includeUntracked: 'yes',
          keepIndex: false,
        },
        {
          type: 'createStash',
          root: '/repo',
          mode: 'all',
          includeUntracked: true,
          keepIndex: false,
          message: 'm'.repeat(1025),
        },
        {
          type: 'applyStash',
          root: '/repo',
          name: 'stash@{0}',
          commit: hash,
        },
        {
          type: 'applyStash',
          root: '/repo',
          name: 'stash@{0}',
          commit: 'x'.repeat(65),
        },
        {
          type: 'popStash',
          root: '/repo',
          name: 'stash@{0}',
          commit: hash,
        },
        {
          type: 'dropStash',
          root: '/repo',
          name: 'stash@{0}',
          commit: hash,
        },
        {
          type: 'stashBranch',
          root: '/repo',
          name: 'from-stash',
          stashName: 'stash@{0}',
          stashCommit: hash,
          request: 2,
        },
        {
          type: 'stashBranch',
          root: '/repo',
          name: 'from-stash',
          stashName: 'stash@{0}',
          stashCommit: hash,
          request: 0,
        },
        {
          type: 'carryCheckout',
          root: '/repo',
          target: { kind: 'branch', name: 'feature' },
          action: 'stash',
        },
        {
          type: 'carryCheckout',
          root: '/repo',
          target: { kind: 'newBranch', name: 'topic', commit: hash },
          action: 'stash-and-pop',
        },
        {
          type: 'carryCheckout',
          root: '/repo',
          target: { kind: 'newBranch', name: 'topic', commit: 'x'.repeat(65) },
          action: 'stash',
        },
        {
          type: 'carryCheckout',
          root: '/repo',
          target: { kind: 'commit', hash },
          action: 'discard',
        },
      ].map(wellFormed),
      [
        true,
        true,
        false,
        false,
        false,
        true,
        false,
        true,
        true,
        true,
        false,
        true,
        true,
        false,
        false,
      ],
    );
  });

  test('accepts only valid history operation and conflict resolution messages', () => {
    const hash = 'a'.repeat(40);
    assert.deepStrictEqual(
      [
        {
          type: 'merge',
          root: '/repo',
          target: { kind: 'branch', name: 'feature' },
          mode: 'default',
        },
        {
          type: 'merge',
          root: '/repo',
          target: { kind: 'remote', name: 'origin/main' },
          mode: 'squash',
        },
        {
          type: 'merge',
          root: '/repo',
          target: { kind: 'remote-tag', name: 'origin/v1' },
          mode: 'default',
        },
        {
          type: 'merge',
          root: '/repo',
          target: { kind: 'branch', name: 'feature' },
          mode: 'ff-only',
        },
        {
          type: 'rebase',
          root: '/repo',
          target: { kind: 'commit', hash },
          mode: 'autostash',
        },
        {
          type: 'rebase',
          root: '/repo',
          target: { kind: 'tag', name: 'v1' },
          mode: 'interactive',
        },
        { type: 'cherryPick', root: '/repo', commit: hash },
        { type: 'cherryPick', root: '/repo', commit: 'x'.repeat(65) },
        { type: 'revert', root: '/repo', commit: hash },
        { type: 'revert', root: '/repo', commit: 42 },
        { type: 'reset', root: '/repo', commit: hash, mode: 'soft' },
        { type: 'reset', root: '/repo', commit: hash, mode: 'hard' },
        { type: 'reset', root: '/repo', commit: hash, mode: 'keep' },
        {
          type: 'resolveConflict',
          root: '/repo',
          path: 'src/a.ts',
          side: 'ours',
        },
        {
          type: 'resolveConflict',
          root: '/repo',
          path: 'src/a.ts',
          side: 'theirs',
        },
        {
          type: 'resolveConflict',
          root: '/repo',
          path: 'src/a.ts',
          side: 'both',
        },
      ].map(wellFormed),
      [
        true,
        true,
        false,
        false,
        true,
        false,
        true,
        false,
        true,
        false,
        true,
        true,
        false,
        true,
        true,
        false,
      ],
    );
  });

  test('accepts only valid worktree management messages', () => {
    const hash = 'a'.repeat(40);
    assert.deepStrictEqual(
      [
        { type: 'chooseWorktreeFolder', root: '/repo', folder: '/code' },
        { type: 'chooseWorktreeFolder', root: '/repo' },
        { type: 'chooseWorktreeFolder', root: '/repo', folder: 42 },
        {
          type: 'checkWorktreeTarget',
          root: '/repo',
          folder: '/code',
          name: 'repo-feat',
        },
        {
          type: 'checkWorktreeTarget',
          root: '/repo',
          folder: '/code',
          name: null,
        },
        {
          type: 'addWorktree',
          root: '/repo',
          folder: '/code',
          name: 'repo-feat',
          mode: 'new',
          commit: hash,
          branch: 'feat',
          switchTo: true,
          request: 1,
        },
        {
          type: 'addWorktree',
          root: '/repo',
          folder: '/code',
          name: 'repo-feat',
          mode: 'existing',
          branch: 'feat',
          switchTo: false,
        },
        {
          type: 'addWorktree',
          root: '/repo',
          folder: '/code',
          name: 'repo-feat',
          mode: 'detach',
          commit: hash,
          switchTo: true,
        },
        {
          type: 'addWorktree',
          root: '/repo',
          folder: '/code',
          name: 'repo-feat',
          mode: 'orphan',
          switchTo: true,
        },
        {
          type: 'addWorktree',
          root: '/repo',
          folder: '/code',
          name: 'repo-feat',
          mode: 'new',
          switchTo: 'yes',
        },
        {
          type: 'removeWorktree',
          root: '/repo',
          targetRoot: '/code/repo-feat',
        },
        {
          type: 'removeWorktree',
          root: '/repo',
          targetRoot: '/code/repo-feat',
          force: true,
        },
        {
          type: 'removeWorktree',
          root: '/repo',
          targetRoot: '/code/repo-feat',
          force: 'yes',
        },
      ].map(wellFormed),
      [
        true,
        true,
        false,
        true,
        false,
        true,
        true,
        true,
        false,
        false,
        true,
        true,
        false,
      ],
    );
  });
});
