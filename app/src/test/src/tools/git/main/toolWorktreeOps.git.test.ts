import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
import { sameRoot } from '../../../../../lib/main/paths';
import { realPathReached } from '../../../../../tools/git/main/folders';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import type { GitTool } from '../../../../../tools/git/main/tool';
import { FakeHost } from '../../../../helpers/fakeHost';
import { type FakePage, withNotices } from '../../../../helpers/fakePage';
import {
  closeViews,
  openView,
  type Connection,
} from '../../../../helpers/harness';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { failOnErrorsLogged, recordingLog } from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Git tool worktree add and remove', () => {
  let folder: string;
  let repository: TempRepository;
  let remote: TempRepository;
  let host: FakeHost;
  let view: GitTool;
  let page: FakePage;
  let connection: Connection;
  let baseHash: string;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('worktree-ops');
    remote = await tempRepository(path.join(folder, 'origin.git'), {
      bare: true,
    });
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.git('config', 'core.autocrlf', 'false');
    await repository.commit('base', { a: 'base\n' });
    [baseHash] = await repository.resolve('HEAD');
    await repository.git('remote', 'add', 'origin', remote.root);
    await repository.git('push', '-u', 'origin', 'main');
    await repository.git('checkout', '-b', 'remote-feat');
    await repository.commit('remote-work', { r: 'from-remote\n' });
    await repository.git('push', 'origin', 'remote-feat');
    await repository.git('checkout', 'main');
    await repository.git('branch', '-D', 'remote-feat');
    host = new FakeHost();
    ({ view, page, connection } = await openView(
      log,
      [repository.root],
      {},
      host,
    ));
    await view.idle();
  });

  afterEach(async () => {
    await connection.receive({
      type: 'selectWorktree',
      root: repository.root,
    });
    await view.idle();
    const listed = (await repository.git('worktree', 'list', '--porcelain'))
      .split('\n\n')
      .slice(1)
      .map((block) => block.split('\n')[0]?.replace(/^worktree /, ''))
      .filter((wt): wt is string => wt !== undefined && wt !== '');
    for (const wt of listed) {
      await repository
        .git('worktree', 'unlock', '--', wt)
        .catch(() => undefined);
      await repository
        .git('worktree', 'remove', '--force', '--', wt)
        .catch(() => undefined);
    }
    await repository.git('worktree', 'prune').catch(() => undefined);
    const branches = (
      await repository.git(
        'for-each-ref',
        '--format=%(refname:short)',
        'refs/heads',
      )
    )
      .split('\n')
      .filter((name) => name !== '' && name !== 'main');
    for (const branch of branches) {
      await repository.git('branch', '-D', branch).catch(() => undefined);
    }
    await connection.refresh();
    await view.idle();
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('adds worktrees for existing branch, new branch, remote tracking branch, and detached HEAD, validating targets', async () => {
    await repository.git('branch', 'unused-branch');
    await connection.refresh();

    const wtFolder = path.join(folder, 'wts');
    fs.mkdirSync(wtFolder, { recursive: true });
    host.folder = wtFolder;
    await connection.receive({
      type: 'chooseWorktreeFolder',
      root: repository.root,
      folder,
    });
    assert.strictEqual(page.last('worktreeFolder')?.folder, wtFolder);
    assert.strictEqual(host.foldersAsked.at(-1)?.[0], 'worktree');

    const nonEmpty = path.join(wtFolder, 'occupied');
    fs.mkdirSync(nonEmpty, { recursive: true });
    fs.writeFileSync(path.join(nonEmpty, 'file.txt'), 'hi\n');
    await connection.receive({
      type: 'checkWorktreeTarget',
      root: repository.root,
      folder: wtFolder,
      name: 'occupied',
    });
    assert.ok(page.last('worktreeTarget')?.problem !== undefined);

    await connection.receive({
      type: 'addWorktree',
      root: repository.root,
      folder: wtFolder,
      name: 'occupied',
      mode: 'existing',
      branch: 'unused-branch',
      switchTo: false,
      request: 1,
    });
    assert.strictEqual(page.last('refResult')?.ok, false);

    const existingDir = path.join(wtFolder, 'empty-ok');
    fs.mkdirSync(existingDir, { recursive: true });
    await connection.receive({
      type: 'addWorktree',
      root: repository.root,
      folder: wtFolder,
      name: 'empty-ok',
      mode: 'existing',
      branch: 'unused-branch',
      switchTo: true,
      request: 2,
    });
    await view.idle();
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      await sameWorktree(page.last('worktrees')?.worktree, existingDir),
      true,
    );

    await connection.receive({
      type: 'addWorktree',
      root: page.last('worktrees')?.worktree ?? existingDir,
      folder: wtFolder,
      name: 'dup-branch',
      mode: 'existing',
      branch: 'unused-branch',
      switchTo: false,
      request: 3,
    });
    assert.strictEqual(page.last('refResult')?.ok, false);
    assert.match(
      plainOf(page.last('refResult')?.error ?? ''),
      /already checked out/,
    );

    const activeRoot = page.last('worktrees')?.worktree ?? existingDir;
    await connection.receive({
      type: 'addWorktree',
      root: activeRoot,
      folder: wtFolder,
      name: 'from-commit',
      mode: 'new',
      commit: baseHash,
      branch: 'fresh-branch',
      switchTo: false,
      request: 4,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      fs.existsSync(path.join(wtFolder, 'from-commit', 'a')),
      true,
    );
    assert.strictEqual(
      sameRoot(page.last('worktrees')?.worktree ?? '', activeRoot),
      true,
    );

    await connection.receive({
      type: 'addWorktree',
      root: activeRoot,
      folder: wtFolder,
      name: 'from-remote',
      mode: 'new',
      branch: 'remote-feat',
      trackRemote: 'origin/remote-feat',
      switchTo: false,
      request: 5,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      (
        await repository.git(
          '-C',
          path.join(wtFolder, 'from-remote'),
          'rev-parse',
          '--abbrev-ref',
          '@{u}',
        )
      ).trim(),
      'origin/remote-feat',
    );

    await connection.receive({
      type: 'addWorktree',
      root: activeRoot,
      folder: wtFolder,
      name: 'detached-wt',
      mode: 'detach',
      commit: baseHash,
      switchTo: false,
      request: 6,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      (
        await repository.git(
          '-C',
          path.join(wtFolder, 'detached-wt'),
          'rev-parse',
          '--abbrev-ref',
          'HEAD',
        )
      ).trim(),
      'HEAD',
    );
  });

  test('removes inactive, active, dirty, and missing worktrees safely while guarding main, locked, and unknown paths', async () => {
    const wtFolder = path.join(folder, 'remove-wts');
    fs.mkdirSync(wtFolder, { recursive: true });
    const wtClean = path.join(wtFolder, 'wt-clean');
    const wtActive = path.join(wtFolder, 'wt-active');
    const wtDirty = path.join(wtFolder, 'wt-dirty');
    const wtMissing = path.join(wtFolder, 'wt-missing');
    const wtLocked = path.join(wtFolder, 'wt-locked');

    await repository.git('worktree', 'add', '-b', 'b-clean', '--', wtClean);
    await repository.git('worktree', 'add', '-b', 'b-active', '--', wtActive);
    await repository.git('worktree', 'add', '-b', 'b-dirty', '--', wtDirty);
    await repository.git('worktree', 'add', '-b', 'b-missing', '--', wtMissing);
    await repository.git('worktree', 'add', '-b', 'b-locked', '--', wtLocked);
    await repository.git(
      'worktree',
      'lock',
      '--reason',
      'on external drive',
      '--',
      wtLocked,
    );
    fs.writeFileSync(path.join(wtDirty, 'dirty.txt'), 'untracked\n');
    fs.rmSync(wtMissing, { recursive: true, force: true });
    await connection.refresh();
    await view.idle();

    const wtCleanRoot = await listedRoot(page, wtClean);
    const wtActiveRoot = await listedRoot(page, wtActive);
    const wtDirtyRoot = await listedRoot(page, wtDirty);
    const wtMissingRoot = await listedRoot(page, wtMissing);
    const wtLockedRoot = await listedRoot(page, wtLocked);

    const lockedInfo = page
      .last('worktrees')
      ?.worktrees?.find((wt) => sameRoot(wt.root, wtLockedRoot));
    assert.strictEqual(lockedInfo?.locked, true);
    assert.strictEqual(lockedInfo?.lockReason, 'on external drive');

    await connection.receive({
      type: 'removeWorktree',
      root: repository.root,
      targetRoot: wtCleanRoot,
    });
    assert.strictEqual(fs.existsSync(wtClean), false);
    assert.strictEqual(
      (
        await repository.git('rev-parse', '--verify', 'refs/heads/b-clean')
      ).trim(),
      baseHash,
    );

    await connection.receive({
      type: 'selectWorktree',
      root: wtActiveRoot,
    });
    await view.idle();
    const activeNow = page.last('worktrees')?.worktree ?? wtActiveRoot;
    assert.strictEqual(await sameWorktree(activeNow, wtActive), true);
    await connection.receive({
      type: 'removeWorktree',
      root: activeNow,
      targetRoot: activeNow,
    });
    await view.idle();
    assert.strictEqual(fs.existsSync(wtActive), false);
    assert.strictEqual(
      await sameWorktree(page.last('worktrees')?.worktree, repository.root),
      true,
    );

    await connection.receive({
      type: 'removeWorktree',
      root: repository.root,
      targetRoot: wtDirtyRoot,
    });
    const forceAsk = page.last('confirmForceRemoveWorktree');
    assert.ok(forceAsk !== undefined);
    assert.strictEqual(await sameWorktree(forceAsk.targetRoot, wtDirty), true);
    assert.strictEqual(fs.existsSync(wtDirty), true);

    await connection.receive({
      type: 'removeWorktree',
      root: repository.root,
      targetRoot: forceAsk.targetRoot,
      force: true,
    });
    assert.strictEqual(fs.existsSync(wtDirty), false);
    assert.strictEqual(
      (
        await repository.git('rev-parse', '--verify', 'refs/heads/b-dirty')
      ).trim(),
      baseHash,
    );

    await connection.receive({
      type: 'removeWorktree',
      root: repository.root,
      targetRoot: wtMissingRoot,
    });
    assert.strictEqual(
      page
        .last('worktrees')
        ?.worktrees?.some((wt) => sameRoot(wt.root, wtMissingRoot)),
      false,
    );

    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'removeWorktree',
        root: repository.root,
        targetRoot: repository.root,
      });
      assert.strictEqual(
        messages[0],
        strings.messages.cannotRemoveMainWorktree,
      );
    });

    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'removeWorktree',
        root: repository.root,
        targetRoot: wtLockedRoot,
      });
      assert.strictEqual(
        messages[0],
        plainOf(
          strings.messages.worktreeLocked('b-locked', 'on external drive'),
        ),
      );
    });
    assert.strictEqual(fs.existsSync(wtLocked), true);

    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'removeWorktree',
        root: repository.root,
        targetRoot: path.join(folder, 'not-a-worktree'),
      });
      assert.strictEqual(messages[0], strings.messages.worktreeMissing);
    });
  });

  test('releases a live OS file watcher before removing the active worktree', async () => {
    const wtFolder = path.join(folder, 'watched-wts');
    fs.mkdirSync(wtFolder, { recursive: true });
    const wtWatched = path.join(wtFolder, 'wt-watched');
    await repository.git('worktree', 'add', '-b', 'b-watched', '--', wtWatched);
    const opened = await openView(log, [repository.root], { watched: true });
    await opened.view.idle();
    const wtWatchedRoot = await listedRoot(opened.page, wtWatched);
    await opened.connection.receive({
      type: 'selectWorktree',
      root: wtWatchedRoot,
    });
    await opened.view.idle();
    const activeNow = opened.page.last('worktrees')?.worktree ?? wtWatchedRoot;
    assert.strictEqual(await sameWorktree(activeNow, wtWatched), true);

    await opened.connection.receive({
      type: 'removeWorktree',
      root: activeNow,
      targetRoot: activeNow,
    });
    await opened.view.idle();
    assert.strictEqual(fs.existsSync(wtWatched), false);
    assert.strictEqual(
      await sameWorktree(
        opened.page.last('worktrees')?.worktree,
        repository.root,
      ),
      true,
    );
    opened.connection.dispose();
  });

  test('supports adding and removing worktrees in a bare repository and refuses removing the last usable worktree', async () => {
    const bareFolder = path.join(folder, 'bare-case');
    fs.mkdirSync(bareFolder, { recursive: true });
    const bareRepo = await tempRepository(path.join(bareFolder, 'repo.git'), {
      bare: true,
    });
    const seed = await tempRepository(path.join(bareFolder, 'seed'));
    await seed.git('config', 'user.name', 'Test User');
    await seed.git('config', 'user.email', 'test@example.com');
    await seed.commit('seed-base', { f: 'hello\n' });
    const [seedHash] = await seed.resolve('HEAD');
    await seed.git('push', bareRepo.root, 'main');
    await bareRepo.git('symbolic-ref', 'HEAD', 'refs/heads/main');

    const wtMain = path.join(bareFolder, 'wt-main');
    await bareRepo.git(
      `--git-dir=${bareRepo.root}`,
      'worktree',
      'add',
      '--',
      wtMain,
      'main',
    );
    const bareHost = new FakeHost();
    bareHost.folders = [bareRepo.root];
    const opened = await openView(log, [], {}, bareHost);
    await opened.connection.receive({ type: 'browseRepositories' });
    await opened.view.idle();
    const activeWt = opened.page.last('worktrees')?.worktree ?? '';
    assert.strictEqual(await sameWorktree(activeWt, wtMain), true);

    await opened.connection.receive({
      type: 'addWorktree',
      root: activeWt,
      folder: bareFolder,
      name: 'wt-second',
      mode: 'new',
      commit: seedHash,
      branch: 'second',
      switchTo: true,
      request: 1,
    });
    await opened.view.idle();
    assert.strictEqual(opened.page.last('refResult')?.ok, true);
    const secondRoot = opened.page.last('worktrees')?.worktree ?? '';
    assert.strictEqual(
      await sameWorktree(secondRoot, path.join(bareFolder, 'wt-second')),
      true,
    );

    await opened.connection.receive({
      type: 'removeWorktree',
      root: secondRoot,
      targetRoot: secondRoot,
    });
    await opened.view.idle();
    assert.strictEqual(
      fs.existsSync(path.join(bareFolder, 'wt-second')),
      false,
    );
    assert.strictEqual(
      await sameWorktree(opened.page.last('worktrees')?.worktree, wtMain),
      true,
    );

    await withNotices(opened.page, 'error', async (messages) => {
      const mainNow = opened.page.last('worktrees')?.worktree ?? activeWt;
      await opened.connection.receive({
        type: 'removeWorktree',
        root: mainNow,
        targetRoot: mainNow,
      });
      assert.strictEqual(
        messages[0],
        strings.messages.cannotRemoveLastWorktree,
      );
    });
    assert.strictEqual(fs.existsSync(wtMain), true);
    opened.connection.dispose();
  });

  test('removes a missing active worktree, enforces --no-track on new branches, and rejects untrusted UNC paths', async () => {
    const wtFolder = path.join(folder, 'missing-active');
    fs.mkdirSync(wtFolder, { recursive: true });
    const wtGone = path.join(wtFolder, 'wt-gone');
    await repository.git('worktree', 'add', '-b', 'b-gone', '--', wtGone);
    await connection.refresh();
    const wtGoneRoot = await listedRoot(page, wtGone);
    await connection.receive({
      type: 'selectWorktree',
      root: wtGoneRoot,
    });
    await view.idle();
    const activeGone = page.last('worktrees')?.worktree ?? wtGoneRoot;
    assert.strictEqual(await sameWorktree(activeGone, wtGone), true);

    fs.rmSync(wtGone, { recursive: true, force: true });
    await connection.refresh();

    await connection.receive({
      type: 'removeWorktree',
      root: activeGone,
      targetRoot: activeGone,
    });
    await view.idle();
    assert.strictEqual(
      await sameWorktree(page.last('worktrees')?.worktree, repository.root),
      true,
    );
    assert.strictEqual(
      page
        .last('worktrees')
        ?.worktrees?.some((wt) => sameRoot(wt.root, wtGoneRoot)),
      false,
    );

    await repository.git('config', 'branch.autoSetupMerge', 'always');
    try {
      await connection.receive({
        type: 'addWorktree',
        root: repository.root,
        folder: wtFolder,
        name: 'wt-notrack',
        mode: 'new',
        commit: baseHash,
        branch: 'no-track-branch',
        switchTo: false,
        request: 10,
      });
      assert.strictEqual(page.last('refResult')?.ok, true);
      const upstream = await repository
        .git('config', '--get', 'branch.no-track-branch.merge')
        .catch(() => '');
      assert.strictEqual(upstream.trim(), '');
    } finally {
      await repository
        .git('config', '--unset', 'branch.autoSetupMerge')
        .catch(() => undefined);
    }

    await connection.receive({
      type: 'addWorktree',
      root: repository.root,
      folder: '\\\\evil.example\\share',
      name: 'wt-unc',
      mode: 'detach',
      commit: baseHash,
      switchTo: false,
      request: 11,
    });
    assert.strictEqual(page.last('refResult')?.ok, false);
  });

  test('matches worktrees reached through symlinked or alternate paths for target checks and removal', async () => {
    const wtFolder = path.join(folder, 'symlink-real');
    fs.mkdirSync(wtFolder, { recursive: true });
    const wtLink = path.join(folder, 'symlink-alias');
    const repoLink = path.join(folder, 'repo-alias');
    fs.symlinkSync(wtFolder, wtLink, 'junction');
    fs.symlinkSync(repository.root, repoLink, 'junction');

    const wtMissing = path.join(wtFolder, 'wt-sym-missing');
    const wtLinked = path.join(wtFolder, 'wt-sym-remove');
    await repository.git(
      'worktree',
      'add',
      '-b',
      'b-sym-missing',
      '--',
      wtMissing,
    );
    await repository.git(
      'worktree',
      'add',
      '-b',
      'b-sym-remove',
      '--',
      wtLinked,
    );
    fs.rmSync(wtMissing, { recursive: true, force: true });
    await connection.refresh();

    await connection.receive({
      type: 'checkWorktreeTarget',
      root: repository.root,
      folder: wtLink,
      name: 'wt-sym-missing',
    });
    assert.deepStrictEqual(
      page.last('worktreeTarget')?.problem,
      strings.clone.taken(path.join(wtLink, 'wt-sym-missing')),
    );

    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'removeWorktree',
        root: repository.root,
        targetRoot: repoLink,
      });
      assert.strictEqual(
        messages[0],
        strings.messages.cannotRemoveMainWorktree,
      );
    });

    await connection.receive({
      type: 'removeWorktree',
      root: repository.root,
      targetRoot: path.join(wtLink, 'wt-sym-remove'),
    });
    await view.idle();
    assert.strictEqual(fs.existsSync(wtLinked), false);

    await connection.receive({
      type: 'addWorktree',
      root: repository.root,
      folder: wtLink,
      name: 'wt-sym-active',
      mode: 'new',
      commit: baseHash,
      branch: 'b-sym-active',
      switchTo: true,
      request: 20,
    });
    await view.idle();
    assert.strictEqual(page.last('refResult')?.ok, true);
    const activeSym = page.last('worktrees')?.worktree ?? '';
    assert.strictEqual(
      sameRoot(activeSym, path.join(wtLink, 'wt-sym-active')),
      true,
    );

    fs.rmSync(path.join(wtFolder, 'wt-sym-active'), {
      recursive: true,
      force: true,
    });
    await connection.refresh();
    page.clear();

    await connection.receive({
      type: 'removeWorktree',
      root: activeSym,
      targetRoot: activeSym,
    });
    await view.idle();
    assert.strictEqual(
      await sameWorktree(page.last('worktrees')?.worktree, repository.root),
      true,
    );
    assert.strictEqual(page.last('error'), undefined);
    assert.strictEqual(
      page
        .last('worktrees')
        ?.worktrees?.some((wt) =>
          sameRoot(wt.root, path.join(wtLink, 'wt-sym-active')),
        ),
      false,
    );
  });
});

async function sameWorktree(
  a: string | undefined,
  b: string,
): Promise<boolean> {
  if (a === undefined) {
    return false;
  }
  if (sameRoot(a, b)) {
    return true;
  }
  return sameRoot(await realPathReached(a), await realPathReached(b));
}

async function listedRoot(
  targetPage: FakePage,
  expected: string,
): Promise<string> {
  const listed = targetPage.last('worktrees')?.worktrees ?? [];
  for (const wt of listed) {
    if (await sameWorktree(wt.root, expected)) {
      return wt.root;
    }
  }
  throw new Error(`worktree not listed: ${expected}`);
}
