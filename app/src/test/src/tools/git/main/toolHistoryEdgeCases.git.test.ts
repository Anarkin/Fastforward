import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
import { resolveConflictedFile } from '../../../../../tools/git/main/conflictOps';
import type { GitTool } from '../../../../../tools/git/main/tool';
import { workingTreeFiles } from '../../../../../tools/git/main/workingTree';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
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
import {
  failOnErrorsLogged,
  recordingLog,
  takeErrorsLogged,
} from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Git tool history edge cases, config overrides, and submodules', () => {
  let folder: string;
  let repository: TempRepository;
  let view: GitTool;
  let page: FakePage;
  let connection: Connection;
  let baseHash: string;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('history-edge');
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.git('config', 'core.autocrlf', 'false');
    await repository.commit('base', {
      shared: 'base\n',
      keep: 'keep\n',
      '-dash.txt': 'base\n',
      'a[1].txt': 'base\n',
    });
    [baseHash] = await repository.resolve('HEAD');
    ({ view, page, connection } = await openView(log, [repository.root]));
    await view.idle();
  });

  afterEach(async () => {
    await repository
      .git('config', '--unset', 'merge.ff')
      .catch(() => undefined);
    await repository
      .git('config', '--unset', 'rebase.autoStash')
      .catch(() => undefined);
    await repository.git('merge', '--abort').catch(() => undefined);
    await repository.git('rebase', '--abort').catch(() => undefined);
    await repository.git('cherry-pick', '--abort').catch(() => undefined);
    await repository.git('revert', '--abort').catch(() => undefined);
    await repository.git('stash', 'clear').catch(() => undefined);
    await repository.git('checkout', '-f', 'main');
    await repository.git('reset', '--hard', baseHash);
    await repository.git('clean', '-fdx');
    const excludePath = path.join(repository.root, '.git', 'info', 'exclude');
    if (fs.existsSync(excludePath)) {
      fs.writeFileSync(excludePath, '');
    }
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
    const tags = (
      await repository.git(
        'for-each-ref',
        '--format=%(refname:short)',
        'refs/tags',
      )
    )
      .split('\n')
      .filter(Boolean);
    for (const tag of tags) {
      await repository.git('tag', '-d', tag).catch(() => undefined);
    }
    await connection.refresh();
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  const inProgressNow = () => page.last('repository')?.inProgress;

  test('marks conflicted submodules and refuses ours/theirs resolution on them', async () => {
    const subRepo = await tempRepository(path.join(folder, 'sub-origin'));
    await subRepo.git('config', 'user.name', 'Test User');
    await subRepo.git('config', 'user.email', 'test@example.com');
    await subRepo.commit('sub-base', { 'sub.txt': 'v0\n' });
    await subRepo.commit('sub-ours', { 'sub.txt': 'ours\n' });
    const [subOurs] = await subRepo.resolve('HEAD');
    await subRepo.git('checkout', '-b', 'sub-side', 'HEAD~1');
    await subRepo.commit('sub-theirs', { 'sub.txt': 'theirs\n' });
    const [subTheirs] = await subRepo.resolve('HEAD');
    await subRepo.git('checkout', 'main');

    const superRepo = await tempRepository(path.join(folder, 'super'));
    await superRepo.git('config', 'user.name', 'Test User');
    await superRepo.git('config', 'user.email', 'test@example.com');
    await superRepo.commit('super-base', { 'root.txt': 'base\n' });
    await superRepo.git(
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      subRepo.root,
      'deps/sub',
    );
    await superRepo.git('commit', '-m', 'add submodule');
    await superRepo.git('checkout', '-b', 'side');
    await superRepo.git('-C', 'deps/sub', 'fetch', 'origin', 'sub-side');
    await superRepo.git('-C', 'deps/sub', 'checkout', subTheirs);
    await superRepo.git('add', 'deps/sub');
    await superRepo.git('commit', '-m', 'advance sub to theirs');
    await superRepo.git('checkout', 'main');
    await superRepo.git('-C', 'deps/sub', 'checkout', subOurs);
    await superRepo.git('checkout', '-b', 'main-sub');
    await superRepo.git('-C', 'deps/sub', 'checkout', 'HEAD~1');
    await superRepo.git('add', 'deps/sub');
    await superRepo.git('commit', '-m', 'move sub to base');

    await assert.rejects(() => superRepo.git('merge', 'side'));
    const unmergedBefore = (
      await superRepo.git('ls-files', '-u', '--', 'deps/sub')
    ).trim();
    assert.notStrictEqual(unmergedBefore, '');

    const tree = await workingTreeFiles(superRepo.gitPath, superRepo.root);
    const unstagedSub = tree.files.find((file) => file.path === 'deps/sub');
    const allSub = tree.all?.files.find((file) => file.path === 'deps/sub');
    assert.strictEqual(unstagedSub?.conflict, true);
    assert.strictEqual(unstagedSub?.submodule, true);
    assert.strictEqual(allSub?.conflict, true);
    assert.strictEqual(allSub?.submodule, true);

    const direct = await resolveConflictedFile(
      superRepo.gitPath,
      superRepo.root,
      'deps/sub',
      'theirs',
    );
    assert.strictEqual(direct, 'submodule');
    assert.strictEqual(
      (await superRepo.git('ls-files', '-u', '--', 'deps/sub')).trim(),
      unmergedBefore,
    );

    const opened = await openView(log, [superRepo.root]);
    await opened.view.idle();
    let errorNotices: string[] = [];
    await withNotices(opened.page, 'error', async (messages) => {
      await opened.connection.receive({
        type: 'resolveConflict',
        root: superRepo.root,
        path: 'deps/sub',
        side: 'theirs',
      });
      errorNotices = [...messages];
    });
    assert.match(errorNotices[0] ?? '', /submodule/i);
    assert.strictEqual(
      (await superRepo.git('ls-files', '-u', '--', 'deps/sub')).trim(),
      unmergedBefore,
    );
    await superRepo.git('merge', '--abort');

    await superRepo.git('checkout', '-b', 'del-sub', 'main');
    await superRepo.git('rm', '-f', 'deps/sub');
    await superRepo.git('commit', '-m', 'remove submodule');
    await superRepo.git('checkout', 'main-sub');
    await assert.rejects(() => superRepo.git('merge', 'del-sub'));
    const delTree = await workingTreeFiles(superRepo.gitPath, superRepo.root);
    const delSub = delTree.files.find((file) => file.path === 'deps/sub');
    assert.strictEqual(delSub?.conflict, true);
    assert.strictEqual(delSub?.submodule, true);
    assert.strictEqual(
      await resolveConflictedFile(
        superRepo.gitPath,
        superRepo.root,
        'deps/sub',
        'theirs',
      ),
      'submodule',
    );
    assert.strictEqual(
      fs.existsSync(path.join(superRepo.root, 'deps', 'sub')),
      true,
    );
    opened.connection.dispose();
  });

  test('honors explicit merge and rebase modes under merge.ff, rebase.autoStash, and ignored-file collisions', async () => {
    await repository.git('checkout', '-b', 'div-side');
    await repository.commit('side-work', { sideOnly: 'side\n' });
    await repository.git('checkout', 'main');
    await repository.commit('main-work', { mainOnly: 'main\n' });
    const [mainBefore] = await repository.resolve('HEAD');
    await repository.git('config', 'merge.ff', 'only');
    await connection.refresh();

    await connection.receive({
      type: 'merge',
      root: repository.root,
      target: { kind: 'branch', name: 'div-side' },
      mode: 'default',
    });
    const mergeParents = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(/\s+/);
    assert.strictEqual(mergeParents.length, 3);

    await repository.git('reset', '--hard', mainBefore);
    await connection.refresh();
    await connection.receive({
      type: 'merge',
      root: repository.root,
      target: { kind: 'branch', name: 'div-side' },
      mode: 'squash',
    });
    assert.strictEqual(
      (await repository.git('diff', '--cached', '--name-only')).trim(),
      'sideOnly',
    );

    await repository.git('reset', '--hard', baseHash);
    await repository.git('branch', '-D', 'div-side');
    await repository.git('checkout', '-b', 'ff-side');
    await repository.commit('ff-work', { ffOnly: 'ff\n' });
    const [ffTip] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await repository.git('config', 'merge.ff', 'false');
    await connection.refresh();

    await connection.receive({
      type: 'merge',
      root: repository.root,
      target: { kind: 'branch', name: 'ff-side' },
      mode: 'default',
    });
    assert.strictEqual((await repository.resolve('HEAD'))[0], ffTip);

    await repository.git('reset', '--hard', baseHash);
    await connection.refresh();
    await connection.receive({
      type: 'merge',
      root: repository.root,
      target: { kind: 'branch', name: 'ff-side' },
      mode: 'squash',
    });
    assert.strictEqual(
      (await repository.git('diff', '--cached', '--name-only')).trim(),
      'ffOnly',
    );

    await repository.git('reset', '--hard', baseHash);
    await repository.git('config', '--unset', 'merge.ff');
    await repository.git('config', 'rebase.autoStash', 'true');
    await repository.commit('main-ahead', { mainFile: '1\n' });
    fs.writeFileSync(path.join(repository.root, 'keep'), 'dirty-no-stash\n');
    await connection.refresh();

    let rebaseErrors: string[] = [];
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'rebase',
        root: repository.root,
        target: { kind: 'branch', name: 'ff-side' },
        mode: 'default',
      });
      rebaseErrors = [...messages];
    });
    assert.match(rebaseErrors[0] ?? '', /Couldn't rebase onto/);
    takeErrorsLogged(
      logged,
      /Rebasing onto ff-side failed/,
      /unstaged changes/,
    );

    await repository.git('checkout', '--', 'keep');
    await repository.git('config', '--unset', 'rebase.autoStash');
    await repository.git('reset', '--hard', baseHash);
    fs.writeFileSync(
      path.join(repository.root, '.git', 'info', 'exclude'),
      'ffOnly\n',
    );
    fs.writeFileSync(path.join(repository.root, 'ffOnly'), 'local-ignored\n');
    await connection.refresh();

    for (const mode of ['default', 'squash'] as const) {
      let ignoreErrors: string[] = [];
      await withNotices(page, 'error', async (messages) => {
        await connection.receive({
          type: 'merge',
          root: repository.root,
          target: { kind: 'branch', name: 'ff-side' },
          mode,
        });
        ignoreErrors = [...messages];
      });
      assert.match(ignoreErrors[0] ?? '', /Couldn't merge/);
      assert.strictEqual(
        fs.readFileSync(path.join(repository.root, 'ffOnly'), 'utf8'),
        'local-ignored\n',
      );
      takeErrorsLogged(
        logged,
        /Merging ff-side failed/,
        /which git ignores here/,
      );
    }
  });

  test('covers squash conflicts, autostash conflicts, merge cherry-pick, revert continue/skip, special paths, leading-dash refs, and guardReady', async () => {
    await repository.git('checkout', '-b', 'side');
    await repository.commit('side-edit', {
      shared: 'side\n',
      '-dash.txt': 'side-dash\n',
      'a[1].txt': 'side-glob\n',
      extra: 'from-side\n',
    });
    await repository.git('checkout', 'main');
    await repository.commit('main-edit', {
      shared: 'main\n',
      '-dash.txt': 'main-dash\n',
      'a[1].txt': 'main-glob\n',
    });
    await connection.refresh();

    let squashConflictNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'merge',
        root: repository.root,
        target: { kind: 'branch', name: 'side' },
        mode: 'squash',
      });
      squashConflictNotices = [...messages];
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);
    assert.match(
      squashConflictNotices[0] ?? '',
      /Squashing "side" stopped with conflicts\./,
    );
    assert.doesNotMatch(squashConflictNotices[0] ?? '', /discard/);

    let conflictedGuardNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'merge',
        root: repository.root,
        target: { kind: 'branch', name: 'side' },
        mode: 'default',
      });
      conflictedGuardNotices = [...messages];
    });
    assert.match(
      conflictedGuardNotices[0] ?? '',
      /Resolve conflicts in the working tree first/,
    );

    assert.strictEqual(
      await resolveConflictedFile(
        repository.gitPath,
        repository.root,
        'keep',
        'ours',
      ),
      'notConflicted',
    );
    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: '-dash.txt',
      side: 'theirs',
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, '-dash.txt'), 'utf8'),
      'side-dash\n',
    );
    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'a[1].txt',
      side: 'theirs',
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'a[1].txt'), 'utf8'),
      'side-glob\n',
    );

    await repository.git('reset', '--hard', baseHash);
    await repository.git('branch', '-D', 'side');

    await repository.git('checkout', '-b', 'm-side', baseHash);
    await repository.commit('m-side-c', { mergedPick: 'picked-merge\n' });
    await repository.git('checkout', '-b', 'm-host', baseHash);
    await repository.commit('m-host-c', { hostFile: 'host\n' });
    await repository.git('merge', '--no-ff', '-m', 'merge for pick', 'm-side');
    const [mergeForPick] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await connection.refresh();

    await connection.receive({
      type: 'cherryPick',
      root: repository.root,
      commit: mergeForPick,
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'mergedPick'), 'utf8'),
      'picked-merge\n',
    );

    await repository.commit('rev1', { shared: 'r1\n' });
    const [rev1] = await repository.resolve('HEAD');
    await repository.commit('rev2', { shared: 'r2\n' });
    await connection.refresh();
    await connection.receive({
      type: 'revert',
      root: repository.root,
      commit: rev1,
    });
    assert.strictEqual(inProgressNow(), 'revert');

    let inProgressGuardNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'cherryPick',
        root: repository.root,
        commit: rev1,
      });
      inProgressGuardNotices = [...messages];
    });
    assert.match(
      inProgressGuardNotices[0] ?? '',
      /Finish or abort the revert in progress first/,
    );

    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'shared',
      side: 'theirs',
    });
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'revert',
      step: 'continue',
    });
    assert.strictEqual(inProgressNow(), undefined);

    await repository.commit('rev3', { keep: 'k1\n' });
    const [rev3] = await repository.resolve('HEAD');
    await repository.commit('rev4', { keep: 'k2\n' });
    await connection.refresh();
    await connection.receive({
      type: 'revert',
      root: repository.root,
      commit: rev3,
    });
    assert.strictEqual(inProgressNow(), 'revert');
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'revert',
      step: 'skip',
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'keep'), 'utf8'),
      'k2\n',
    );

    await repository.git('reset', '--hard', baseHash);
    await repository.git('checkout', '-b', 'auto-onto', baseHash);
    await repository.commit('auto-onto-c', { keep: 'onto-keep\n' });
    await repository.git('update-ref', 'refs/tags/-dash-tag', 'HEAD');
    await repository.git('checkout', 'main');
    await repository.commit('auto-main-c', { other: 'm\n' });
    fs.writeFileSync(path.join(repository.root, 'keep'), 'dirty-keep\n');
    await connection.refresh();

    let autostashNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'rebase',
        root: repository.root,
        target: { kind: 'tag', name: '-dash-tag' },
        mode: 'autostash',
      });
      autostashNotices = [...messages];
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.match(
      autostashNotices[0] ?? '',
      /reapplying your stashed changes hit conflicts/,
    );
    assert.notStrictEqual((await repository.git('ls-files', '-u')).trim(), '');

    const unbornRepo = await tempRepository(path.join(folder, 'unborn'));
    const openedUnborn = await openView(log, [unbornRepo.root]);
    await openedUnborn.view.idle();
    let unbornErrors: string[] = [];
    await withNotices(openedUnborn.page, 'error', async (messages) => {
      await openedUnborn.connection.receive({
        type: 'reset',
        root: unbornRepo.root,
        commit: baseHash,
        mode: 'mixed',
      });
      unbornErrors = [...messages];
    });
    assert.match(unbornErrors[0] ?? '', /Make an initial commit first/);
    openedUnborn.connection.dispose();
  });
});
