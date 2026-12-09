import * as assert from 'node:assert';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, suite, test } from 'vitest';
import type { Connection } from '../../../../helpers/harness';
import { closeViews, openView } from '../../../../helpers/harness';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { failOnErrorsLogged, recordingLog } from '../../../../helpers/stub';
import { type FakePage, withNotices } from '../../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

async function onRemote(
  target: TempRepository,
  branch: string,
): Promise<string | undefined> {
  return (
    (
      await target
        .git('rev-parse', '--verify', '--quiet', branch)
        .catch(() => '')
    ).trim() || undefined
  );
}

suite('Git tool force push and remote publish modes', () => {
  let folder: string;
  let repository: TempRepository;
  let remote: TempRepository;
  let secondRemote: TempRepository;
  let page: FakePage;
  let connection: Connection;

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('push-modes');
    remote = await tempRepository(path.join(folder, 'remote'), { bare: true });
    secondRemote = await tempRepository(path.join(folder, 'second'), {
      bare: true,
    });
    repository = await tempRepository(path.join(folder, 'local'));
    await repository.commit('base', { shared: 'a\n' });
    await repository.git('remote', 'add', 'origin', remote.root);
    await repository.git('push', '-u', 'origin', 'main');
    ({ page, connection } = await openView(log, [repository.root]));
  });

  afterEach(async () => {
    await repository.git('remote', 'remove', 'second').catch(() => '');
    await repository.git('checkout', '-f', 'main');
    await repository.git('fetch', 'origin');
    await repository.git('reset', '--hard', 'origin/main');
    await connection.refresh();
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  const pushedElsewhere = async (
    branch: string,
    message: string,
  ): Promise<string> => {
    const [pushed] = await remote.importCommits(
      `refs/heads/${branch}`,
      `refs/heads/${branch}`,
      [{ message }],
    );
    return pushed;
  };

  const pushWith = async (
    fields: {
      readonly mode?: 'normal' | 'force-with-lease' | 'force';
      readonly expectedCommit?: string;
      readonly remote?: string;
      readonly branch?: string;
    },
    level: 'info' | 'error' = 'info',
  ): Promise<string[]> => {
    let said: string[] = [];
    await withNotices(page, level, async (messages) => {
      if (fields.branch !== undefined) {
        await connection.receive({
          type: 'pushBranch',
          root: repository.root,
          name: fields.branch,
          ...(fields.mode !== undefined && { mode: fields.mode }),
          ...(fields.expectedCommit !== undefined && {
            expectedCommit: fields.expectedCommit,
          }),
          ...(fields.remote !== undefined && { remote: fields.remote }),
        });
      } else {
        await connection.receive({
          type: 'push',
          root: repository.root,
          ...(fields.mode !== undefined && { mode: fields.mode }),
          ...(fields.expectedCommit !== undefined && {
            expectedCommit: fields.expectedCommit,
          }),
          ...(fields.remote !== undefined && { remote: fields.remote }),
        });
      }
      said = messages;
    });
    return said;
  };

  test('force-pushes with lease after amending or resetting behind, updating origin/main', async () => {
    await repository.commit('first', { shared: 'b\n' });
    await repository.git('push', 'origin', 'main');
    const [pushedFirst] = await repository.resolve('main');

    await repository.git('commit', '--amend', '-m', 'amended');
    const [amended] = await repository.resolve('main');
    assert.notStrictEqual(amended, pushedFirst);

    assert.deepStrictEqual(
      await pushWith({
        branch: 'main',
        mode: 'force-with-lease',
        expectedCommit: pushedFirst,
      }),
      ['Force-pushed "main" to "origin/main"'],
    );
    assert.strictEqual(page.last('pushing')?.running, false);
    assert.strictEqual(await onRemote(remote, 'main'), amended);

    await repository.git('reset', '--hard', 'HEAD~1');
    const [rolledBack] = await repository.resolve('main');
    assert.deepStrictEqual(
      await pushWith({
        mode: 'force-with-lease',
        expectedCommit: amended,
      }),
      ['Force-pushed "main" to "origin/main"'],
    );
    assert.strictEqual(await onRemote(remote, 'main'), rolledBack);
  });

  test('rejects force-with-lease when the remote moved past the pinned expected commit, even after a background fetch', async () => {
    const [seenUpstream] = await repository.resolve('origin/main');
    await repository.commit('local-rewrite', { shared: 'local\n' });

    const remoteCommit = await pushedElsewhere('main', 'remote-new');

    assert.deepStrictEqual(
      await pushWith({
        mode: 'force-with-lease',
        expectedCommit: seenUpstream,
      }),
      [
        '"origin/main" has new commits on the remote that "main" lacks, so it wasn\'t pushed',
      ],
    );
    assert.strictEqual(await onRemote(remote, 'main'), remoteCommit);
    assert.deepStrictEqual(await repository.resolve('origin/main'), [
      remoteCommit,
    ]);

    assert.deepStrictEqual(
      await pushWith({
        mode: 'force-with-lease',
        expectedCommit: seenUpstream,
      }),
      [
        '"origin/main" has new commits on the remote that "main" lacks, so it wasn\'t pushed',
      ],
    );
    assert.strictEqual(await onRemote(remote, 'main'), remoteCommit);
  });

  test('overwrites remote commits when force-pushing without lease', async () => {
    await repository.commit('local-win', { shared: 'local\n' });
    const [local] = await repository.resolve('main');
    await pushedElsewhere('main', 'remote-lost');

    assert.deepStrictEqual(await pushWith({ mode: 'force' }), [
      'Force-pushed "main" to "origin/main"',
    ]);
    assert.strictEqual(await onRemote(remote, 'main'), local);
  });

  test('force-pushes a non-checked-out branch with lease', async () => {
    await repository.git('checkout', '-b', 'side');
    await repository.commit('side-v1', { side: '1\n' });
    await repository.git('push', '-u', 'origin', 'side');
    const [sideV1] = await repository.resolve('side');
    await repository.git('commit', '--amend', '-m', 'side-v2');
    const [sideV2] = await repository.resolve('side');
    await repository.git('checkout', 'main');
    await connection.refresh();
    try {
      assert.deepStrictEqual(
        await pushWith({
          branch: 'side',
          mode: 'force-with-lease',
          expectedCommit: sideV1,
        }),
        ['Force-pushed "side" to "origin/side"'],
      );
      assert.strictEqual(await onRemote(remote, 'side'), sideV2);
    } finally {
      await repository.git('branch', '-D', 'side');
      await repository
        .git('push', 'origin', '--delete', 'side')
        .catch(() => '');
    }
  });

  test('publishes an unpublished branch to a chosen remote when multiple remotes exist, and rejects unknown remotes', async () => {
    await repository.git('remote', 'add', 'second', secondRemote.root);
    await repository.git('checkout', '-b', 'topic');
    await repository.commit('topic-work', { topic: 'yes\n' });
    const [topic] = await repository.resolve('topic');
    await connection.refresh();
    try {
      assert.deepStrictEqual(await pushWith({ remote: 'missing' }), [
        'There is no remote named "missing"',
      ]);
      assert.deepStrictEqual(await pushWith({ remote: 'second' }), [
        'Published "topic" as "second/topic"',
      ]);
      assert.strictEqual(await onRemote(secondRemote, 'topic'), topic);
      assert.strictEqual(await onRemote(remote, 'topic'), undefined);
    } finally {
      await repository.git('checkout', '-f', 'main');
      await repository.git('branch', '-D', 'topic');
      await secondRemote.git('branch', '-D', 'topic').catch(() => '');
    }
  });

  test('re-publishes a branch whose upstream is gone when a remote is chosen', async () => {
    await repository.git('checkout', '-b', 'brief');
    await repository.commit('brief-work', { brief: '1\n' });
    const [brief] = await repository.resolve('brief');
    await repository.git('push', '-u', 'origin', 'brief');
    await remote.git('branch', '-D', 'brief');
    await repository.git('fetch', '--prune', 'origin');
    await connection.refresh();
    try {
      assert.deepStrictEqual(await pushWith({}), [
        '"origin/brief", the upstream of "brief", doesn\'t exist anymore',
      ]);
      assert.deepStrictEqual(await pushWith({ remote: 'origin' }), [
        'Published "brief" as "origin/brief"',
      ]);
      assert.strictEqual(await onRemote(remote, 'brief'), brief);
    } finally {
      await repository.git('checkout', '-f', 'main');
      await repository.git('branch', '-D', 'brief');
      await remote.git('branch', '-D', 'brief').catch(() => '');
    }
  });
});
