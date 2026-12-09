import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import { checkout } from '../../../../../tools/git/main/checkout';
import type { GitTool } from '../../../../../tools/git/main/tool';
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

suite('Git tool stashes and dirty checkout carry', () => {
  let folder: string;
  let repository: TempRepository;
  let remote: TempRepository;
  let view: GitTool;
  let page: FakePage;
  let connection: Connection;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('stashes');
    remote = await tempRepository(path.join(folder, 'remote'), { bare: true });
    repository = await tempRepository(path.join(folder, 'local'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.git('config', 'core.autocrlf', 'false');
    await repository.commit('base', { shared: 'base\n', other: 'keep\n' });
    await repository.commit('second', { shared: 'second\n' });
    await repository.git('branch', 'topic', 'HEAD~1');
    await repository.git('remote', 'add', 'origin', remote.root);
    await repository.git('push', '-u', 'origin', 'main');
    await repository.git('push', 'origin', 'topic');
    ({ view, page, connection } = await openView(log, [repository.root]));
    await connection.receive({ type: 'fetch', root: repository.root });
    await view.idle();
  });

  afterEach(async () => {
    await repository.git('rebase', '--abort').catch(() => undefined);
    await repository.git('merge', '--abort').catch(() => undefined);
    await repository.git('stash', 'clear').catch(() => undefined);
    await repository.git('checkout', '-f', 'main');
    await repository.git('reset', '--hard', 'origin/main');
    await repository.git('clean', '-fdx');
    const branches = (
      await repository.git(
        'for-each-ref',
        '--format=%(refname:short)',
        'refs/heads',
      )
    )
      .split('\n')
      .filter((name) => name !== '' && name !== 'main' && name !== 'topic');
    for (const branch of branches) {
      await repository.git('branch', '-D', branch).catch(() => undefined);
    }
    await repository.git('branch', '-f', 'topic', 'HEAD~1');
    await connection.refresh();
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  const stashesNow = () => page.last('repository')?.stashes ?? [];
  const headName = () => page.last('repository')?.head;

  test('creates stashes across all, tracked-only, keep-index, staged-only, and dash-prefixed messages', async () => {
    fs.writeFileSync(path.join(repository.root, 'shared'), 'edited\n');
    fs.writeFileSync(path.join(repository.root, 'extra.txt'), 'new\n');
    page.clear();
    await connection.receive({
      type: 'createStash',
      root: repository.root,
      mode: 'all',
      message: '-leading-dash',
      includeUntracked: true,
      keepIndex: false,
      request: 1,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      fs.existsSync(path.join(repository.root, 'extra.txt')),
      false,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'second\n',
    );
    assert.strictEqual(stashesNow().length, 1);
    assert.match(stashesNow()[0]?.message ?? '', /-leading-dash/);

    fs.writeFileSync(path.join(repository.root, 'shared'), 'tracked-only\n');
    fs.writeFileSync(path.join(repository.root, 'left.txt'), 'stay\n');
    page.clear();
    await connection.receive({
      type: 'createStash',
      root: repository.root,
      mode: 'all',
      includeUntracked: false,
      keepIndex: false,
      request: 2,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      fs.existsSync(path.join(repository.root, 'left.txt')),
      true,
    );
    assert.strictEqual(stashesNow().length, 2);

    page.clear();
    await connection.receive({
      type: 'createStash',
      root: repository.root,
      mode: 'all',
      includeUntracked: false,
      keepIndex: false,
      request: 3,
    });
    assert.strictEqual(page.last('refResult')?.ok, false);
    assert.match(
      plainOf(page.last('refResult')?.error ?? ''),
      /no matching changes/i,
    );
    fs.unlinkSync(path.join(repository.root, 'left.txt'));

    fs.writeFileSync(path.join(repository.root, 'shared'), 'staged-part\n');
    await repository.git('add', 'shared');
    fs.writeFileSync(path.join(repository.root, 'other'), 'unstaged-part\n');
    page.clear();
    await connection.receive({
      type: 'createStash',
      root: repository.root,
      mode: 'all',
      message: 'keep-staged',
      includeUntracked: false,
      keepIndex: true,
      request: 4,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'staged-part\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'other'), 'utf8'),
      'keep\n',
    );

    fs.writeFileSync(path.join(repository.root, 'other'), 'unstaged-keep\n');
    page.clear();
    await connection.receive({
      type: 'createStash',
      root: repository.root,
      mode: 'staged',
      message: 'staged-only',
      includeUntracked: false,
      keepIndex: false,
      request: 5,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'second\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'other'), 'utf8'),
      'unstaged-keep\n',
    );
  });

  test('applies, pops, resolves shifted stash indices by commit hash, handles conflicts, branches from stash, and drops safely', async () => {
    fs.writeFileSync(path.join(repository.root, 'other'), 'first-stash\n');
    await repository.git('stash', 'push', '-m', 'first');
    fs.writeFileSync(path.join(repository.root, 'shared'), 'second-stash\n');
    await repository.git('stash', 'push', '-m', 'second');
    await connection.refresh();
    const initial = stashesNow();
    assert.strictEqual(initial.length, 2);
    const older = initial[1];
    const newer = initial[0];
    assert.ok(older && newer);

    fs.writeFileSync(path.join(repository.root, 'other'), 'third-stash\n');
    await repository.git('stash', 'push', '-m', 'third');

    page.clear();
    await connection.receive({
      type: 'applyStash',
      root: repository.root,
      name: older.name,
      commit: older.commit,
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'other'), 'utf8'),
      'first-stash\n',
    );
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);
    assert.strictEqual(stashesNow().length, 3);

    await repository.git('checkout', '--', 'other');
    await connection.receive({
      type: 'popStash',
      root: repository.root,
      name: older.name,
      commit: older.commit,
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'other'), 'utf8'),
      'first-stash\n',
    );
    assert.strictEqual(stashesNow().length, 2);
    assert.strictEqual(
      stashesNow().some((stash) => stash.commit === older.commit),
      false,
    );

    await repository.git('checkout', '--', 'other');
    await repository.git('checkout', 'topic');
    await connection.refresh();
    let conflictNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'popStash',
        root: repository.root,
        name: newer.name,
        commit: newer.commit,
      });
      conflictNotices = [...messages];
    });
    assert.strictEqual(conflictNotices.length, 1);
    assert.match(
      conflictNotices[0] ?? '',
      /stopped with conflicts\. The stash was kept\./,
    );
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);
    assert.strictEqual(
      stashesNow().some((stash) => stash.commit === newer.commit),
      true,
    );

    await repository.git('reset', '--hard');
    await repository.git('checkout', 'main');
    await connection.refresh();
    page.clear();
    await connection.receive({
      type: 'stashBranch',
      root: repository.root,
      name: 'from-stash',
      stashName: newer.name,
      stashCommit: newer.commit,
      request: 10,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.strictEqual(headName(), 'from-stash');
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'second-stash\n',
    );
    assert.strictEqual(
      stashesNow().some((stash) => stash.commit === newer.commit),
      false,
    );

    const remaining = stashesNow()[0];
    assert.ok(remaining);
    await connection.receive({
      type: 'dropStash',
      root: repository.root,
      name: remaining.name,
      commit: remaining.commit,
    });
    assert.strictEqual(stashesNow().length, 0);

    let missingNotices: string[] = [];
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'dropStash',
        root: repository.root,
        name: remaining.name,
        commit: remaining.commit,
      });
      missingNotices = [...messages];
    });
    assert.match(missingNotices[0] ?? '', /doesn't exist anymore/);
  });

  test('offers dirty checkout prompt on tracked collision, carries with Stash & Switch and Stash, Switch & Pop, handles pop conflicts, and rolls back when checkout still fails', async () => {
    fs.writeFileSync(path.join(repository.root, 'shared'), 'wip-edit\n');
    fs.writeFileSync(path.join(repository.root, 'notes.txt'), 'untracked\n');
    await connection.refresh();
    page.clear();
    await connection.receive({
      type: 'checkout',
      root: repository.root,
      target: { kind: 'branch', name: 'topic' },
    });
    assert.deepStrictEqual(page.last('confirmDirtyCheckout')?.target, {
      kind: 'branch',
      name: 'topic',
    });
    assert.strictEqual(
      (await repository.git('symbolic-ref', '--short', 'HEAD')).trim(),
      'main',
    );

    let switchedNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'carryCheckout',
        root: repository.root,
        target: { kind: 'branch', name: 'topic' },
        action: 'stash',
      });
      switchedNotices = [...messages];
    });
    assert.strictEqual(headName(), 'topic');
    assert.strictEqual(stashesNow().length, 1);
    assert.match(stashesNow()[0]?.message ?? '', /Before switching to topic/);
    assert.strictEqual(
      fs.existsSync(path.join(repository.root, 'notes.txt')),
      false,
    );
    assert.match(
      switchedNotices[0] ?? '',
      /Stashed changes in .* and switched to "topic"/,
    );

    await repository.git('stash', 'clear');
    await repository.git('checkout', 'main');
    await repository.commit('third', { third: 'v1\n' });
    await repository.git('branch', 'clean-target', 'HEAD~1');
    fs.writeFileSync(path.join(repository.root, 'third'), 'dirty-third\n');
    fs.writeFileSync(path.join(repository.root, 'other'), 'clean-carry\n');
    await connection.refresh();
    page.clear();
    await connection.receive({
      type: 'checkout',
      root: repository.root,
      target: { kind: 'branch', name: 'clean-target' },
    });
    assert.deepStrictEqual(page.last('confirmDirtyCheckout')?.target, {
      kind: 'branch',
      name: 'clean-target',
    });

    let conflictCarryNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'carryCheckout',
        root: repository.root,
        target: { kind: 'branch', name: 'clean-target' },
        action: 'stash-and-pop',
      });
      conflictCarryNotices = [...messages];
    });
    assert.strictEqual(headName(), 'clean-target');
    assert.match(
      conflictCarryNotices[0] ?? '',
      /Switched to "clean-target", but reapplying .* hit conflicts\. The stash was kept\./,
    );
    assert.strictEqual(stashesNow().length, 1);
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);

    await repository.git('reset', '--hard');
    await repository.git('clean', '-fd');
    await repository.git('stash', 'clear');
    await repository.git('checkout', 'main');
    await repository.git('reset', '--hard', 'origin/main');
    await repository.git('branch', '-D', 'clean-target');
    await repository.commit('multi-base', {
      multi: '1\n2\n3\n4\n5\n6\n7\n8\n',
    });
    const [multiBase] = await repository.resolve('HEAD');
    await repository.commit('multi-top', {
      multi: 'top1\n2\n3\n4\n5\n6\n7\n8\n',
    });
    fs.writeFileSync(
      path.join(repository.root, 'multi'),
      'top1\n2\n3\n4\n5\n6\n7\nwip8\n',
    );
    fs.writeFileSync(path.join(repository.root, 'carry.txt'), 'kept\n');
    await connection.refresh();
    page.clear();
    await connection.receive({
      type: 'createBranch',
      root: repository.root,
      name: 'new-carried',
      commit: multiBase,
      checkout: true,
    });
    assert.strictEqual(page.last('refResult')?.ok, true);
    assert.deepStrictEqual(page.last('confirmDirtyCheckout')?.target, {
      kind: 'newBranch',
      name: 'new-carried',
      commit: multiBase,
    });
    await connection.receive({
      type: 'carryCheckout',
      root: repository.root,
      target: { kind: 'newBranch', name: 'new-carried', commit: multiBase },
      action: 'stash-and-pop',
    });
    assert.strictEqual(headName(), 'new-carried');
    assert.strictEqual(stashesNow().length, 0);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'multi'), 'utf8'),
      '1\n2\n3\n4\n5\n6\n7\nwip8\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'carry.txt'), 'utf8'),
      'kept\n',
    );

    await repository.git('checkout', '-f', 'main');
    await repository.git('reset', '--hard', 'origin/main');
    await repository.git('clean', '-fdx');
    await repository.git('branch', '-D', 'new-carried');
    await repository.git('checkout', 'topic');
    fs.writeFileSync(path.join(repository.root, 'ignored.txt'), 'in-topic\n');
    await repository.git('add', '-f', 'ignored.txt');
    await repository.git('commit', '-m', 'add ignored');
    await repository.git('checkout', 'main');
    fs.writeFileSync(path.join(repository.root, '.gitignore'), 'ignored.txt\n');
    fs.writeFileSync(
      path.join(repository.root, 'ignored.txt'),
      'local-ignored\n',
    );
    await connection.refresh();
    page.clear();
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'checkout',
        root: repository.root,
        target: { kind: 'branch', name: 'topic' },
      });
      assert.strictEqual(messages.length, 1);
      assert.match(messages[0] ?? '', /would be overwritten/);
    });
    takeErrorsLogged(
      logged,
      /Checking out branch topic failed/,
      /would be overwritten/,
    );
    assert.strictEqual(page.last('confirmDirtyCheckout'), undefined);

    fs.writeFileSync(path.join(repository.root, 'shared'), 'must-survive\n');
    await repository.git('add', 'shared');
    fs.writeFileSync(path.join(repository.root, 'other'), 'unstaged-keep\n');
    page.clear();
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'checkout',
        root: repository.root,
        target: { kind: 'branch', name: 'topic' },
      });
      assert.strictEqual(messages.length, 1);
      assert.match(messages[0] ?? '', /would be overwritten/);
    });
    takeErrorsLogged(
      logged,
      /Checking out branch topic failed/,
      /would be overwritten/,
    );
    assert.strictEqual(page.last('confirmDirtyCheckout'), undefined);

    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'carryCheckout',
        root: repository.root,
        target: { kind: 'branch', name: 'topic' },
        action: 'stash',
      });
      assert.strictEqual(messages.length, 1);
      assert.match(messages[0] ?? '', /would be overwritten/);
    });
    takeErrorsLogged(
      logged,
      /Checking out branch topic failed/,
      /would be overwritten/,
    );
    assert.strictEqual(
      (await repository.git('symbolic-ref', '--short', 'HEAD')).trim(),
      'main',
    );
    assert.strictEqual((await repository.git('stash', 'list')).trim(), '');
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'must-survive\n',
    );
    assert.strictEqual(
      (await repository.git('diff', '--cached', '--name-only')).trim(),
      'shared',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'other'), 'utf8'),
      'unstaged-keep\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'ignored.txt'), 'utf8'),
      'local-ignored\n',
    );
  });

  test('handles pure untracked and directory-replaced collisions, refuses mixed untracked+ignored, validates pre-stash, refreshes on partial stashBranch failure, and respects mid-checkout tab hide', async () => {
    await repository.git('checkout', 'topic');
    await repository.commit('untracked-targets', {
      'collide.txt': 'from-topic\n',
      dirslot: 'now-a-file\n',
    });
    fs.writeFileSync(path.join(repository.root, 'ignored.txt'), 'in-topic\n');
    await repository.git('add', '-f', 'ignored.txt');
    await repository.git('commit', '-m', 'add ignored on topic');
    await repository.git('checkout', 'main');
    await connection.refresh();

    fs.writeFileSync(path.join(repository.root, 'collide.txt'), 'local\n');
    page.clear();
    await connection.receive({
      type: 'checkout',
      root: repository.root,
      target: { kind: 'branch', name: 'topic' },
    });
    assert.deepStrictEqual(page.last('confirmDirtyCheckout')?.target, {
      kind: 'branch',
      name: 'topic',
    });

    fs.writeFileSync(path.join(repository.root, '.gitignore'), 'ignored.txt\n');
    fs.writeFileSync(path.join(repository.root, 'ignored.txt'), 'ignored\n');
    page.clear();
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'checkout',
        root: repository.root,
        target: { kind: 'branch', name: 'topic' },
      });
      assert.strictEqual(messages.length, 1);
    });
    takeErrorsLogged(
      logged,
      /Checking out branch topic failed/,
      /would be overwritten/,
    );
    assert.strictEqual(page.last('confirmDirtyCheckout'), undefined);

    fs.unlinkSync(path.join(repository.root, 'collide.txt'));
    fs.unlinkSync(path.join(repository.root, '.gitignore'));
    fs.unlinkSync(path.join(repository.root, 'ignored.txt'));
    fs.mkdirSync(path.join(repository.root, 'dirslot'), { recursive: true });
    fs.writeFileSync(
      path.join(repository.root, 'dirslot', 'nested.txt'),
      'nested\n',
    );
    page.clear();
    await connection.receive({
      type: 'checkout',
      root: repository.root,
      target: { kind: 'branch', name: 'topic' },
    });
    assert.deepStrictEqual(page.last('confirmDirtyCheckout')?.target, {
      kind: 'branch',
      name: 'topic',
    });

    const hiddenNotices: string[] = [];
    const hiddenLog = recordingLog();
    const hiddenOutcome = await checkout(
      hiddenLog.log,
      (_level, message) => hiddenNotices.push(plainOf(message)),
      { gitPath: repository.gitPath, root: repository.root },
      { kind: 'branch', name: 'topic' },
      { offerDirty: () => false },
    );
    assert.strictEqual(hiddenOutcome, 'failed');
    assert.strictEqual(hiddenNotices.length, 1);

    fs.rmSync(path.join(repository.root, 'dirslot'), { recursive: true });
    fs.writeFileSync(path.join(repository.root, 'shared'), 'dirty-no-stash\n');
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'carryCheckout',
        root: repository.root,
        target: { kind: 'branch', name: 'does-not-exist' },
        action: 'stash',
      });
      assert.match(messages[0] ?? '', /doesn't exist/);
    });
    assert.strictEqual((await repository.git('stash', 'list')).trim(), '');

    const [topicCommit] = await repository.resolve('topic');
    page.clear();
    await connection.receive({
      type: 'carryCheckout',
      root: repository.root,
      target: { kind: 'commit', hash: topicCommit },
      action: 'stash',
    });
    const commitNotice = page.messages.find(
      (message) => message.type === 'notice' && message.level === 'info',
    );
    assert.ok(
      commitNotice?.type === 'notice' && Array.isArray(commitNotice.message),
    );
    assert.ok(
      commitNotice.message.some(
        (part) =>
          typeof part === 'object' &&
          part.hash === true &&
          part.name === topicCommit.slice(0, 7),
      ),
    );

    await repository.git('checkout', 'main');
    await repository.git('stash', 'clear');
    fs.writeFileSync(
      path.join(repository.root, 'extra-branch.txt'),
      'from-stash\n',
    );
    await repository.git('stash', 'push', '-u', '-m', 'with-untracked');
    await connection.refresh();
    const [stashEntry] = stashesNow();
    assert.ok(stashEntry);
    fs.writeFileSync(
      path.join(repository.root, 'extra-branch.txt'),
      'blocking\n',
    );
    page.clear();
    await connection.receive({
      type: 'stashBranch',
      root: repository.root,
      name: 'partial-branch',
      stashName: stashEntry.name,
      stashCommit: stashEntry.commit,
      request: 1,
    });
    takeErrorsLogged(
      logged,
      /Creating branch partial-branch from/,
      /already exists/,
    );
    assert.strictEqual(page.last('refResult')?.ok, false);
    assert.strictEqual(headName(), 'partial-branch');
  });

  test('refuses create, apply, and pop during an in-progress merge', async () => {
    fs.writeFileSync(path.join(repository.root, 'other'), 'stashed-edit\n');
    await repository.git('stash', 'push', '-m', 'saved');
    await repository.git('checkout', 'topic');
    await repository.commit('topic-conflict', { shared: 'topic-side\n' });
    await repository.git('checkout', 'main');
    await repository.git('merge', 'topic').catch(() => undefined);
    await connection.refresh();
    const [saved] = stashesNow();
    assert.ok(saved);

    page.clear();
    await connection.receive({
      type: 'createStash',
      root: repository.root,
      mode: 'all',
      includeUntracked: true,
      keepIndex: false,
      request: 1,
    });
    assert.strictEqual(page.last('refResult')?.ok, false);
    assert.match(
      plainOf(page.last('refResult')?.error ?? ''),
      /merge before stashing/i,
    );

    let applyNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'applyStash',
        root: repository.root,
        name: saved.name,
        commit: saved.commit,
      });
      await connection.receive({
        type: 'popStash',
        root: repository.root,
        name: saved.name,
        commit: saved.commit,
      });
      applyNotices = [...messages];
    });
    assert.strictEqual(applyNotices.length, 2);
    assert.ok(
      applyNotices.every((message) => /merge in progress/i.test(message)),
    );
  });

  test('refuses stashing on an unborn HEAD with a clear error', async () => {
    const emptyFolder = path.join(folder, 'unborn');
    const unborn = await tempRepository(emptyFolder);
    fs.writeFileSync(path.join(unborn.root, 'a.txt'), 'hello\n');
    const opened = await openView(log, [unborn.root]);
    try {
      opened.page.clear();
      await opened.connection.receive({
        type: 'createStash',
        root: unborn.root,
        mode: 'all',
        includeUntracked: true,
        keepIndex: false,
        request: 1,
      });
      assert.strictEqual(opened.page.last('refResult')?.ok, false);
      assert.match(
        plainOf(opened.page.last('refResult')?.error ?? ''),
        /initial commit before stashing/i,
      );
    } finally {
      opened.connection.dispose();
    }
  });
});
