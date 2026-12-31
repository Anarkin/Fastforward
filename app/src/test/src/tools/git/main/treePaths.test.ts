import * as assert from 'node:assert';
import { beforeEach, suite, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  listIndex: vi.fn<() => Promise<string[]>>(),
  listTree: vi.fn<() => Promise<string[]>>(),
  listUntracked: vi.fn<() => Promise<string[]>>(),
  readBlobs:
    vi.fn<
      (
        gitPath: string,
        root: string,
        ids: readonly string[],
        signal?: AbortSignal,
      ) => Promise<ReadonlyMap<string, string>>
    >(),
}));

vi.mock('../../../../../tools/git/main/fileLists', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../../../../tools/git/main/fileLists')
    >();
  return {
    ...actual,
    listIndex: mocks.listIndex,
    listTree: mocks.listTree,
    listUntracked: mocks.listUntracked,
  };
});

vi.mock('../../../../../tools/git/main/files', async (importOriginal) => {
  const actual =
    await importOriginal<
      typeof import('../../../../../tools/git/main/files')
    >();
  return {
    ...actual,
    readBlobs: mocks.readBlobs,
  };
});

import { TreePaths } from '../../../../../tools/git/main/treePaths';
import { DiffTexts } from '../../../../../tools/git/main/diffTexts';
import { Contexts } from '../../../../../tools/git/main/contexts';
import { GitSessions } from '../../../../../tools/git/main/sessions';
import { GitStorage } from '../../../../../tools/git/main/storage';
import { unattachedShell } from '../../../../../shell/main/toolContract';
import { FakeStore } from '../../../../helpers/fakeStore';
import { settingsForViews } from '../../../../helpers/harness';
import {
  clearIndexPaths,
  type Context,
  type TabWork,
} from '../../../../../tools/git/main/tabContext';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';

type GitPost = Parameters<Context['post']>[0];

function makeContext(posted: GitPost[]): Context {
  const storage = new GitStorage(settingsForViews(), new FakeStore());
  const tabStates = new Map<string, TabWork>();
  const sessions = new GitSessions(
    () => unattachedShell,
    storage,
    tabStates,
    new Map(),
  );
  const contexts = new Contexts(() => 'git', storage, tabStates, sessions);
  const tab = contexts.tabState('/repo');
  tab.hash = workingTreeHash;
  return {
    gitPath: 'git',
    root: '/repo',
    repository: '/repo',
    tab,
    session: undefined,
    post: (message) => posted.push(message),
  };
}

suite('TreePaths and DiffTexts cancellation races', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  test('ignores stale listIndex completion after clearIndexPaths and drops stale sendTree replies', async () => {
    const firstIndex = Promise.withResolvers<string[]>();
    const secondIndex = Promise.withResolvers<string[]>();
    mocks.listIndex
      .mockReturnValueOnce(firstIndex.promise)
      .mockReturnValueOnce(secondIndex.promise);
    mocks.listUntracked.mockResolvedValue([]);

    const treePaths = new TreePaths();
    const posted: GitPost[] = [];
    const context = makeContext(posted);

    const staleCheck = treePaths.inWorkingTree(context, 'old.ts');
    clearIndexPaths(context.tab);
    const freshCheck = treePaths.inWorkingTree(context, 'new.ts');

    secondIndex.resolve(['new.ts']);
    assert.strictEqual(await freshCheck, true);
    assert.deepStrictEqual(context.tab.indexPaths, ['new.ts']);

    firstIndex.resolve(['old.ts']);
    assert.strictEqual(await staleCheck, true);
    assert.deepStrictEqual(context.tab.indexPaths, ['new.ts']);

    const firstTree = Promise.withResolvers<string[]>();
    const secondTree = Promise.withResolvers<string[]>();
    mocks.listTree
      .mockReturnValueOnce(firstTree.promise)
      .mockReturnValueOnce(secondTree.promise);

    const staleTree = treePaths.sendTree(context, workingTreeHash);
    const freshTree = treePaths.sendTree(context, workingTreeHash);
    secondTree.resolve(['b.ts']);
    await freshTree;
    firstTree.resolve(['a.ts']);
    await staleTree;

    assert.deepStrictEqual(posted, [
      { type: 'tree', hash: workingTreeHash, paths: ['b.ts'] },
    ]);
  });

  test('passes an AbortSignal linked to prefetching and tab close to readBlobs in prefetchTexts', async () => {
    const seenSignals: AbortSignal[] = [];
    const gate = Promise.withResolvers<ReadonlyMap<string, string>>();
    mocks.readBlobs.mockImplementation((_git, _root, _ids, signal) => {
      if (signal !== undefined) {
        seenSignals.push(signal);
      }
      return gate.promise;
    });

    const diffTexts = new DiffTexts(new TreePaths());
    const posted: GitPost[] = [];
    const context = makeContext(posted);
    const hash = 'a'.repeat(40);
    const blob = 'b'.repeat(40);
    context.tab.prefetching = { hash, controller: new AbortController() };

    const running = diffTexts.prefetchTexts(context, hash, [
      { path: 'a.ts', side: 'new', blob },
    ]);
    assert.strictEqual(seenSignals.length, 1);
    assert.strictEqual(seenSignals[0]?.aborted, false);

    context.tab.closed.abort();
    assert.strictEqual(seenSignals[0]?.aborted, true);
    gate.reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    await running;
    assert.deepStrictEqual(posted, []);

    await diffTexts.prefetchTexts(context, hash, [
      { path: 'a.ts', side: 'new', blob },
    ]);
    assert.strictEqual(seenSignals.length, 1);
  });
});
