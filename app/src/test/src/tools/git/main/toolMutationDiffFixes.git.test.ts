import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test, vi } from 'vitest';
import { comparisonOf } from '../../../../../lib/shared/comparisons';
import { fsPromises } from '../../../../../lib/main/files';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { tabsKey } from '../../../../../shell/main/storage';
import { rebaseUpstream } from '../../../../../tools/git/main/branches';
import { resolveConflictedFile } from '../../../../../tools/git/main/conflictOps';
import { discardLineSelection } from '../../../../../tools/git/main/discardOps';
import { maxFileSize, readFile } from '../../../../../tools/git/main/files';
import { rebaseOnto } from '../../../../../tools/git/main/historyOps';
import {
  applyLineSelection,
  hasUnsafeLineEncoding,
  rawFilePatch,
} from '../../../../../tools/git/main/indexOps';
import { readInProgress } from '../../../../../tools/git/main/inProgressOps';
import { blobAt } from '../../../../../tools/git/main/objects';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import { waitFor } from '../../../../helpers/fixtures';
import { withNotices } from '../../../../helpers/fakePage';
import {
  closeViews,
  everyTabFetchedByHand,
  gate,
  openView,
  stubMethod,
  withView,
} from '../../../../helpers/harness';
import { tempRepository } from '../../../../helpers/repositories';
import {
  failOnErrorsLogged,
  recordingLog,
  takeErrorsLogged,
} from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const gitPath = 'git';

function fieldOf(target: object, key: string): object {
  const value: unknown = Reflect.get(target, key);
  assert.ok(typeof value === 'object' && value !== null, `${key} should exist`);
  return value;
}

function callableOf(
  target: object,
  key: string,
): (...args: unknown[]) => unknown {
  const value: unknown = Reflect.get(target, key);
  assert.ok(typeof value === 'function', `${key} should be a function`);
  return (...args: unknown[]) => Reflect.apply(value, target, args);
}

const utf16leBom = (text: string) =>
  Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(text, 'utf16le')]);

suite('Git tool mutation, diff, patch slicing, and object fixes', () => {
  let folder: string;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(() => {
    folder = tempFolder('git-mut-diff');
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('pullBranch racing with a queued checkout pulls the requested branch instead of the newly checked-out HEAD', async () => {
    const dir = path.join(folder, 'pull-race');
    const remote = await tempRepository(path.join(dir, 'remote'), {
      bare: true,
    });
    const local = await tempRepository(path.join(dir, 'local'));
    await local.commit('base', { 'base.txt': 'base\n' });
    await local.git('remote', 'add', 'origin', remote.root);
    await local.git('push', '-u', 'origin', 'main');
    await local.git('checkout', '-b', 'feature');
    await local.commit('feature-1', { 'feat.txt': 'v1\n' });
    await local.git('push', '-u', 'origin', 'feature');

    const other = await tempRepository(path.join(dir, 'other'));
    await other.git('remote', 'add', 'origin', remote.root);
    await other.git('fetch', 'origin');
    await other.git('checkout', '-B', 'main', 'origin/main');
    await other.commit('main-remote', { 'main.txt': 'm2\n' });
    await other.git('push', 'origin', 'main');
    const [mainRemote] = await other.resolve('HEAD');
    await other.git('checkout', '-B', 'feature', 'origin/feature');
    await other.commit('feature-remote', { 'feat.txt': 'v2\n' });
    await other.git('push', 'origin', 'feature');
    const [featureRemote] = await other.resolve('HEAD');

    const [mainBefore] = await local.resolve('refs/heads/main');

    await withView(log, [local.root], async (own) => {
      await own.view.idle();
      const held = gate();
      let checkoutStarted = false;
      stubMethod(own.view, 'checkoutNow', async (original, ...args) => {
        if (!checkoutStarted) {
          checkoutStarted = true;
          await held.opened;
        }
        return original(...args);
      });

      const checkingOut = own.connection.receive({
        type: 'checkout',
        root: local.root,
        target: { kind: 'branch', name: 'main' },
      });
      await waitFor(() => checkoutStarted, 'checkout to pause on queue');

      const pulling = own.connection.receive({
        type: 'pullBranch',
        root: local.root,
        name: 'feature',
        mode: 'fast-forward',
      });
      held.open();
      await Promise.all([checkingOut, pulling]);

      const [headAfter] = await local.resolve('HEAD');
      const [mainAfter] = await local.resolve('refs/heads/main');
      const [featureAfter] = await local.resolve('refs/heads/feature');
      assert.strictEqual(headAfter, mainBefore);
      assert.strictEqual(mainAfter, mainBefore);
      assert.strictEqual(featureAfter, featureRemote);
      assert.notStrictEqual(mainAfter, mainRemote);
    });
  });

  test('pullBranch re-checks HEAD inside worktreeQueue when checkout interleaves after initial refsOf', async () => {
    const dir = path.join(folder, 'pull-interleave');
    const remote = await tempRepository(path.join(dir, 'remote'), {
      bare: true,
    });
    const local = await tempRepository(path.join(dir, 'local'));
    await local.commit('base', { 'base.txt': 'base\n' });
    await local.git('remote', 'add', 'origin', remote.root);
    await local.git('push', '-u', 'origin', 'main');
    await local.git('checkout', '-b', 'feature');
    await local.commit('feature-1', { 'feat.txt': 'v1\n' });
    await local.git('push', '-u', 'origin', 'feature');

    const other = await tempRepository(path.join(dir, 'other'));
    await other.git('remote', 'add', 'origin', remote.root);
    await other.git('fetch', 'origin');
    await other.git('checkout', '-B', 'main', 'origin/main');
    await other.commit('main-remote', { 'main.txt': 'm2\n' });
    await other.git('push', 'origin', 'main');
    await other.git('checkout', '-B', 'feature', 'origin/feature');
    await other.commit('feature-remote', { 'feat.txt': 'v2\n' });
    await other.git('push', 'origin', 'feature');

    const [mainBefore] = await local.resolve('refs/heads/main');
    const [featureBefore] = await local.resolve('refs/heads/feature');

    await withView(log, [local.root], async (own) => {
      await own.view.idle();
      const remotes = fieldOf(own.view, 'remotes');
      const access = fieldOf(remotes, 'access');
      const core = fieldOf(access, 'core');
      const originalRefsOf = callableOf(core, 'refsOf');
      let interleaved: Promise<void> | undefined;
      Reflect.set(core, 'refsOf', async (...args: unknown[]) => {
        const result = await Promise.resolve(originalRefsOf(...args));
        if (interleaved === undefined) {
          interleaved = own.connection.receive({
            type: 'checkout',
            root: local.root,
            target: { kind: 'branch', name: 'main' },
          });
        }
        return result;
      });

      let notices: string[] = [];
      await withNotices(own.page, 'info', async (messages) => {
        await own.connection.receive({
          type: 'pullBranch',
          root: local.root,
          name: 'feature',
          mode: 'merge',
        });
        await interleaved;
        notices = messages;
      });

      const [mainAfter] = await local.resolve('refs/heads/main');
      const [featureAfter] = await local.resolve('refs/heads/feature');
      assert.strictEqual(mainAfter, mainBefore);
      assert.strictEqual(featureAfter, featureBefore);
      assert.ok(
        notices.includes(
          plainOf(strings.messages.pullNeedsCheckout('feature')),
        ),
      );
    });
  });

  test('rebase with autostash refuses to overwrite untracked or ignored files staged for cached removal and leaves no half-started rebase', async () => {
    const dir = path.join(folder, 'rebase-autostash');
    const repo = await tempRepository(dir);
    await repo.commit('base', { 'a.txt': 'a\n', '.env': 'original\n' });
    await repo.git('branch', 'upstream');
    await repo.git('checkout', 'upstream');
    await repo.commit('upstream-change', { 'b.txt': 'b\n' });
    await repo.git('checkout', 'main');
    await repo.commit('local-change', { 'c.txt': 'c\n' });
    const [head] = await repo.resolve('HEAD');

    await repo.git('rm', '--cached', '--quiet', '.env');
    fs.writeFileSync(path.join(repo.root, '.env'), 'local-secret\n');

    for (const run of [
      () => rebaseUpstream(gitPath, repo.root, 'refs/heads/upstream', true),
      () => rebaseOnto(gitPath, repo.root, 'refs/heads/upstream', 'autostash'),
    ]) {
      await assert.rejects(run(), {
        message: plainOf(strings.overwrites.untracked(['.env'])),
      });
      assert.strictEqual(
        fs.readFileSync(path.join(repo.root, '.env'), 'utf8'),
        'local-secret\n',
      );
      assert.strictEqual(await readInProgress(gitPath, repo.root), undefined);
      assert.deepStrictEqual(await repo.resolve('HEAD'), [head]);
    }

    fs.writeFileSync(path.join(repo.root, '.git', 'info', 'exclude'), '.env\n');
    for (const run of [
      () => rebaseUpstream(gitPath, repo.root, 'refs/heads/upstream', true),
      () => rebaseOnto(gitPath, repo.root, 'refs/heads/upstream', 'autostash'),
    ]) {
      await assert.rejects(run(), {
        message: plainOf(strings.overwrites.untracked(['.env'])),
      });
      assert.strictEqual(
        fs.readFileSync(path.join(repo.root, '.env'), 'utf8'),
        'local-secret\n',
      );
      assert.strictEqual(await readInProgress(gitPath, repo.root), undefined);
      assert.deepStrictEqual(await repo.resolve('HEAD'), [head]);
    }
  });

  test('resolveConflictedFile resolves a file/directory delete conflict without deleting the directory', async () => {
    const dir = path.join(folder, 'df-conflict');
    const repo = await tempRepository(dir);
    await repo.commit('base', { 'base.txt': 'base\n' });
    await repo.git('checkout', '-b', 'file-branch');
    await repo.commit('add-file', { foo: 'file-content\n' });
    await repo.git('checkout', 'main');
    await repo.commit('add-dir', { 'foo/bar.txt': 'dir-content\n' });
    const mergeBase = (
      await repo.git('merge-base', 'main', 'file-branch')
    ).trim();
    await repo.git('read-tree', '-m', mergeBase, 'main', 'file-branch');

    const result = await resolveConflictedFile(
      gitPath,
      repo.root,
      'foo',
      'ours',
    );
    assert.strictEqual(result, 'resolved');
    const unmerged = await repo.git('ls-files', '-u', '--', 'foo');
    assert.strictEqual(unmerged.includes('\tfoo\n'), false);
    assert.strictEqual(
      fs.readFileSync(path.join(repo.root, 'foo', 'bar.txt'), 'utf8'),
      'dir-content\n',
    );
  });

  test('interactive fetch started during a background fetch preserves changed status and refreshes refs', async () => {
    const dir = path.join(folder, 'fetch-coalesce');
    const remote = await tempRepository(path.join(dir, 'remote'), {
      bare: true,
    });
    const local = await tempRepository(path.join(dir, 'local'));
    await local.commit('first', { 'a.txt': '1\n' });
    await local.git('remote', 'add', 'origin', remote.root);
    await local.git('push', '-u', 'origin', 'main');
    const pusher = await tempRepository(path.join(dir, 'pusher'));
    await pusher.git('pull', remote.root, 'main');

    const opened = await openView(
      log,
      [local.root],
      true,
      undefined,
      () => () => undefined,
    );
    try {
      await everyTabFetchedByHand(opened.store);
      await opened.view.idle();
      await pusher.commit('remote-second', { 'a.txt': '2\n' });
      await pusher.git('push', remote.root, 'main');
      const [remoteHead] = await pusher.resolve('HEAD');

      const fetches = fieldOf(opened.view, 'fetches');
      const remoteAccess = fieldOf(fetches, 'access');
      const remoteWork = fieldOf(remoteAccess, 'remoteWork');
      const activeFetches: unknown = Reflect.get(remoteWork, 'fetches');
      assert.ok(activeFetches instanceof Map);
      const bgDone = gate();
      const userStarted = gate();
      let bgEntered = false;
      const refreshed: unknown[] = [];
      stubMethod(
        opened.view,
        'refreshFetched',
        async (original, context: unknown, fetched: unknown) => {
          refreshed.push(fetched);
          return original(context, fetched);
        },
      );
      const originalStartFetch = callableOf(fetches, 'startFetch');
      Reflect.set(
        fetches,
        'startFetch',
        (at: unknown, interactive: unknown) => {
          const started: unknown = originalStartFetch(at, interactive);
          assert.ok(
            typeof started === 'object' &&
              started !== null &&
              'fetched' in started,
          );
          if (interactive === false && !bgEntered) {
            bgEntered = true;
            const originalFetched = started.fetched;
            assert.ok(originalFetched instanceof Promise);
            const wrapped = {
              ...started,
              fetched: originalFetched
                .then(async (res: unknown) => {
                  await bgDone.opened;
                  return res;
                })
                .finally(() => {
                  if (activeFetches.get(local.root) === wrapped) {
                    activeFetches.delete(local.root);
                  }
                }),
            };
            activeFetches.set(local.root, wrapped);
            return wrapped;
          }
          if (interactive === true) {
            userStarted.open();
          }
          return started;
        },
      );

      const bgRun = callableOf(fetches, 'fetchInBackground');
      const bgPromise = Promise.resolve(bgRun(local.root));
      await waitFor(() => bgEntered, 'background fetch to start');

      const userPromise = opened.connection.receive({
        type: 'fetch',
        root: local.root,
      });
      await userStarted.opened;
      bgDone.open();
      await Promise.all([bgPromise, userPromise]);

      assert.deepStrictEqual(refreshed, [{ failed: false, changed: true }]);
      await waitFor(
        () =>
          (opened.page.last('repository')?.refs ?? []).some(
            (ref) => ref.kind === 'remote' && ref.commit === remoteHead,
          ),
        'remote ref to refresh after coalesced fetch',
      );
    } finally {
      opened.connection.dispose();
    }
  });

  test('line-level stage and discard reject binary and symlink diffs before reading disk, and hasUnsafeLineEncoding caps file size', async () => {
    const dir = path.join(folder, 'line-encoding-guards');
    const repo = await tempRepository(dir);
    fs.writeFileSync(
      path.join(repo.root, 'bin.dat'),
      Buffer.from([0x00, 0x01, 0x02, 0x03]),
    );
    await repo.git('add', 'bin.dat');
    fs.writeFileSync(
      path.join(repo.root, 'tmp-old'),
      Buffer.from([0x63, 0x61, 0x66, 0xe9]),
    );
    const oldLinkBlob = (await repo.git('hash-object', '-w', 'tmp-old')).trim();
    fs.rmSync(path.join(repo.root, 'tmp-old'));
    await repo.git(
      'update-index',
      '--add',
      '--cacheinfo',
      `120000,${oldLinkBlob},sym`,
    );
    await repo.git('commit', '-m', 'init');

    fs.writeFileSync(
      path.join(repo.root, 'bin.dat'),
      Buffer.from([0x00, 0x01, 0x04, 0x05]),
    );
    fs.writeFileSync(
      path.join(repo.root, 'tmp-new'),
      Buffer.from([0x63, 0x61, 0x66, 0xe8]),
    );
    const newLinkBlob = (await repo.git('hash-object', '-w', 'tmp-new')).trim();
    fs.rmSync(path.join(repo.root, 'tmp-new'));
    await repo.git('update-index', '--cacheinfo', `120000,${newLinkBlob},sym`);

    const readSpy = vi.spyOn(fsPromises, 'readFile');
    const openSpy = vi.spyOn(fsPromises, 'open');
    const lstatSpy = vi.spyOn(fsPromises, 'lstat');
    try {
      const staged = await applyLineSelection(gitPath, repo.root, {
        path: 'bin.dat',
        area: 'unstaged',
        selection: { removed: new Set([1]), added: new Set() },
      });
      assert.strictEqual(staged, 'empty');
      const stagedLink = await applyLineSelection(gitPath, repo.root, {
        path: 'sym',
        area: 'staged',
        selection: { removed: new Set([1]), added: new Set() },
      });
      assert.strictEqual(stagedLink, 'empty');
      const discarded = await discardLineSelection(
        gitPath,
        repo.root,
        {
          path: 'bin.dat',
          selection: { removed: new Set([1]), added: new Set() },
        },
        () => Promise.resolve(),
      );
      assert.strictEqual(discarded, 'empty');
      assert.strictEqual(readSpy.mock.calls.length, 0);
      assert.strictEqual(openSpy.mock.calls.length, 0);
      assert.strictEqual(lstatSpy.mock.calls.length, 0);
    } finally {
      readSpy.mockRestore();
      openSpy.mockRestore();
      lstatSpy.mockRestore();
    }

    const hugePath = path.join(repo.root, 'huge.txt');
    const oldBuf = Buffer.concat([
      Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
      Buffer.alloc(maxFileSize + 1024, 0x61),
    ]);
    const newBuf = Buffer.concat([
      Buffer.from([0x63, 0x61, 0x66, 0xe8, 0x0a]),
      Buffer.alloc(maxFileSize + 1024, 0x61),
    ]);
    fs.writeFileSync(hugePath, oldBuf);
    await repo.git('add', 'huge.txt');
    await repo.git('commit', '-m', 'add huge latin1');
    fs.writeFileSync(hugePath, newBuf);

    const raw = await rawFilePatch(
      gitPath,
      repo.root,
      'huge.txt',
      undefined,
      'unstaged',
    );
    assert.ok(raw !== undefined);
    assert.strictEqual(
      await hasUnsafeLineEncoding(
        gitPath,
        repo.root,
        raw,
        'unstaged',
        'huge.txt',
      ),
      true,
    );
  });

  test('rejects working-tree..working-tree selection and ignores loadFileDiff for non-changed paths', async () => {
    const dir = path.join(folder, 'ipc-guards');
    const repo = await tempRepository(dir);
    await repo.commit('first', { 'src/a.txt': 'one\n' });
    await repo.commit('second', { 'src/a.txt': 'two\n' });
    const [head] = await repo.resolve('HEAD');

    await withView(log, [repo.root], async (own) => {
      await own.view.idle();
      own.page.clear();

      const selfWorkingTree = comparisonOf(workingTreeHash, workingTreeHash);
      await own.connection.receive({
        type: 'selectCommit',
        root: repo.root,
        hash: selfWorkingTree,
      });
      assert.ok(
        own.page.messages.some(
          (message) =>
            message.type === 'error' &&
            plainOf(message.message) ===
              plainOf(strings.commits.notInHistory(selfWorkingTree)),
        ),
      );
      assert.strictEqual(own.page.last('diff'), undefined);

      own.page.clear();
      await own.connection.receive({
        type: 'selectCommit',
        root: repo.root,
        hash: head,
      });
      own.page.clear();

      for (const badPath of ['.', '', 'src', 'missing.txt', '../outside']) {
        await own.connection.receive({
          type: 'loadFileDiff',
          root: repo.root,
          hash: head,
          path: badPath,
          diff: 1,
        });
      }
      assert.strictEqual(own.page.last('fileDiff'), undefined);
    });
  });

  test('line-level stage and discard on CRLF files with missing trailing newline preserve pure CRLF endings', async () => {
    const dir = path.join(folder, 'crlf-slice');
    const repo = await tempRepository(dir);
    await repo.git('config', 'core.autocrlf', 'false');
    const file = path.join(repo.root, 'crlf.txt');

    fs.writeFileSync(file, 'a\r\nb');
    await repo.git('add', 'crlf.txt');
    await repo.git('commit', '-m', 'base');

    fs.writeFileSync(file, 'a\r\nb\r\nc\r\n');
    const staged = await applyLineSelection(gitPath, repo.root, {
      path: 'crlf.txt',
      area: 'unstaged',
      selection: { removed: new Set(), added: new Set([3]) },
    });
    assert.strictEqual(staged, 'applied');
    const indexed = await repo.git('show', ':0:crlf.txt');
    assert.strictEqual(indexed, 'a\r\nb\r\nc\r\n');

    await repo.git('commit', '-m', 'three lines');
    fs.writeFileSync(file, 'a\r\nb');
    const discarded = await discardLineSelection(
      gitPath,
      repo.root,
      {
        path: 'crlf.txt',
        selection: { removed: new Set([3]), added: new Set() },
      },
      () => Promise.resolve(),
    );
    assert.strictEqual(discarded, 'applied');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'a\r\nb\r\nc\r\n');
  });

  test('ignoreWhitespace handles CP1252 and UTF-16 whitespace-only files cleanly with and without showEntireFile', async () => {
    const dir = path.join(folder, 'ws-encodings');
    const repo = await tempRepository(dir);
    fs.writeFileSync(
      path.join(repo.root, 'latin.txt'),
      Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0a]),
    );
    fs.writeFileSync(path.join(repo.root, 'wide.txt'), utf16leBom('hello\n'));
    await repo.git('add', 'latin.txt', 'wide.txt');
    await repo.git('commit', '-m', 'base');

    fs.writeFileSync(
      path.join(repo.root, 'latin.txt'),
      Buffer.from([0x20, 0x20, 0x63, 0x61, 0x66, 0xe9, 0x0a]),
    );
    fs.writeFileSync(path.join(repo.root, 'wide.txt'), utf16leBom('  hello\n'));
    await repo.git('add', 'latin.txt', 'wide.txt');
    await repo.git('commit', '-m', 'ws only');
    const [wsCommit] = await repo.resolve('HEAD');

    await withView(log, [repo.root], async (own) => {
      await own.view.idle();
      await own.connection.receive({
        type: 'setIgnoreWhitespace',
        ignore: true,
      });
      await own.connection.receive({ type: 'setShowEntireFile', show: false });
      await own.connection.receive({
        type: 'selectCommit',
        root: repo.root,
        hash: wsCommit,
      });
      const wholeDiff = own.page.last('diff');
      assert.strictEqual(wholeDiff?.patch, '');
      assert.deepStrictEqual((wholeDiff?.whitespaceOnly ?? []).toSorted(), [
        'latin.txt',
        'wide.txt',
      ]);

      await own.connection.receive({ type: 'setShowEntireFile', show: true });
      await own.connection.receive({
        type: 'selectFile',
        root: repo.root,
        hash: wsCommit,
        path: 'latin.txt',
      });
      const latinDiff = own.page.last('diff');
      assert.deepStrictEqual(latinDiff?.whitespaceOnly, ['latin.txt']);
      assert.match(
        latinDiff?.patch ?? '',
        /^diff --git a\/latin\.txt b\/latin\.txt\n(?:(?!@@).*\n)*@@ -1 \+1 @@\n {3}café\n$/,
      );

      await own.connection.receive({
        type: 'selectFile',
        root: repo.root,
        hash: wsCommit,
        path: 'wide.txt',
      });
      const wideDiff = own.page.last('diff');
      assert.deepStrictEqual(wideDiff?.whitespaceOnly, ['wide.txt']);
      assert.match(
        wideDiff?.patch ?? '',
        /^diff --git a\/wide\.txt b\/wide\.txt\n(?:(?!@@).*\n)*@@ -1 \+1 @@\n {3}hello\n$/,
      );
    });
  });

  test('readFile, blobAt, and viewFile reject commit directories, empty paths, and outside-repo index specs', async () => {
    const dir = path.join(folder, 'objects-and-views');
    const repo = await tempRepository(dir);
    await repo.commit('fix something', { 'sub/a.txt': 'hello\n' });
    const [head] = await repo.resolve('HEAD');

    await assert.rejects(readFile(gitPath, repo.root, head, 'sub'), {
      message: strings.errors.notInCommit('sub', head),
    });
    await assert.rejects(readFile(gitPath, repo.root, head, ''), {
      message: strings.errors.notInCommit('', head),
    });

    assert.strictEqual(
      await blobAt(gitPath, repo.root, head, 'sub'),
      undefined,
    );
    assert.strictEqual(
      await blobAt(gitPath, repo.root, 'HEAD', 'sub'),
      undefined,
    );
    assert.ok(
      (await blobAt(gitPath, repo.root, 'index', 'sub/a.txt')) !== undefined,
    );

    await withView(log, [repo.root], async (own) => {
      await own.view.idle();
      own.page.clear();
      await own.connection.receive({
        type: 'viewFile',
        root: repo.root,
        path: 'sub',
        rev: head,
      });
      const tabsAfterDir = own.store.get(tabsKey);
      const viewerTabsAfterDir = Array.isArray(tabsAfterDir)
        ? tabsAfterDir.filter(
            (tab: unknown) =>
              typeof tab === 'object' &&
              tab !== null &&
              'tool' in tab &&
              tab.tool === 'viewer',
          )
        : [];
      assert.strictEqual(viewerTabsAfterDir.length, 0);
      assert.ok(
        own.page.messages.some(
          (message) =>
            message.type === 'notice' &&
            plainOf(message.message) ===
              plainOf(strings.diff.viewMissing('sub')),
        ),
      );

      own.page.clear();
      await own.connection.receive({
        type: 'viewFile',
        root: repo.root,
        path: '/fix',
        rev: 'index',
      });
      assert.ok(
        own.page.messages.some(
          (message) =>
            message.type === 'notice' &&
            message.level === 'error' &&
            plainOf(message.message).includes(
              strings.errors.outsideRepository('/fix'),
            ),
        ),
      );
    });
    takeErrorsLogged(logged);
  });
});
