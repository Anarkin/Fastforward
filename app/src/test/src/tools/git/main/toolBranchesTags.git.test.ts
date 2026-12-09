import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
import type { GitTool } from '../../../../../tools/git/main/tool';
import { waitFor } from '../../../../helpers/fixtures';
import { holdFetches } from '../../../../helpers/gitFixtures';
import type { Connection } from '../../../../helpers/harness';
import { closeViews, openView } from '../../../../helpers/harness';
import { type FakePage, withNotices } from '../../../../helpers/fakePage';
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

suite('Git tool branches and tags', () => {
  let folder: string;
  let repository: TempRepository;
  let remote: TempRepository;
  let slashRemote: TempRepository;
  let view: GitTool;
  let page: FakePage;
  let connection: Connection;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('branches-tags');
    remote = await tempRepository(path.join(folder, 'remote'), { bare: true });
    slashRemote = await tempRepository(path.join(folder, 'slash-remote'), {
      bare: true,
    });
    repository = await tempRepository(path.join(folder, 'local'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.commit('base', { shared: 'base\n' });
    await repository.commit('second', { shared: 'second\n' });
    await repository.git('remote', 'add', 'origin', remote.root);
    await repository.git('remote', 'add', 'team/fork', slashRemote.root);
    await repository.git('push', '-u', 'origin', 'main');
    await repository.git('push', 'team/fork', 'main');
    ({ view, page, connection } = await openView(log, [repository.root]));
    await connection.receive({ type: 'fetch', root: repository.root });
    await view.idle();
  });

  afterEach(async () => {
    await repository.git('rebase', '--abort').catch(() => undefined);
    await repository.git('merge', '--abort').catch(() => undefined);
    await repository.git('checkout', '-f', 'main');
    await repository.git('reset', '--hard', 'origin/main');
    await repository.git('clean', '-fd');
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
    await repository
      .git('config', '--unset', 'tag.gpgSign')
      .catch(() => undefined);
    await repository.git('fetch', '--prune', 'origin');
    await repository.git('fetch', '--prune', 'team/fork');
    await connection.refresh();
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  const headName = () => page.last('repository')?.head;
  const refsNow = () => page.last('repository')?.refs ?? [];
  const hasLocalBranch = (name: string) =>
    refsNow().some((ref) => ref.kind === 'branch' && ref.name === name);
  const hasRemoteBranch = (name: string) =>
    refsNow().some((ref) => ref.kind === 'remote' && ref.name === name);
  const hasTag = (name: string) =>
    refsNow().some((ref) => ref.kind === 'tag' && ref.name === name);
  const hasRemoteTag = (name: string) =>
    refsNow().some((ref) => ref.kind === 'remote-tag' && ref.name === name);

  test('creates branches without auto-tracking, optionally checks them out, and leaves no stray branch on dirty-tree collision', async () => {
    const [base, second] = await repository.resolve('HEAD~1', 'HEAD');

    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'from-remote',
      commit: second,
      checkout: false,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(headName(), 'main');
    assert.strictEqual(hasLocalBranch('from-remote'), true);
    const upstream = (
      await repository
        .git('config', '--get', 'branch.from-remote.merge')
        .catch(() => '')
    ).trim();
    assert.strictEqual(upstream, '');

    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'on-base',
      commit: base,
      checkout: true,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(headName(), 'on-base');
    assert.strictEqual(page.last('repository')?.headCommit, base);

    await repository.git('checkout', 'main');
    await connection.refresh();
    fs.writeFileSync(path.join(repository.root, 'shared'), 'dirty\n');
    page.clear();
    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'blocked-dirty',
      commit: base,
      checkout: true,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.deepStrictEqual(page.last('confirmDirtyCheckout')?.target, {
      kind: 'newBranch',
      name: 'blocked-dirty',
      commit: base,
    });
    assert.strictEqual(
      (await repository.git('symbolic-ref', '--short', 'HEAD')).trim(),
      'main',
    );
    const listed = await repository.git('branch', '--list', 'blocked-dirty');
    assert.strictEqual(listed.trim(), '');

    await repository.git('checkout', '--', 'shared');
    fs.writeFileSync(path.join(repository.root, '.gitignore'), 'ignored.txt\n');
    fs.writeFileSync(path.join(repository.root, 'ignored.txt'), 'local\n');
    await repository.git('branch', 'with-ignored', base);
    await repository.git('checkout', 'with-ignored');
    fs.writeFileSync(path.join(repository.root, 'ignored.txt'), 'tracked\n');
    await repository.git('add', '-f', 'ignored.txt');
    await repository.git('commit', '-m', 'track ignored');
    const [withIgnored] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    fs.writeFileSync(path.join(repository.root, '.gitignore'), 'ignored.txt\n');
    fs.writeFileSync(path.join(repository.root, 'ignored.txt'), 'local\n');
    await connection.refresh();
    page.clear();
    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'blocked-ignored',
      commit: withIgnored,
      checkout: true,
    });
    takeErrorsLogged(
      logged,
      /Creating branch blocked-ignored failed/,
      /would be overwritten/,
    );
    assert.strictEqual(page.last('refResult')?.ok, false);
    assert.strictEqual(page.last('confirmDirtyCheckout'), undefined);
    assert.strictEqual(
      (await repository.git('symbolic-ref', '--short', 'HEAD')).trim(),
      'main',
    );
    assert.strictEqual(
      (await repository.git('branch', '--list', 'blocked-ignored')).trim(),
      '',
    );
    fs.unlinkSync(path.join(repository.root, '.gitignore'));
    fs.unlinkSync(path.join(repository.root, 'ignored.txt'));
    await repository.git('branch', '-D', 'with-ignored');
  });

  test('warns about left-behind commits when creating and checking out away from an unreferenced detached HEAD, but not when rescuing it', async () => {
    await repository.git('checkout', '--detach', 'main');
    await repository.commit('orphan');
    const [detached, mainCommit] = await repository.resolve('HEAD', 'main');
    await connection.refresh();

    let notices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'createBranch',
        root: repository.root,
        name: 'away',
        commit: mainCommit,
        checkout: true,
      });
      notices = messages;
    });
    assert.strictEqual(notices.length, 1);
    assert.match(notices[0] ?? '', /Left 1 commit behind/);

    await repository.git('checkout', '--detach', detached);
    await connection.refresh();
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'createBranch',
        root: repository.root,
        name: 'rescued',
        commit: detached,
        checkout: true,
      });
      notices = messages;
    });
    assert.deepStrictEqual(notices, []);
    assert.strictEqual(headName(), 'rescued');
  });

  test('renames checked-out and non-checked-out branches, preserves upstream, supports case-only rename, and updates bookmarks', async () => {
    await repository.git('branch', 'Fix', 'main');
    await repository.git('branch', '--set-upstream-to=origin/main', 'Fix');
    await connection.receive({
      type: 'setBookmarks',
      root: repository.root,
      bookmarks: [
        { kind: 'branch', name: 'main' },
        { kind: 'branch', name: 'Fix' },
      ],
    });
    await connection.refresh();

    await connection.receive({
      type: 'renameBranch',
      root: repository.root,
      name: 'Fix',
      to: 'fix',
    });
    assert.strictEqual(hasLocalBranch('fix'), true);
    assert.strictEqual(hasLocalBranch('Fix'), false);
    assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, [
      { kind: 'branch', name: 'main' },
      { kind: 'branch', name: 'fix' },
    ]);
    assert.strictEqual(
      (await repository.git('config', '--get', 'branch.fix.merge')).trim(),
      'refs/heads/main',
    );

    await repository.git('checkout', 'fix');
    await connection.refresh();
    await connection.receive({
      type: 'renameBranch',
      root: repository.root,
      name: 'fix',
      to: 'renamed-current',
    });
    assert.strictEqual(headName(), 'renamed-current');
    assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, [
      { kind: 'branch', name: 'main' },
      { kind: 'branch', name: 'renamed-current' },
    ]);
  });

  test('deletes merged local branches safely, prompts for force delete when unmerged, refuses checked-out and worktree branches, and removes bookmarks', async () => {
    await repository.git('branch', 'merged-side', 'main');
    await repository.git('checkout', '-b', 'unmerged-side', 'main');
    await repository.commit('unmerged work');
    await repository.git('checkout', 'main');
    await repository.git('branch', 'in-wt', 'main');
    const worktreePath = path.join(folder, 'extra-worktree');
    await repository.git('worktree', 'add', worktreePath, 'in-wt');
    try {
      await connection.receive({
        type: 'setBookmarks',
        root: repository.root,
        bookmarks: [
          { kind: 'branch', name: 'main' },
          { kind: 'branch', name: 'merged-side' },
          { kind: 'branch', name: 'unmerged-side' },
        ],
      });
      await connection.refresh();

      await connection.receive({
        type: 'deleteBranch',
        root: repository.root,
        name: 'merged-side',
      });
      assert.strictEqual(hasLocalBranch('merged-side'), false);
      assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, [
        { kind: 'branch', name: 'main' },
        { kind: 'branch', name: 'unmerged-side' },
      ]);

      await connection.receive({
        type: 'deleteBranch',
        root: repository.root,
        name: 'unmerged-side',
      });
      assert.strictEqual(hasLocalBranch('unmerged-side'), true);
      assert.deepStrictEqual(page.last('confirmForceDeleteBranch'), {
        type: 'confirmForceDeleteBranch',
        root: repository.root,
        name: 'unmerged-side',
      });

      await connection.receive({
        type: 'deleteBranch',
        root: repository.root,
        name: 'unmerged-side',
        force: true,
      });
      assert.strictEqual(hasLocalBranch('unmerged-side'), false);
      assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, [
        { kind: 'branch', name: 'main' },
      ]);

      let errors: string[] = [];
      await withNotices(page, 'error', async (messages) => {
        await connection.receive({
          type: 'deleteBranch',
          root: repository.root,
          name: 'main',
        });
        await connection.receive({
          type: 'deleteBranch',
          root: repository.root,
          name: 'in-wt',
        });
        errors = messages;
      });
      assert.strictEqual(errors.length, 2);
      assert.match(errors[0] ?? '', /is checked out, so it can't be deleted/);
      assert.match(errors[1] ?? '', /another worktree/);
      assert.strictEqual(hasLocalBranch('main'), true);
      assert.strictEqual(hasLocalBranch('in-wt'), true);
    } finally {
      await repository
        .git('worktree', 'remove', '--force', worktreePath)
        .catch(() => undefined);
    }
  });

  test('deletes remote branches using full refs/heads/ refspec including remotes with slashes without touching same-named remote tags', async () => {
    await repository.git('branch', 'shared-name', 'main');
    await repository.git('push', '-u', 'team/fork', 'shared-name');
    await repository.git('tag', 'shared-name', 'main');
    await repository.git('push', 'team/fork', 'refs/tags/shared-name');
    await connection.receive({
      type: 'setBookmarks',
      root: repository.root,
      bookmarks: [{ kind: 'remote', name: 'team/fork/shared-name' }],
    });
    await connection.receive({ type: 'fetch', root: repository.root });
    await view.idle();
    await connection.refresh();
    assert.strictEqual(hasRemoteBranch('team/fork/shared-name'), true);
    assert.strictEqual(hasRemoteTag('team/fork/shared-name'), true);

    let info: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'deleteRemoteBranch',
        root: repository.root,
        remote: 'team/fork',
        name: 'shared-name',
      });
      info = messages;
    });
    assert.deepStrictEqual(info, [
      'Deleted branch "shared-name" from "team/fork"',
    ]);
    assert.strictEqual(hasRemoteBranch('team/fork/shared-name'), false);
    assert.strictEqual(hasRemoteTag('team/fork/shared-name'), true);
    assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, []);
    const localTracking = refsNow().find(
      (ref) => ref.kind === 'branch' && ref.name === 'shared-name',
    )?.tracking;
    assert.ok(localTracking !== undefined && 'gone' in localTracking);
    assert.strictEqual(
      (
        await slashRemote
          .git('rev-parse', '--verify', '--quiet', 'refs/heads/shared-name')
          .catch(() => '')
      ).trim(),
      '',
    );
    assert.notStrictEqual(
      (
        await slashRemote
          .git('rev-parse', '--verify', '--quiet', 'refs/tags/shared-name')
          .catch(() => '')
      ).trim(),
      '',
    );
    await slashRemote
      .git('update-ref', '-d', 'refs/tags/shared-name')
      .catch(() => undefined);
  });

  test('creates lightweight and annotated tags, deletes local and remote tags cleanly, and refreshes remote tag state immediately', async () => {
    const [head] = await repository.resolve('HEAD');
    await repository.git('config', 'tag.gpgSign', 'true');

    await connection.receive({
      type: 'createTag',
      root: repository.root,
      name: 'v1.0',
      commit: head,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(hasTag('v1.0'), true);
    assert.strictEqual(
      (await repository.git('cat-file', '-t', 'refs/tags/v1.0')).trim(),
      'commit',
    );

    await repository.git('config', '--unset', 'tag.gpgSign');
    await connection.receive({
      type: 'createTag',
      root: repository.root,
      name: 'v2.0',
      commit: head,
      message: '# Release 2.0\n\nDetailed notes',
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(hasTag('v2.0'), true);
    assert.strictEqual(
      (await repository.git('cat-file', '-t', 'refs/tags/v2.0')).trim(),
      'tag',
    );
    assert.strictEqual(
      (
        await repository.git(
          'for-each-ref',
          '--format=%(contents)',
          'refs/tags/v2.0',
        )
      ).trim(),
      '# Release 2.0\n\nDetailed notes',
    );

    await repository.git('branch', 'v2.0', 'main');
    await repository.git('push', 'origin', 'refs/heads/v2.0');
    await repository.git('push', 'origin', 'refs/tags/v2.0');
    await connection.receive({
      type: 'setBookmarks',
      root: repository.root,
      bookmarks: [
        { kind: 'tag', name: 'v1.0' },
        { kind: 'remote-tag', name: 'origin/v2.0' },
      ],
    });
    await connection.receive({ type: 'fetch', root: repository.root });
    await view.idle();
    await connection.refresh();
    assert.strictEqual(hasRemoteTag('origin/v2.0'), true);
    assert.strictEqual(hasRemoteBranch('origin/v2.0'), true);

    await connection.receive({
      type: 'deleteTag',
      root: repository.root,
      name: 'v1.0',
    });
    assert.strictEqual(hasTag('v1.0'), false);
    assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, [
      { kind: 'remote-tag', name: 'origin/v2.0' },
    ]);

    let info: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'deleteRemoteTag',
        root: repository.root,
        remote: 'origin',
        name: 'v2.0',
      });
      info = messages;
    });
    assert.deepStrictEqual(info, ['Deleted tag "v2.0" from "origin"']);
    assert.strictEqual(hasRemoteTag('origin/v2.0'), false);
    assert.strictEqual(hasRemoteBranch('origin/v2.0'), true);
    assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, []);
    assert.strictEqual(
      (
        await remote
          .git('rev-parse', '--verify', '--quiet', 'refs/tags/v2.0')
          .catch(() => '')
      ).trim(),
      '',
    );
    assert.notStrictEqual(
      (
        await remote
          .git('rev-parse', '--verify', '--quiet', 'refs/heads/v2.0')
          .catch(() => '')
      ).trim(),
      '',
    );
    await remote
      .git('update-ref', '-d', 'refs/heads/v2.0')
      .catch(() => undefined);
  });

  test('refuses creating and checking out a branch during an in-progress merge while still allowing branch creation without checkout', async () => {
    const [base, second] = await repository.resolve('HEAD~1', 'HEAD');
    await repository.git('checkout', '-b', 'conflict-side', base);
    await repository.commit('side change', { shared: 'side\n' });
    await repository.git('checkout', 'main');
    await repository.git('merge', 'conflict-side').catch(() => undefined);
    await connection.refresh();
    assert.strictEqual(page.last('repository')?.inProgress, 'merge');

    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'blocked-during-merge',
      commit: second,
      checkout: true,
      request: 1,
    });
    assert.strictEqual(page.last('refResult')?.ok, false);
    assert.strictEqual(page.last('refResult')?.request, 1);
    assert.strictEqual(hasLocalBranch('blocked-during-merge'), false);

    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'ok-during-merge',
      commit: second,
      checkout: false,
      request: 2,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(page.last('refResult')?.request, 2);
    assert.strictEqual(hasLocalBranch('ok-during-merge'), true);
  });

  test('updates bookmarks and remote tags on a newly selected worktree when deleting a remote tag (including leading-dash tags) completes after switching worktrees', async () => {
    await repository.git('branch', 'wt-branch', 'main');
    const worktreePath = path.join(folder, 'second-worktree');
    await repository.git('worktree', 'add', worktreePath, 'wt-branch');
    try {
      await repository.git('update-ref', 'refs/tags/-legacy', 'HEAD');
      await repository.git('push', 'origin', 'refs/tags/-legacy');
      await connection.receive({
        type: 'setBookmarks',
        root: repository.root,
        bookmarks: [
          { kind: 'branch', name: 'main' },
          { kind: 'remote-tag', name: 'origin/-legacy' },
        ],
      });
      await connection.receive({ type: 'fetch', root: repository.root });
      await view.idle();
      await connection.refresh();
      assert.strictEqual(hasRemoteTag('origin/-legacy'), true);

      const held = await holdFetches(repository, 'origin', folder);
      try {
        const fetching = connection.receive({
          type: 'fetch',
          root: repository.root,
        });
        await waitFor(held.reached, 'held fetch to start');

        const deleting = connection.receive({
          type: 'deleteRemoteTag',
          root: repository.root,
          remote: 'origin',
          name: '-legacy',
        });
        await connection.receive({
          type: 'selectWorktree',
          root: worktreePath,
        });
        assert.strictEqual(hasRemoteTag('origin/-legacy'), true);

        held.release();
        await Promise.all([fetching, deleting]);
        await view.idle();

        assert.strictEqual(hasRemoteTag('origin/-legacy'), false);
        assert.deepStrictEqual(page.last('bookmarks')?.bookmarks, [
          { kind: 'branch', name: 'main' },
        ]);
      } finally {
        await held.restore();
      }
    } finally {
      await connection.receive({
        type: 'selectWorktree',
        root: repository.root,
      });
      await repository
        .git('worktree', 'remove', '--force', worktreePath)
        .catch(() => undefined);
      await remote
        .git('update-ref', '-d', 'refs/tags/-legacy')
        .catch(() => undefined);
    }
  });
});
