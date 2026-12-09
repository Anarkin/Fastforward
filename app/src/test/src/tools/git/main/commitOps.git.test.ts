import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, test } from 'vitest';
import {
  createCommit,
  readCommitDetails,
} from '../../../../../tools/git/main/commitOps';
import { gitErrorText } from '../../../../../lib/main/errorText';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

async function configureIdentity(repo: TempRepository): Promise<void> {
  await repo.git('config', 'user.name', 'Test User');
  await repo.git('config', 'user.email', 'test@example.com');
}

describe('commitOps', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('commit-ops');
  });

  afterAll(() => {
    removeFolder(folder);
  });

  test('reads unborn HEAD details, creates an initial commit preserving # lines, and supports amend', async () => {
    const repo = await tempRepository(path.join(folder, 'unborn'));
    await configureIdentity(repo);
    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'hello\n');
    await repo.git('add', 'a.txt');

    const before = await readCommitDetails(repo.gitPath, repo.root);
    assert.strictEqual(before.headCommit, undefined);
    assert.strictEqual(before.headMessage, undefined);
    assert.strictEqual(before.stagedCount, 1);
    assert.strictEqual(before.merging, false);
    assert.strictEqual(before.hasConflicts, false);

    await createCommit(repo.gitPath, repo.root, {
      message: 'feat: initial commit\n\n# keep heading line',
      amend: false,
      noVerify: false,
    });

    const after = await readCommitDetails(repo.gitPath, repo.root);
    assert.ok(after.headCommit !== undefined);
    assert.strictEqual(
      after.headMessage,
      'feat: initial commit\n\n# keep heading line',
    );
    assert.strictEqual(after.stagedCount, 0);

    await createCommit(repo.gitPath, repo.root, {
      message: 'feat: amended message',
      amend: true,
      noVerify: false,
    });
    const amended = await readCommitDetails(repo.gitPath, repo.root);
    assert.notStrictEqual(amended.headCommit, after.headCommit);
    assert.strictEqual(amended.headMessage, 'feat: amended message');
  });

  test('reads detached HEAD, commit.template, merge message, and conflicts', async () => {
    const repo = await tempRepository(path.join(folder, 'states'));
    await repo.commit('first', { 'file.txt': 'base\n' });
    const first = (await repo.git('rev-parse', 'HEAD')).trim();
    const templateFile = path.join(repo.root, '.gitmessage');
    fs.writeFileSync(templateFile, 'feat(): \n\n# ignored comment\n');
    await repo.git('config', 'commit.template', '.gitmessage');

    const templated = await readCommitDetails(repo.gitPath, repo.root);
    assert.strictEqual(templated.prefillMessage, 'feat():');

    await repo.git('config', 'commit.template', '~nonexistent_user_ff_test/t');
    const badTemplate = await readCommitDetails(repo.gitPath, repo.root);
    assert.strictEqual(badTemplate.prefillMessage, undefined);
    await repo.git('config', '--unset', 'commit.template');

    await repo.git('checkout', '--detach', first);
    const detached = await readCommitDetails(repo.gitPath, repo.root);
    assert.strictEqual(detached.branch, undefined);
    assert.strictEqual(detached.headCommit, first);

    await repo.git('checkout', '-b', 'left', first);
    await repo.commit('left change', { 'file.txt': 'left\n' });
    await repo.git('checkout', '-b', 'right', first);
    await repo.commit('right change', { 'file.txt': 'right\n' });
    await repo.git('merge', 'left').catch(() => undefined);

    const conflicted = await readCommitDetails(repo.gitPath, repo.root);
    assert.strictEqual(conflicted.merging, true);
    assert.strictEqual(conflicted.hasConflicts, true);
    assert.ok(
      conflicted.prefillMessage !== undefined &&
        !conflicted.prefillMessage.includes('#'),
    );
  });

  test('surfaces hook stdout failures and bypasses hooks when noVerify is set', async () => {
    const repo = await tempRepository(path.join(folder, 'hooks'));
    await configureIdentity(repo);
    await repo.commit('base', { 'a.txt': 'one\n' });
    const hookFile = path.join(repo.root, '.git', 'hooks', 'pre-commit');
    fs.mkdirSync(path.dirname(hookFile), { recursive: true });
    fs.writeFileSync(
      hookFile,
      '#!/bin/sh\necho "lint check failed on stdout"\nexit 1\n',
      { mode: 0o755 },
    );

    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'two\n');
    await repo.git('add', 'a.txt');

    await assert.rejects(
      () =>
        createCommit(repo.gitPath, repo.root, {
          message: 'blocked by hook',
          amend: false,
          noVerify: false,
        }),
      (error: unknown) => {
        assert.match(gitErrorText(error), /lint check failed on stdout/);
        return true;
      },
    );

    await createCommit(repo.gitPath, repo.root, {
      message: 'bypassed hook',
      amend: false,
      noVerify: true,
    });
    const after = await readCommitDetails(repo.gitPath, repo.root);
    assert.strictEqual(after.headMessage, 'bypassed hook');
    assert.strictEqual(after.stagedCount, 0);
  });
});
