import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import type { Connection } from '../../../../helpers/harness';
import { closeViews, openView } from '../../../../helpers/harness';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { failOnErrorsLogged, recordingLog } from '../../../../helpers/stub';
import { type FakePage, withNotices } from '../../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Git tool pull modes and in-progress operations', () => {
  let folder: string;
  let repository: TempRepository;
  let other: TempRepository;
  let remote: TempRepository;
  let baseCommit: string;
  let page: FakePage;
  let connection: Connection;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('pull-modes');
    remote = await tempRepository(path.join(folder, 'remote'), {
      bare: true,
    });
    repository = await tempRepository(path.join(folder, 'local'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.commit('base', {
      shared: 'base\n',
      localOnly: 'local\n',
      remoteOnly: 'remote\n',
    });
    [baseCommit] = await repository.resolve('main');
    await repository.git('remote', 'add', 'origin', remote.root);
    await repository.git('push', '-u', 'origin', 'main');
    other = await tempRepository(path.join(folder, 'other'));
    await other.git('remote', 'add', 'origin', remote.root);
    await other.git('fetch', 'origin');
    await other.git('reset', '--hard', 'origin/main');
    ({ page, connection } = await openView(log, [repository.root]));
  });

  afterEach(async () => {
    await repository.git('config', '--unset', 'merge.ff').catch(() => '');
    await repository
      .git('config', '--unset', 'rebase.autoStash')
      .catch(() => '');
    await repository.git('rebase', '--abort').catch(() => '');
    await repository.git('merge', '--abort').catch(() => '');
    fs.rmSync(path.join(repository.root, '.git', 'rebase-apply'), {
      recursive: true,
      force: true,
    });
    await remote.git('update-ref', 'refs/heads/main', baseCommit);
    await repository.git('checkout', '-f', 'main');
    await repository.git('clean', '-fdq');
    await repository.git('fetch', 'origin');
    await repository.git('reset', '--hard', 'origin/main');
    await other.git('fetch', 'origin');
    await other.git('reset', '--hard', 'origin/main');
    await connection.refresh();
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  const pushedElsewhere = async (
    message: string,
    files: Record<string, string>,
  ): Promise<string> => {
    await other.commit(message, files);
    await other.git('push', 'origin', 'HEAD:main');
    const [pushed] = await other.resolve('HEAD');
    return pushed;
  };

  const pullMode = async (
    mode: 'fast-forward' | 'merge' | 'rebase' | 'rebase-autostash',
    level: 'info' | 'error' = 'info',
  ): Promise<string[]> => {
    let said: string[] = [];
    await withNotices(page, level, async (messages) => {
      await connection.receive({
        type: 'pull',
        root: repository.root,
        mode,
      });
      said = messages;
    });
    return said;
  };

  const finish = async (
    kind: 'merge' | 'rebase',
    step: 'continue' | 'skip' | 'abort',
    level: 'info' | 'error' = 'info',
  ): Promise<string[]> => {
    let said: string[] = [];
    await withNotices(page, level, async (messages) => {
      await connection.receive({
        type: 'finishOperation',
        root: repository.root,
        kind,
        step,
      });
      said = messages;
    });
    return said;
  };

  test('pulls by merging diverged branches cleanly into a merge commit', async () => {
    const theirs = await pushedElsewhere('theirs', { remoteOnly: 'theirs\n' });
    await repository.commit('mine', { localOnly: 'mine\n' });
    const [mine] = await repository.resolve('main');

    assert.deepStrictEqual(await pullMode('merge'), []);
    const parents = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(' ');
    assert.strictEqual(parents.length, 3);
    assert.strictEqual(parents[1], mine);
    assert.strictEqual(parents[2], theirs);
    const subject = (await repository.git('log', '-1', '--format=%s')).trim();
    assert.match(subject, /origin\/main/);
    assert.doesNotMatch(subject, new RegExp(theirs));
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
    assert.strictEqual(page.last('reveal')?.hash, parents[0]);
  });

  test('honors explicit Pull (merge) under merge.ff=only and explicit Pull (rebase) under rebase.autoStash=true', async () => {
    await repository.git('config', 'merge.ff', 'only');
    await pushedElsewhere('theirs-ff', { remoteOnly: 'theirs-ff\n' });
    await repository.commit('mine-ff', { localOnly: 'mine-ff\n' });
    assert.deepStrictEqual(await pullMode('merge'), []);
    const parents = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(' ');
    assert.strictEqual(parents.length, 3);

    await repository.git('reset', '--hard', baseCommit);
    await remote.git('update-ref', 'refs/heads/main', baseCommit);
    await other.git('fetch', 'origin');
    await other.git('reset', '--hard', 'origin/main');
    await repository.git('config', 'rebase.autoStash', 'true');
    await pushedElsewhere('theirs-as', { remoteOnly: 'theirs-as\n' });
    await repository.commit('mine-as', { localOnly: 'mine-as\n' });
    fs.writeFileSync(path.join(repository.root, 'localOnly'), 'dirty\n');

    const errors = await pullMode('rebase', 'error');
    assert.strictEqual(errors.length, 1);
    assert.match(errors[0], /Couldn't pull/);
    logged.splice(0);
  });

  test('refuses pull when pre-existing unmerged entries exist, ignores git am rebase-apply dirs, and handles inactive finishOperation cleanly', async () => {
    await pushedElsewhere('theirs-unmerged', { shared: 'theirs-u\n' });
    fs.writeFileSync(path.join(repository.root, 'shared'), 'dirty-u\n');
    await pullMode('rebase-autostash');
    assert.strictEqual(page.last('repository')?.inProgress, undefined);

    await pushedElsewhere('more-remote', { remoteOnly: 'more\n' });
    assert.deepStrictEqual(await pullMode('merge'), [
      'Resolve conflicts in the working tree before pulling',
    ]);
    assert.deepStrictEqual(await pullMode('rebase'), [
      'Resolve conflicts in the working tree before pulling',
    ]);

    await repository.git('reset', '--hard', 'HEAD');
    const applyDir = path.join(repository.root, '.git', 'rebase-apply');
    fs.mkdirSync(applyDir, { recursive: true });
    fs.writeFileSync(path.join(applyDir, 'applying'), '');
    await connection.refresh();
    assert.strictEqual(page.last('repository')?.inProgress, undefined);

    assert.deepStrictEqual(await finish('rebase', 'abort'), []);
    assert.strictEqual(page.last('operating')?.running, false);
  });

  test('stops on merge conflicts, blocks further pulls, and aborts the merge cleanly back to HEAD', async () => {
    await pushedElsewhere('theirs', { shared: 'theirs\n' });
    await repository.commit('mine', { shared: 'mine\n' });
    const [mine] = await repository.resolve('main');

    assert.deepStrictEqual(await pullMode('merge'), [
      'Merging "origin/main" into "main" stopped with conflicts. Resolve them and commit, or abort the merge.',
    ]);
    assert.strictEqual(page.last('repository')?.inProgress, 'merge');
    assert.strictEqual(page.last('reveal')?.hash, workingTreeHash);

    assert.deepStrictEqual(await pullMode('merge'), [
      'Finish or abort the merge in progress first',
    ]);

    assert.deepStrictEqual(await finish('merge', 'abort'), []);
    assert.deepStrictEqual(await repository.resolve('main'), [mine]);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8').trim(),
      'mine',
    );
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
    assert.strictEqual(page.last('reveal')?.hash, mine);
  });

  test('completes a conflicted merge pull once resolved and committed', async () => {
    const theirs = await pushedElsewhere('theirs', { shared: 'theirs\n' });
    await repository.commit('mine', { shared: 'mine\n' });
    const [mine] = await repository.resolve('main');

    await pullMode('merge');
    assert.strictEqual(page.last('repository')?.inProgress, 'merge');

    fs.writeFileSync(path.join(repository.root, 'shared'), 'resolved\n');
    await connection.receive({
      type: 'stage',
      root: repository.root,
      paths: ['shared'],
    });
    await connection.receive({
      type: 'commit',
      root: repository.root,
      message: 'Merge origin/main',
      amend: false,
      noVerify: false,
    });
    const parents = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(' ');
    assert.deepStrictEqual(parents.slice(1), [mine, theirs]);
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
  });

  test('pulls by rebasing diverged branches cleanly onto upstream', async () => {
    const theirs = await pushedElsewhere('theirs', { remoteOnly: 'theirs\n' });
    await repository.commit('mine', { localOnly: 'mine\n' });

    assert.deepStrictEqual(await pullMode('rebase'), []);
    const parents = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(' ');
    assert.strictEqual(parents.length, 2);
    assert.strictEqual(parents[1], theirs);
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
    assert.strictEqual(page.last('reveal')?.hash, parents[0]);
  });

  test('handles rebase conflicts, blocks commit and premature continue, then finishes on continue after resolving', async () => {
    const theirs = await pushedElsewhere('theirs', { shared: 'theirs\n' });
    await repository.commit('mine', { shared: 'mine\n' });

    assert.deepStrictEqual(await pullMode('rebase'), [
      'Rebasing "main" onto "origin/main" stopped with conflicts. Resolve them and continue, or abort the rebase.',
    ]);
    assert.strictEqual(page.last('repository')?.inProgress, 'rebase');
    assert.strictEqual(page.last('reveal')?.hash, workingTreeHash);

    page.clear();
    await connection.receive({
      type: 'loadCommitInfo',
      root: repository.root,
    });
    assert.strictEqual(page.last('commitInfo')?.info.rebasing, true);

    await connection.receive({
      type: 'commit',
      root: repository.root,
      message: 'should fail',
      amend: false,
      noVerify: false,
    });
    assert.strictEqual(page.last('commitResult')?.ok, false);

    assert.deepStrictEqual(await finish('rebase', 'continue'), [
      'Resolve all conflicts before continuing the rebase',
    ]);
    assert.strictEqual(page.last('operating')?.running, false);

    fs.writeFileSync(path.join(repository.root, 'shared'), 'merged-rebase\n');
    await connection.receive({
      type: 'stage',
      root: repository.root,
      paths: ['shared'],
    });
    assert.deepStrictEqual(await finish('rebase', 'continue'), []);
    const [head, parent] = (
      await repository.git('rev-list', '--parents', '-n', '1', 'HEAD')
    )
      .trim()
      .split(' ');
    assert.strictEqual(parent, theirs);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'shared'), 'utf8').trim(),
      'merged-rebase',
    );
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
    assert.strictEqual(page.last('reveal')?.hash, head);
  });

  test('skips a conflicted commit or aborts an in-progress rebase', async () => {
    const theirs = await pushedElsewhere('theirs', { shared: 'theirs\n' });
    await repository.commit('mine', { shared: 'mine\n' });
    const [mine] = await repository.resolve('main');

    await pullMode('rebase');
    assert.strictEqual(page.last('repository')?.inProgress, 'rebase');
    assert.deepStrictEqual(await finish('rebase', 'abort'), []);
    assert.deepStrictEqual(await repository.resolve('main'), [mine]);
    assert.strictEqual(page.last('repository')?.inProgress, undefined);

    await pullMode('rebase');
    assert.strictEqual(page.last('repository')?.inProgress, 'rebase');
    assert.deepStrictEqual(await finish('rebase', 'skip'), []);
    assert.deepStrictEqual(await repository.resolve('main'), [theirs]);
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
    assert.strictEqual(page.last('reveal')?.hash, theirs);
  });

  test('reports conflicts on the next commit during a multi-commit rebase continue', async () => {
    await pushedElsewhere('theirs', {
      shared: 'theirs-shared\n',
      localOnly: 'theirs-local\n',
    });
    await repository.commit('first-local', { shared: 'mine-1\n' });
    await repository.commit('second-local', { localOnly: 'mine-2\n' });

    await pullMode('rebase');
    assert.strictEqual(page.last('repository')?.inProgress, 'rebase');

    fs.writeFileSync(path.join(repository.root, 'shared'), 'resolved-1\n');
    await connection.receive({
      type: 'stage',
      root: repository.root,
      paths: ['shared'],
    });
    assert.deepStrictEqual(await finish('rebase', 'continue'), [
      'Rebase stopped with conflicts on the next commit. Resolve them and continue, or abort the rebase.',
    ]);
    assert.strictEqual(page.last('repository')?.inProgress, 'rebase');
    assert.strictEqual(page.last('reveal')?.hash, workingTreeHash);

    fs.writeFileSync(path.join(repository.root, 'localOnly'), 'resolved-2\n');
    await connection.receive({
      type: 'stage',
      root: repository.root,
      paths: ['localOnly'],
    });
    assert.deepStrictEqual(await finish('rebase', 'continue'), []);
    assert.strictEqual(page.last('repository')?.inProgress, undefined);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'localOnly'), 'utf8').trim(),
      'resolved-2',
    );
  });

  test('pulls with rebase autostash cleanly preserving dirty worktree changes and reports autostash pop conflicts', async () => {
    await pushedElsewhere('theirs', { remoteOnly: 'theirs\n' });
    await repository.commit('mine', { localOnly: 'mine\n' });
    fs.writeFileSync(path.join(repository.root, 'localOnly'), 'dirty-edit\n');

    assert.deepStrictEqual(await pullMode('rebase-autostash'), []);
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'localOnly'), 'utf8').trim(),
      'dirty-edit',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(repository.root, 'remoteOnly'), 'utf8').trim(),
      'theirs',
    );
    assert.strictEqual(page.last('repository')?.inProgress, undefined);

    fs.writeFileSync(path.join(repository.root, 'localOnly'), 'mine\n');
    await repository.git('reset', '--hard', 'origin/main');
    await pushedElsewhere('conflict-upstream', { shared: 'upstream-line\n' });
    fs.writeFileSync(path.join(repository.root, 'shared'), 'dirty-conflict\n');

    assert.deepStrictEqual(await pullMode('rebase-autostash'), [
      'Rebased "main" onto "origin/main", but reapplying your stashed changes hit conflicts',
    ]);
    assert.strictEqual(page.last('reveal')?.hash, workingTreeHash);
  });

  test('refuses merge or rebase pull on a branch that is not checked out', async () => {
    await repository.git('branch', 'side', 'main');
    await repository.git('push', '-u', 'origin', 'side');
    await repository.git('checkout', 'side');
    await repository.commit('side-local', { localOnly: 'side\n' });
    await repository.git('checkout', 'main');
    await connection.refresh();
    try {
      let said: string[] = [];
      await withNotices(page, 'info', async (messages) => {
        await connection.receive({
          type: 'pullBranch',
          root: repository.root,
          name: 'side',
          mode: 'rebase',
        });
        said = messages;
      });
      assert.deepStrictEqual(said, ['Check out "side" to merge or rebase it']);
    } finally {
      await repository.git('branch', '-D', 'side');
      await repository
        .git('push', 'origin', '--delete', 'side')
        .catch(() => '');
    }
  });
});
