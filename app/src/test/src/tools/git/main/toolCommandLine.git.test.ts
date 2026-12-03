import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { sameRoot } from '../../../../../lib/main/paths';
import { toolState } from '../../../../../shell/main/storage';
import { visitsIn } from '../../../../../tools/terminal/main/folderRanks';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { recordingLog, failOnErrorsLogged } from '../../../../helpers/stub';
import {
  closeViews,
  commanderRootName,
  openView,
  reopen,
  withView,
  type OpenView,
  shownTabs,
} from '../../../../helpers/harness';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { FakeHost } from '../../../../helpers/fakeHost';
import type { FolderCommand } from '../../../../../lib/shared/folderCommands';

function sameRealFolder(a: string | undefined, b: string): boolean {
  return (
    a !== undefined &&
    fs.existsSync(a) &&
    fs.realpathSync.native(a) === fs.realpathSync.native(b)
  );
}

function tabNames(view: OpenView): readonly string[] | undefined {
  return shownTabs(view.page)?.tabs.map((tab) => tab.name);
}

function headsShown(view: OpenView): readonly (string | undefined)[] {
  return view.page.messages.flatMap((message) =>
    message.type === 'repository' ? [message.headCommit] : [],
  );
}

const diskHost = () => {
  const host = new FakeHost();
  host.readsDisk = true;
  return host;
};

const asked = (view: Pick<OpenView, 'page'>) =>
  view.page.messages.flatMap((message) =>
    message.type === 'openWith'
      ? [[message.path, message.facts.kind, message.facts.inRepository]]
      : [],
  );

const pick = async (
  view: Pick<OpenView, 'connection'>,
  at: string,
  command: FolderCommand,
) => {
  await view.connection.receive({ type: 'pathCommand', path: at, command });
  await view.connection.receive({ type: 'openWith' });
};

suite('Git tool of folders asked for from the command line', () => {
  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);
  let folder: string;
  let repository: TempRepository;
  let other: string;
  let otherHead: string;
  let third: string;
  let feature: string;
  let plain: string;

  beforeAll(async () => {
    folder = tempFolder('command-line-view');
    repository = await tempRepository(path.join(folder, 'main'));
    await repository.commit('a');
    feature = path.join(folder, 'main.worktrees', 'feature');
    await repository.git('worktree', 'add', '-q', '-b', 'feature', feature);
    await repository.git('-C', feature, 'commit', '--allow-empty', '-m', 'f');
    const second = await tempRepository(path.join(folder, 'other'));
    await second.commit('other');
    other = second.root;
    [otherHead] = await second.resolve('HEAD');
    fs.mkdirSync(path.join(other, 'inner'));
    const thirdRepository = await tempRepository(path.join(folder, 'third'));
    await thirdRepository.commit('third');
    third = thirdRepository.root;
    plain = path.join(folder, 'plain');
    fs.mkdirSync(plain);
  });

  afterAll(async () => {
    await closeViews();
    removeFolder(folder);
  });

  test('asks about each folder asked for before the page is ready in turn once it is, opening each with what is picked from the menu of its path, showing the last', async () => {
    const view = await openView(log, [repository.root], false, diskHost());
    try {
      const inner = path.join(other, 'inner');
      await view.shell.openPaths([third, inner]);
      await view.connection.receive({ type: 'ready' });
      await view.view.idle();
      assert.deepStrictEqual(asked(view), [[third, 'folder', true]]);
      assert.deepStrictEqual(tabNames(view), ['main']);
      await pick(view, third, 'openInGit');
      assert.deepStrictEqual(asked(view).at(-1), [inner, 'folder', true]);
      await pick(view, inner, 'openInGit');
      await view.view.idle();
      assert.deepStrictEqual(tabNames(view), ['main', 'third', 'other']);
      const shown = shownTabs(view.page);
      assert.ok(shown?.active && sameRoot(shown.active, other));
      assert.strictEqual(headsShown(view).at(-1), otherHead);
    } finally {
      view.connection.dispose();
    }
  });

  test('switches to the tab of a folder asked for while the page is shown, adding none for a repository open already', async () => {
    await withView(
      log,
      [repository.root, other],
      async (view) => {
        const inner = path.join(other, 'inner');
        await view.shell.openPaths([inner]);
        await pick(view, inner, 'openInGit');
        assert.deepStrictEqual(tabNames(view), ['main', 'other']);
        const shown = shownTabs(view.page);
        assert.ok(shown?.active && sameRoot(shown.active, other));
        assert.strictEqual(view.page.last('repository')?.headCommit, otherHead);
      },
      true,
      diskHost(),
    );
  });

  test('shows the worktree a folder asked for is in, in the tab of its repository showing another', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await view.shell.openPaths([feature]);
        await pick(view, feature, 'openInGit');
        assert.deepStrictEqual(tabNames(view), ['main']);
        assert.ok(sameRealFolder(shownTabs(view.page)?.worktree, feature));
        assert.strictEqual(view.page.last('repository')?.head, 'feature');
      },
      true,
      diskHost(),
    );
  });

  test('offers a folder outside a repository as one, so the menu of its path turns git off, and opens a Commander tab for it when that is picked', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await view.shell.openPaths([plain]);
        assert.deepStrictEqual(asked(view), [[plain, 'folder', false]]);
        await pick(view, plain, 'openInCommander');
        const tabs = view.page.last('tabs');
        assert.deepStrictEqual(
          tabs?.tabs.map(({ tool, name, root }) => ({ tool, name, root })),
          [
            { tool: 'git', name: 'main', root: repository.root },
            {
              tool: 'commander',
              name: strings.tabs.sides(commanderRootName, path.basename(plain)),
              root: plain,
            },
          ],
        );
        assert.strictEqual(tabs?.active, tabs?.tabs.at(-1)?.id);
      },
      true,
      diskHost(),
    );
  });

  test('opens a terminal tab for a folder picked to open in Terminal', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await view.shell.openPaths([plain]);
        await pick(view, plain, 'newTerminal');
        const tabs = view.page.last('tabs');
        assert.deepStrictEqual(
          tabs?.tabs.map(({ tool, name, root }) => ({ tool, name, root })),
          [
            { tool: 'git', name: 'main', root: repository.root },
            { tool: 'terminal', name: 'plain', root: plain },
          ],
        );
        assert.strictEqual(tabs?.active, tabs?.tabs.at(-1)?.id);
      },
      true,
      diskHost(),
    );
  });

  test('counts a repository opened, and a folder opened in a terminal, as visits the terminal ranks the folders it offers by', async () => {
    await withView(
      log,
      [],
      async (view) => {
        await view.shell.openPaths([third]);
        await pick(view, third, 'openInGit');
        await view.shell.openPaths([plain]);
        await pick(view, plain, 'newTerminal');
        const visited = visitsIn(
          toolState(view.store, 'terminal').get('folders'),
        ).map((entry) => entry.folder);
        assert.ok(
          visited.some((each) => sameRoot(each, third)) &&
            visited.some((each) => sameRoot(each, plain)),
          JSON.stringify(visited),
        );
      },
      true,
      diskHost(),
    );
  });

  test('says no tool opens a folder that is not there, asking nothing', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        const missing = path.join(folder, 'missing');
        const sent = view.page.messages.length;
        await view.shell.openPaths([missing]);
        assert.deepStrictEqual(
          view.page.messages
            .slice(sent)
            .map((message) =>
              message.type === 'notice' ? message.message : message.type,
            ),
          [strings.messages.noToolOpens(missing)],
        );
        await view.connection.receive({ type: 'openWith' });
        assert.deepStrictEqual(tabNames(view), ['main']);
      },
      true,
      diskHost(),
    );
  });

  test('asks about a folder asked for twice once, however it is spelled', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await view.shell.openPaths([other]);
        await view.shell.openPaths([other, `${other}${path.sep}`]);
        await pick(view, other, 'openInCommander');
        assert.deepStrictEqual(asked(view), [[other, 'folder', true]]);
        assert.deepStrictEqual(tabNames(view), [
          'main',
          strings.tabs.sides(commanderRootName, path.basename(other)),
        ]);
      },
      true,
      diskHost(),
    );
  });

  test('opens nothing when the question is closed', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await view.shell.openPaths([other]);
        await view.connection.receive({ type: 'openWith' });
        assert.deepStrictEqual(tabNames(view), ['main']);
        assert.strictEqual(asked(view).length, 1);
      },
      true,
      diskHost(),
    );
  });

  test('asks again about the folder asked for while the page loads again once it is ready', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        view.connection.dispose();
        await view.shell.openPaths([other]);
        const reloaded = reopen(view.view);
        try {
          await reloaded.ready;
          await view.view.idle();
          assert.strictEqual(reloaded.page.last('openWith')?.path, other);
          await pick(reloaded, other, 'openInGit');
          const shown = shownTabs(reloaded.page);
          assert.ok(shown?.active && sameRoot(shown.active, other));
        } finally {
          reloaded.connection.dispose();
        }
      },
      true,
      diskHost(),
    );
  });

  test('asks about a folder asked for while the question about another is open once that one is done', async () => {
    await withView(
      log,
      [repository.root],
      async (view) => {
        await view.shell.openPaths([other]);
        await view.shell.openPaths([third]);
        assert.deepStrictEqual(asked(view), [[other, 'folder', true]]);
        await pick(view, other, 'openInGit');
        assert.deepStrictEqual(asked(view).at(-1), [third, 'folder', true]);
        await pick(view, third, 'openInGit');
        assert.deepStrictEqual(tabNames(view), ['main', 'other', 'third']);
        const shown = shownTabs(view.page);
        assert.ok(shown?.active && sameRoot(shown.active, third));
      },
      true,
      diskHost(),
    );
  });
});
