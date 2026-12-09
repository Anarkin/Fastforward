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

  test('searches the commits for as many as a filter of the list takes, a whole number up to ten thousand, or as many as the search lists when it gives none', () => {
    assert.deepStrictEqual(
      [{}, { limit: 1 }, { limit: 1000 }, { limit: 10_000 }].map(searching),
      [true, true, true, true],
    );
    assert.deepStrictEqual(
      [
        { limit: 0 },
        { limit: 10_001 },
        { limit: 2.5 },
        { limit: '1000' },
        { limit: null },
      ].map(searching),
      [false, false, false, false, false],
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
});
