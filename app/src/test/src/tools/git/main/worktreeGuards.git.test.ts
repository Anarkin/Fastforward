import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test, vi } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import {
  closeViews,
  gate,
  holderOf,
  openView,
  tabOf,
  withView,
} from '../../../../helpers/harness';
import { tempRepository } from '../../../../helpers/repositories';
import { failOnErrorsLogged, recordingLog } from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

function isCallable(value: unknown): value is (...args: unknown[]) => unknown {
  return typeof value === 'function';
}

suite('Git worktree and closed-tab lifecycle guards', () => {
  let folder: string;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(() => {
    folder = tempFolder('git-worktree-guards');
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('forgetRemovedWorktree on a bare repository falls back to a remaining usable worktree instead of the bare path', async () => {
    const seed = await tempRepository(path.join(folder, 'seed'));
    await seed.commit('first', { 'a.txt': 'a\n' });
    const bare = path.join(folder, 'bare.git');
    await seed.git('clone', '--bare', seed.root, bare);
    const wt1 = path.join(folder, 'wt-one');
    const wt2 = path.join(folder, 'wt-two');
    await seed.git('-C', bare, 'worktree', 'add', '-q', '-b', 'one', wt1);
    await seed.git('-C', bare, 'worktree', 'add', '-q', '-b', 'two', wt2);

    const view = await openView(log, [wt1]);
    try {
      await view.view.idle();
      const storage: unknown = Reflect.get(view.view, 'storage');
      assert.ok(typeof storage === 'object' && storage !== null);
      const setWorktree = Reflect.get(storage, 'setWorktree');
      assert.ok(isCallable(setWorktree));
      await Reflect.apply(setWorktree, storage, [bare, wt1]);

      await seed.git('-C', bare, 'worktree', 'remove', '--force', wt1);
      assert.strictEqual(fs.existsSync(wt1), false);

      const opening = holderOf(view.view, 'forgetRemovedWorktree');
      const forget = Reflect.get(opening, 'forgetRemovedWorktree');
      assert.ok(isCallable(forget));
      await Reflect.apply(forget, opening, [bare]);

      const worktreeOf = Reflect.get(storage, 'worktreeOf');
      assert.ok(isCallable(worktreeOf));
      const kept: unknown = Reflect.apply(worktreeOf, storage, [bare]);
      assert.strictEqual(
        fs.realpathSync.native(String(kept)),
        fs.realpathSync.native(wt2),
      );
    } finally {
      await closeViews();
    }
  });

  test('removeWorktree rejects untrusted UNC shares and device paths before touching fs.realpath', async () => {
    const repo = await tempRepository(path.join(folder, 'unc-guard'));
    await repo.commit('init', { 'a.txt': 'a\n' });
    await withView(log, [repo.root], async (own) => {
      await own.view.idle();
      const realpathCalls: string[] = [];
      const spy = vi
        .spyOn(fs.promises, 'realpath')
        .mockImplementation((target) => {
          realpathCalls.push(String(target));
          return Promise.resolve(String(target));
        });
      try {
        const untrustedUnc = '\\\\attacker.invalid\\share\\wt';
        const deviceTarget = '\\\\.\\pipe\\example-test';
        await own.connection.receive({
          type: 'removeWorktree',
          root: repo.root,
          targetRoot: untrustedUnc,
        });
        await own.connection.receive({
          type: 'removeWorktree',
          root: repo.root,
          targetRoot: deviceTarget,
        });
        await own.view.idle();
        assert.strictEqual(
          realpathCalls.some(
            (called) =>
              called.includes('attacker.invalid') || called.includes('pipe'),
          ),
          false,
        );
        const notice = own.page.last('notice');
        assert.ok(notice);
        assert.strictEqual(notice.level, 'error');
        assert.strictEqual(
          plainOf(notice.message),
          plainOf(strings.messages.worktreeMissing),
        );
      } finally {
        spy.mockRestore();
      }
    });
  });

  test('does not run queued tab messages after loadingHistory settles on a closed tab and aborts sendCommit/sendDiff on closed tabs', async () => {
    const repo = await tempRepository(path.join(folder, 'closed-tab'));
    await repo.commit('base', { 'a.txt': 'base\n' });
    await repo.git('checkout', '-q', '-b', 'side');
    await repo.commit('side', { 'b.txt': 'side\n' });
    await repo.git('checkout', '-q', 'main');
    const [head] = await repo.resolve('HEAD');

    await withView(log, [repo.root], async (own) => {
      await own.view.idle();
      const states: unknown = Reflect.get(own.view, 'tabStates');
      assert.ok(states instanceof Map);
      const tabState: unknown = states.get(repo.root);
      assert.ok(typeof tabState === 'object' && tabState !== null);

      const historyGate = gate();
      Reflect.set(tabState, 'loadingHistory', historyGate.opened);

      const remotes: unknown = Reflect.get(own.view, 'remotes');
      assert.ok(typeof remotes === 'object' && remotes !== null);
      const originalReceive = Reflect.get(remotes, 'receive');
      assert.ok(isCallable(originalReceive));
      let checkoutCalls = 0;
      Reflect.set(remotes, 'receive', (...args: unknown[]) => {
        checkoutCalls += 1;
        return Reflect.apply(originalReceive, remotes, args);
      });

      const queued = own.connection.receive({
        type: 'checkout',
        root: repo.root,
        target: { kind: 'commit', hash: 'f'.repeat(40) },
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      await own.connection.receive({
        type: 'closeTab',
        tab: tabOf(own.page, repo.root),
      });
      historyGate.open();
      await queued;
      assert.strictEqual(checkoutCalls, 0);

      const diffs: unknown = Reflect.get(own.view, 'diffs');
      assert.ok(typeof diffs === 'object' && diffs !== null);
      const closedTab = {
        ...Object(tabState),
        hash: head,
        path: 'a.txt',
        closed: new AbortController(),
        loadingFiles: new AbortController(),
        loadingDiff: new AbortController(),
        loadingSelection: new AbortController(),
        files: [],
        shown: { diff: undefined },
      };
      closedTab.closed.abort();
      const posted: unknown[] = [];
      const fakeContext = {
        gitPath: repo.gitPath,
        root: repo.root,
        repository: repo.root,
        tab: closedTab,
        post: (msg: unknown) => posted.push(msg),
      };
      const sendCommit = Reflect.get(diffs, 'sendCommit');
      const sendDiff = Reflect.get(diffs, 'sendDiff');
      assert.ok(isCallable(sendCommit));
      assert.ok(isCallable(sendDiff));
      await Reflect.apply(sendCommit, diffs, [fakeContext]);
      await Reflect.apply(sendDiff, diffs, [fakeContext, head]);
      assert.deepStrictEqual(posted, []);
    });
  });
});
