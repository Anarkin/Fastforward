import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import { withNotices } from '../../../../helpers/fakePage';
import {
  closeViews,
  gate,
  stubMethod,
  withView,
} from '../../../../helpers/harness';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { failOnErrorsLogged, recordingLog } from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

async function configureIdentity(repo: TempRepository): Promise<void> {
  await repo.git('config', 'user.name', 'Test User');
  await repo.git('config', 'user.email', 'test@example.com');
}

suite('Git tool committing', () => {
  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('tool-commit');
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('loads commit details, commits staged changes, and selects the new HEAD when working tree becomes clean', async () => {
    const repo = await tempRepository(path.join(folder, 'clean'));
    await configureIdentity(repo);
    await repo.commit('first', { 'a.txt': 'one\n' });
    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'two\n');
    await repo.git('add', 'a.txt');

    await withView(log, [repo.root], async (view) => {
      await view.connection.receive({
        type: 'selectCommit',
        root: repo.root,
        hash: workingTreeHash,
      });
      await view.connection.receive({
        type: 'loadCommitInfo',
        root: repo.root,
      });
      const info = view.page.last('commitInfo')?.info;
      assert.strictEqual(info?.stagedCount, 1);
      assert.strictEqual(info?.headMessage, 'first');

      await view.connection.receive({
        type: 'commit',
        root: repo.root,
        message: 'second commit',
        amend: false,
        noVerify: false,
      });

      assert.strictEqual(view.page.last('commitResult')?.ok, true);
      assert.strictEqual(view.page.last('committing')?.running, false);
      assert.strictEqual(view.page.last('workingTree')?.files, 0);
      const head = (await repo.git('rev-parse', 'HEAD')).trim();
      assert.strictEqual(view.page.last('reveal')?.hash, head);
    });
  });

  test('stays on working tree and clears staged area selection when unstaged changes remain after committing', async () => {
    const repo = await tempRepository(path.join(folder, 'partial'));
    await configureIdentity(repo);
    await repo.commit('first', { 'a.txt': 'one\n', 'b.txt': 'one\n' });
    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'two\n');
    fs.writeFileSync(path.join(repo.root, 'b.txt'), 'two\n');
    await repo.git('add', 'a.txt');

    await withView(log, [repo.root], async (view) => {
      await view.connection.receive({
        type: 'selectCommit',
        root: repo.root,
        hash: workingTreeHash,
      });
      await view.connection.receive({
        type: 'selectFile',
        root: repo.root,
        hash: workingTreeHash,
        path: 'a.txt',
        area: 'staged',
      });
      await view.connection.receive({
        type: 'commit',
        root: repo.root,
        message: 'commit staged only',
        amend: false,
        noVerify: false,
      });

      assert.strictEqual(view.page.last('commitResult')?.ok, true);
      assert.strictEqual(view.page.last('workingTree')?.files, 1);
      assert.deepStrictEqual(view.page.last('fileSelected'), {
        type: 'fileSelected',
        hash: workingTreeHash,
        path: undefined,
      });
      assert.deepStrictEqual(
        view.page.last('files')?.staged?.map((file) => file.path),
        [],
      );
      assert.deepStrictEqual(
        view.page.last('files')?.files.map((file) => file.path),
        ['b.txt'],
      );
    });
  });

  test('posts ok: false with inline error message and no notice when committing fails', async () => {
    const repo = await tempRepository(path.join(folder, 'fail'));
    await configureIdentity(repo);
    await repo.commit('first', { 'a.txt': 'one\n' });

    await withView(log, [repo.root], async (view) => {
      await withNotices(view.page, 'error', async (notices) => {
        await view.connection.receive({
          type: 'commit',
          root: repo.root,
          message: 'nothing staged',
          amend: false,
          noVerify: false,
        });
        const result = view.page.last('commitResult');
        assert.strictEqual(result?.ok, false);
        assert.ok(result?.error !== undefined);
        assert.strictEqual(notices.length, 0);
      });
      logged.length = 0;
    });
  });

  test('waits for queued staging before reading commit info', async () => {
    const repo = await tempRepository(path.join(folder, 'queue'));
    await configureIdentity(repo);
    await repo.commit('first', { 'a.txt': 'one\n' });
    fs.writeFileSync(path.join(repo.root, 'a.txt'), 'two\n');

    await withView(log, [repo.root], async (view) => {
      const staging = view.connection.receive({
        type: 'stage',
        root: repo.root,
        paths: ['a.txt'],
      });
      const loading = view.connection.receive({
        type: 'loadCommitInfo',
        root: repo.root,
      });
      await Promise.all([staging, loading]);
      assert.strictEqual(view.page.last('commitInfo')?.info.stagedCount, 1);
    });
  });

  test('posts a notice when a failing commit finishes while another tab is active, and still posts commitResult with root on success', async () => {
    const repoA = await tempRepository(path.join(folder, 'tab-a'));
    const repoB = await tempRepository(path.join(folder, 'tab-b'));
    await configureIdentity(repoA);
    await configureIdentity(repoB);
    await repoA.commit('first', { 'a.txt': 'one\n' });
    await repoB.commit('first', { 'b.txt': 'one\n' });

    await withView(log, [repoA.root, repoB.root], async (view) => {
      const tabA = view.page.tabs?.tabs.find((tab) => tab.root === repoA.root);
      const tabB = view.page.tabs?.tabs.find((tab) => tab.root === repoB.root);
      assert.ok(tabA && tabB);

      let hold = gate();
      let entered = gate();
      let holdNextContext = false;
      stubMethod(view.view, 'context', async (original, ...args) => {
        const result = await original(...args);
        if (holdNextContext) {
          holdNextContext = false;
          entered.open();
          await hold.opened;
        }
        return result;
      });

      await withNotices(view.page, 'error', async (notices) => {
        holdNextContext = true;
        const failing = view.connection.receive({
          type: 'commit',
          root: repoA.root,
          message: 'nothing staged',
          amend: false,
          noVerify: false,
        });
        await entered.opened;
        await view.connection.receive({ type: 'selectTab', tab: tabB.id });
        hold.open();
        await failing;
        assert.strictEqual(notices.length, 1);
      });
      logged.length = 0;

      await view.connection.receive({ type: 'selectTab', tab: tabA.id });
      fs.writeFileSync(path.join(repoA.root, 'a.txt'), 'two\n');
      await repoA.git('add', 'a.txt');
      hold = gate();
      entered = gate();
      holdNextContext = true;
      const succeeding = view.connection.receive({
        type: 'commit',
        root: repoA.root,
        message: 'committed while inactive',
        amend: false,
        noVerify: false,
      });
      await entered.opened;
      await view.connection.receive({ type: 'selectTab', tab: tabB.id });
      hold.open();
      await succeeding;
      assert.deepStrictEqual(view.page.last('commitResult'), {
        type: 'commitResult',
        root: repoA.root,
        ok: true,
      });
    });
  });
});
