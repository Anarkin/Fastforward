import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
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

suite('Git tool history operations and conflict resolution', () => {
  let folder: string;
  let repository: TempRepository;
  let view: GitTool;
  let page: FakePage;
  let connection: Connection;
  let baseHash: string;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('history-ops');
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.git('config', 'core.autocrlf', 'false');
    await repository.commit('base', {
      shared: 'base\n',
      keep: 'keep\n',
      delUs: 'base\n',
      delThem: 'base\n',
    });
    [baseHash] = await repository.resolve('HEAD');
    ({ view, page, connection } = await openView(log, [repository.root]));
    await view.idle();
  });

  afterEach(async () => {
    await repository.git('merge', '--abort').catch(() => undefined);
    await repository.git('rebase', '--abort').catch(() => undefined);
    await repository.git('cherry-pick', '--abort').catch(() => undefined);
    await repository.git('revert', '--abort').catch(() => undefined);
    await repository.git('stash', 'clear').catch(() => undefined);
    await repository.git('checkout', '-f', 'main');
    await repository.git('reset', '--hard', baseHash);
    await repository.git('clean', '-fdx');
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

  test('merges with fast-forward, no-ff, up-to-date, squash, and resolves content and delete/modify conflicts via ours/theirs', async () => {
    await repository.git('checkout', '-b', 'ff-side');
    await repository.commit('ff-commit', { added: 'hello\n' });
    const [ffCommit] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await connection.refresh();

    await connection.receive({
      type: 'merge',
      root: repository.root,
      target: { kind: 'branch', name: 'ff-side' },
      mode: 'default',
    });
    assert.strictEqual((await repository.resolve('HEAD'))[0], ffCommit);

    let upToDateNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'merge',
        root: repository.root,
        target: { kind: 'branch', name: 'ff-side' },
        mode: 'default',
      });
      upToDateNotices = [...messages];
    });
    assert.match(upToDateNotices[0] ?? '', /Already up to date/);

    await repository.git('reset', '--hard', baseHash);
    await connection.refresh();
    await connection.receive({
      type: 'merge',
      root: repository.root,
      target: { kind: 'branch', name: 'ff-side' },
      mode: 'no-ff',
    });
    const parents = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(/\s+/);
    assert.strictEqual(parents.length, 3);

    await repository.git('reset', '--hard', baseHash);
    await connection.refresh();
    let squashNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'merge',
        root: repository.root,
        target: { kind: 'branch', name: 'ff-side' },
        mode: 'squash',
      });
      squashNotices = [...messages];
    });
    assert.match(
      squashNotices[0] ?? '',
      /Squashed "ff-side" into staged changes/,
    );
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);
    assert.strictEqual(
      (await repository.git('diff', '--cached', '--name-only')).trim(),
      'added',
    );
    assert.strictEqual(
      fs.existsSync(path.join(repository.root, '.git', 'SQUASH_MSG')),
      true,
    );

    await repository.git('reset', '--hard', baseHash);
    await repository.git('checkout', '-b', 'conflict-side');
    fs.writeFileSync(path.join(repository.root, 'shared'), 'theirs\n');
    fs.writeFileSync(path.join(repository.root, 'delUs'), 'side-mod\n');
    await repository.git('rm', '-q', 'delThem');
    await repository.git('add', 'shared', 'delUs');
    await repository.git('commit', '-m', 'side changes');
    await repository.git('checkout', 'main');
    fs.writeFileSync(path.join(repository.root, 'shared'), 'ours\n');
    fs.writeFileSync(path.join(repository.root, 'delThem'), 'main-mod\n');
    await repository.git('rm', '-q', 'delUs');
    await repository.git('add', 'shared', 'delThem');
    await repository.git('commit', '-m', 'main changes');
    await connection.refresh();

    let conflictNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'merge',
        root: repository.root,
        target: { kind: 'branch', name: 'conflict-side' },
        mode: 'default',
      });
      conflictNotices = [...messages];
    });
    assert.match(conflictNotices[0] ?? '', /stopped with conflicts/);
    assert.strictEqual(inProgressNow(), 'merge');
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);

    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'shared',
      side: 'theirs',
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'theirs\n',
    );

    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'delUs',
      side: 'ours',
    });
    assert.strictEqual(
      fs.existsSync(path.join(repository.root, 'delUs')),
      false,
    );

    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'delThem',
      side: 'ours',
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'delThem'), 'utf8'),
      'main-mod\n',
    );
    assert.strictEqual((await repository.git('ls-files', '-u')).trim(), '');

    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'merge',
      step: 'abort',
    });
    assert.strictEqual(inProgressNow(), undefined);
  });

  test('rebases cleanly, supports autostash, and resolves rebase conflicts with Continue, Skip, and Abort', async () => {
    await repository.git('checkout', '-b', 'onto-branch');
    await repository.commit('onto-one', { ontoFile: 'from-onto\n' });
    const [ontoTip] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await repository.commit('main-one', { mainFile: 'from-main\n' });
    await connection.refresh();

    await connection.receive({
      type: 'rebase',
      root: repository.root,
      target: { kind: 'branch', name: 'onto-branch' },
      mode: 'default',
    });
    assert.strictEqual((await repository.resolve('HEAD~1'))[0], ontoTip);

    await repository.git('checkout', 'onto-branch');
    await repository.commit('onto-two', { ontoTwo: 'two\n' });
    const [ontoTwo] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await connection.refresh();

    fs.writeFileSync(path.join(repository.root, 'keep'), 'dirty-autostash\n');
    await connection.receive({
      type: 'rebase',
      root: repository.root,
      target: { kind: 'branch', name: 'onto-branch' },
      mode: 'autostash',
    });
    assert.strictEqual((await repository.resolve('HEAD~1'))[0], ontoTwo);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'keep'), 'utf8'),
      'dirty-autostash\n',
    );
    await repository.git('checkout', '--', 'keep');

    let upToDateNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'rebase',
        root: repository.root,
        target: { kind: 'branch', name: 'onto-branch' },
        mode: 'default',
      });
      upToDateNotices = [...messages];
    });
    assert.match(upToDateNotices[0] ?? '', /Already up to date/);

    await repository.git('checkout', 'onto-branch');
    await repository.commit('onto-conflict', { shared: 'target-side\n' });
    await repository.git('checkout', 'main');
    await repository.commit('main-conflict', { shared: 'replayed-side\n' });
    const [mainBeforeConflict] = await repository.resolve('HEAD');
    await connection.refresh();

    await connection.receive({
      type: 'rebase',
      root: repository.root,
      target: { kind: 'branch', name: 'onto-branch' },
      mode: 'default',
    });
    assert.strictEqual(inProgressNow(), 'rebase');

    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'rebase',
      step: 'abort',
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(
      (await repository.resolve('HEAD'))[0],
      mainBeforeConflict,
    );

    await connection.receive({
      type: 'rebase',
      root: repository.root,
      target: { kind: 'branch', name: 'onto-branch' },
      mode: 'default',
    });
    assert.strictEqual(inProgressNow(), 'rebase');
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'rebase',
      step: 'skip',
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'target-side\n',
    );

    await repository.git('reset', '--hard', mainBeforeConflict);
    await connection.refresh();
    await connection.receive({
      type: 'rebase',
      root: repository.root,
      target: { kind: 'branch', name: 'onto-branch' },
      mode: 'default',
    });
    assert.strictEqual(inProgressNow(), 'rebase');

    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'shared',
      side: 'theirs',
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'replayed-side\n',
    );
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'rebase',
      step: 'continue',
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'replayed-side\n',
    );
  });

  test('cherry-picks and reverts normal and merge commits, handling conflicts with Continue, Skip, and Abort', async () => {
    await repository.git('checkout', '-b', 'feature');
    await repository.commit('pick-me', { picked: 'yes\n' });
    const [pickHash] = await repository.resolve('HEAD');
    await repository.commit('conflict-me', { shared: 'feature-edit\n' });
    const [conflictPickHash] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await repository.commit('main-edit', { shared: 'main-edit\n' });
    await connection.refresh();

    await connection.receive({
      type: 'cherryPick',
      root: repository.root,
      commit: pickHash,
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'picked'), 'utf8'),
      'yes\n',
    );

    await connection.receive({
      type: 'cherryPick',
      root: repository.root,
      commit: conflictPickHash,
    });
    assert.strictEqual(inProgressNow(), 'cherry-pick');
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);

    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'shared',
      side: 'ours',
    });
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'cherry-pick',
      step: 'skip',
    });
    assert.strictEqual(inProgressNow(), undefined);

    await connection.receive({
      type: 'cherryPick',
      root: repository.root,
      commit: conflictPickHash,
    });
    assert.strictEqual(inProgressNow(), 'cherry-pick');
    await connection.receive({
      type: 'resolveConflict',
      root: repository.root,
      path: 'shared',
      side: 'theirs',
    });
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'cherry-pick',
      step: 'continue',
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'feature-edit\n',
    );

    const [appliedPick] = await repository.resolve('HEAD');
    await connection.receive({
      type: 'revert',
      root: repository.root,
      commit: appliedPick,
    });
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'main-edit\n',
    );

    await repository.git('checkout', '-b', 'merge-src', baseHash);
    await repository.commit('from-merge-src', { mergedFile: 'm\n' });
    await repository.git('checkout', 'main');
    await repository.git('merge', '--no-ff', '-m', 'merge src', 'merge-src');
    const [mergeCommit] = await repository.resolve('HEAD');
    await connection.refresh();
    await connection.receive({
      type: 'revert',
      root: repository.root,
      commit: mergeCommit,
    });
    assert.strictEqual(
      fs.existsSync(path.join(repository.root, 'mergedFile')),
      false,
    );

    await repository.commit('revert-base', { revFile: 'v1\n' });
    const [revBase] = await repository.resolve('HEAD');
    await repository.commit('revert-top', { revFile: 'v2\n' });
    await connection.refresh();
    await connection.receive({
      type: 'revert',
      root: repository.root,
      commit: revBase,
    });
    assert.strictEqual(inProgressNow(), 'revert');
    await connection.receive({
      type: 'finishOperation',
      root: repository.root,
      kind: 'revert',
      step: 'abort',
    });
    assert.strictEqual(inProgressNow(), undefined);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'revFile'), 'utf8'),
      'v2\n',
    );
  });

  test('resets soft, mixed, and hard while keeping untracked files, warns on detached left-behind, and enforces guardrails', async () => {
    await repository.commit('step1', { shared: 'step1\n' });
    const [step1] = await repository.resolve('HEAD');
    await repository.commit('step2', { shared: 'step2\n' });
    const [step2] = await repository.resolve('HEAD');
    await connection.refresh();

    await connection.receive({
      type: 'reset',
      root: repository.root,
      commit: step1,
      mode: 'soft',
    });
    assert.strictEqual((await repository.resolve('HEAD'))[0], step1);
    assert.strictEqual(page.last('files')?.hash, workingTreeHash);
    assert.strictEqual(
      (await repository.git('diff', '--cached', '--name-only')).trim(),
      'shared',
    );

    await repository.git('reset', '--hard', step2);
    await connection.refresh();
    await connection.receive({
      type: 'reset',
      root: repository.root,
      commit: step1,
      mode: 'mixed',
    });
    assert.strictEqual((await repository.resolve('HEAD'))[0], step1);
    assert.strictEqual(
      (await repository.git('diff', '--cached', '--name-only')).trim(),
      '',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'step2\n',
    );

    fs.writeFileSync(path.join(repository.root, 'untracked.txt'), 'stay\n');
    await connection.receive({
      type: 'reset',
      root: repository.root,
      commit: baseHash,
      mode: 'hard',
    });
    assert.strictEqual((await repository.resolve('HEAD'))[0], baseHash);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8'),
      'base\n',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'untracked.txt'), 'utf8'),
      'stay\n',
    );
    fs.unlinkSync(path.join(repository.root, 'untracked.txt'));

    await repository.git('checkout', '--detach', baseHash);
    await repository.commit('orphan-commit', { orphan: '1\n' });
    const [orphan] = await repository.resolve('HEAD');
    await connection.refresh();
    let detachedNotices: string[] = [];
    await withNotices(page, 'info', async (messages) => {
      await connection.receive({
        type: 'reset',
        root: repository.root,
        commit: baseHash,
        mode: 'hard',
      });
      detachedNotices = [...messages];
    });
    assert.match(detachedNotices[0] ?? '', new RegExp(orphan.slice(0, 7)));

    await repository.git('checkout', 'main');
    await connection.refresh();
    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'merge',
        root: repository.root,
        target: { kind: 'branch', name: 'missing-branch' },
        mode: 'default',
      });
      assert.match(messages[0] ?? '', /doesn't exist anymore/);
    });

    await withNotices(page, 'error', async (messages) => {
      await connection.receive({
        type: 'resolveConflict',
        root: repository.root,
        path: '../escape.txt',
        side: 'ours',
      });
      assert.strictEqual(messages.length, 1);
    });
    takeErrorsLogged(
      logged,
      /Resolving conflict in \.\.\/escape\.txt failed/,
      /outside the repository/,
    );
  });
});
