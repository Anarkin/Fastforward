import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
  aheadBehind,
  commitOf as branchCommitOf,
  fastForward,
  moveBranch,
  onNoRef,
} from '../../../../../tools/git/main/branches';
import { cloneRepository } from '../../../../../tools/git/main/clone';
import { blobAt, commitOf } from '../../../../../tools/git/main/objects';
import {
  checkoutNewBranch,
  switchToBranch,
  switchToCommit,
} from '../../../../../tools/git/main/switches';
import {
  fetchRemote,
  listRemoteTags,
  pushRef,
} from '../../../../../tools/git/main/transfers';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let folder: string;
let repository: TempRepository;
let remote: TempRepository;
let older: string;
let newer: string;

const head = async (): Promise<string> =>
  (await repository.git('rev-parse', 'HEAD')).trim();

const branchShown = async (): Promise<string> =>
  (
    await repository.git('symbolic-ref', '--quiet', 'HEAD').catch(() => '')
  ).trim();

beforeAll(async () => {
  folder = tempFolder('dash names');
  remote = await tempRepository(path.join(folder, 'remote.git'), {
    bare: true,
  });
  repository = await tempRepository(path.join(folder, 'app'));
  await repository.commit('older', { 'a.txt': 'older\n' });
  await repository.commit('newer', { 'a.txt': 'newer\n' });
  [older, newer] = await repository.resolve('HEAD~1', 'HEAD');
  await repository.git('update-ref', 'refs/heads/--detach', older);
  await repository.git('remote', 'add', '--', '--mirror', remote.root);
  await repository.git('tag', 'v1', older);
});

afterAll(() => {
  removeFolder(folder);
});

suite(
  'Names that start with a dash, taken by git as names rather than as options',
  () => {
    test('switches to a branch named --detach rather than detaching HEAD', async () => {
      await switchToBranch(repository.gitPath, repository.root, '--detach');
      try {
        assert.strictEqual(await branchShown(), 'refs/heads/--detach');
        assert.strictEqual(await head(), older);
      } finally {
        await repository.git('switch', '-q', 'main');
      }
    });

    test('detaches HEAD at the commit of a branch named --detach rather than where HEAD is', async () => {
      await switchToCommit(repository.gitPath, repository.root, '--detach');
      try {
        assert.strictEqual(await branchShown(), '');
        assert.strictEqual(await head(), older);
      } finally {
        await repository.git('switch', '-q', 'main');
      }
    });

    test('makes a branch tracking one named --detach', async () => {
      await checkoutNewBranch(
        repository.gitPath,
        repository.root,
        'tracking',
        '--detach',
      );
      try {
        assert.strictEqual(await branchShown(), 'refs/heads/tracking');
        assert.strictEqual(await head(), older);
        assert.strictEqual(
          (
            await repository.git('rev-parse', '--abbrev-ref', 'tracking@{u}')
          ).trim(),
          '--detach',
        );
      } finally {
        await repository.git('switch', '-q', 'main');
        await repository.git('branch', '-D', 'tracking');
      }
    });

    test('reads the commit of a branch named --detach, and a file at it', async () => {
      assert.strictEqual(
        await branchCommitOf(repository.gitPath, repository.root, '--detach'),
        older,
      );
      assert.strictEqual(
        await commitOf(repository.gitPath, repository.root, '--detach'),
        older,
      );
      assert.ok(
        await blobAt(repository.gitPath, repository.root, '--detach', 'a.txt'),
      );
    });

    test('moves a branch to one named --detach', async () => {
      await repository.git('branch', 'moved', older);
      try {
        await repository.git('branch', '-f', 'moved', older);
        await repository.git('update-ref', 'refs/heads/--detach', newer);
        assert.strictEqual(
          await moveBranch(
            repository.gitPath,
            repository.root,
            'moved',
            '--detach',
          ),
          'moved',
        );
        assert.strictEqual(
          (await repository.git('rev-parse', 'moved')).trim(),
          newer,
        );
      } finally {
        await repository.git('update-ref', 'refs/heads/--detach', older);
        await repository.git('branch', '-D', 'moved');
      }
    });

    test('pushes to, fetches from and lists the tags of a remote named --mirror, pushing the one branch asked for', async () => {
      await pushRef(
        repository.gitPath,
        repository.root,
        '--mirror',
        'refs/heads/main',
        'refs/heads/main',
      );
      assert.deepStrictEqual(
        (await remote.git('for-each-ref', '--format=%(refname)')).trim(),
        'refs/heads/main',
      );
      await repository.git(
        'push',
        '-q',
        remote.root,
        'v1',
        `${older}:refs/heads/side`,
      );
      await fetchRemote(repository.gitPath, repository.root, '--mirror');
      assert.strictEqual(
        (
          await repository.git('rev-parse', 'refs/remotes/--mirror/side')
        ).trim(),
        older,
      );
      assert.deepStrictEqual(
        await listRemoteTags(repository.gitPath, repository.root, '--mirror'),
        new Map([['v1', older]]),
      );
    });

    test('clones nothing from a URL that starts with a dash, running no command it names', async () => {
      const ran = path.join(folder, 'ran').replaceAll('\\', '/');
      await assert.rejects(
        cloneRepository(
          repository.gitPath,
          folder,
          `--upload-pack=echo ran > '${ran}'; git-upload-pack`,
          remote.root,
        ),
      );
      assert.strictEqual(fs.existsSync(ran), false);
    });

    test('fast-forwards alone, refusing a branch that diverged rather than merging it, HEAD and the files left where they were', async () => {
      await repository.git('switch', '-q', '-c', 'diverged', older);
      await repository.git('config', 'user.name', 'Merger');
      await repository.git('config', 'user.email', 'merger@example.com');
      try {
        await repository.commit('diverged', { 'b.txt': 'diverged\n' });
        const [before] = await repository.resolve('HEAD');
        await assert.rejects(
          fastForward(repository.gitPath, repository.root, 'main'),
        );
        assert.strictEqual(await head(), before);
        assert.strictEqual(
          (await repository.git('status', '--porcelain')).trim(),
          '',
        );
      } finally {
        await repository.git('switch', '-q', 'main');
        await repository.git('branch', '-D', 'diverged');
      }
    });

    test('counts ahead/behind, fast-forwards, and checks unreachable commits for refs starting with a dash', async () => {
      assert.deepStrictEqual(
        await aheadBehind(
          repository.gitPath,
          repository.root,
          '--detach',
          'main',
        ),
        { ahead: 0, behind: 1 },
      );
      assert.deepStrictEqual(
        await aheadBehind(
          repository.gitPath,
          repository.root,
          '--not-a-branch',
          'main',
        ),
        { ahead: 0, behind: 0 },
      );
      await repository.git('update-ref', 'refs/heads/--no-ff', newer);
      await repository.git('switch', '-q', '-c', 'behind-dash', older);
      try {
        await fastForward(repository.gitPath, repository.root, '--no-ff');
        assert.strictEqual(await head(), newer);
        assert.deepStrictEqual(
          await onNoRef(repository.gitPath, repository.root, '--detach'),
          [],
        );
      } finally {
        await repository.git('switch', '-q', 'main');
        await repository.git('branch', '-D', 'behind-dash');
        await repository.git('update-ref', '-d', 'refs/heads/--no-ff');
      }
    });
  },
);
