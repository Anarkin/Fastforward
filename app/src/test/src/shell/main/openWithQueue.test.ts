import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, suite, test } from 'vitest';
import { strings } from '../../../../lib/shared/strings';
import { recordingLog, failOnErrorsLogged } from '../../../helpers/stub';
import { closeViews, withView, type OpenView } from '../../../helpers/harness';
import { noticesOf } from './shellFixtures';
import { FakeHost } from '../../../helpers/fakeHost';
import { FakePage } from '../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

const knowing = (folders: readonly string[], files: readonly string[]) => {
  const host = new FakeHost();
  for (const [paths, kind] of [
    [folders, 'folder'],
    [files, 'file'],
  ] as const) {
    for (const each of paths) {
      host.facts.set(each, { kind, inRepository: false, gitMissing: false });
    }
  }
  return host;
};

const shownWith = (page: OpenView['page']) => {
  const shown = page.last('openWith');
  return shown && [shown.path, shown.facts.kind];
};

suite('Opening a path with what the menu of its path offers', () => {
  const noGit = path.join(os.tmpdir(), 'no-git');

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  afterAll(closeViews);

  test('asks about each path asked for in turn, the next once the first is done, as Explorer starts the app once for each item picked and the menu of a path is about that path alone, and runs what is picked there as the menu of a path runs it', async () => {
    const first = tempFolder('first');
    const second = tempFolder('second');
    const file = path.join(second, 'notes.txt');
    fs.writeFileSync(file, 'notes');
    try {
      await withView(
        log,
        [],
        async (view) => {
          await view.shell.openPaths([first]);
          await view.shell.openPaths([file]);
          assert.deepStrictEqual(shownWith(view.page), [first, 'folder']);
          await view.connection.receive({
            type: 'pathCommand',
            path: first,
            command: 'openInCommander',
          });
          await view.connection.receive({ type: 'openWith' });
          assert.deepStrictEqual(shownWith(view.page), [file, 'file']);
          await view.connection.receive({ type: 'openWith' });
          view.page.clear();
          await view.connection.receive({ type: 'openWith' });
          assert.strictEqual(view.page.last('openWith'), undefined);
          assert.deepStrictEqual(
            view.page.tabs?.tabs.map((tab) => [tab.tool, tab.root]),
            [['commander', first]],
          );
        },
        true,
        knowing([first], [file]),
        noGit,
      );
    } finally {
      removeFolder(first);
      removeFolder(second);
    }
  });

  test('offers the path of the active tab itself, the folder a commander shows and the file a viewer shows, rather than the folder of a file', async () => {
    const work = tempFolder('work');
    const file = path.join(work, 'notes.txt');
    fs.writeFileSync(file, 'notes');
    try {
      await withView(
        log,
        [],
        async (view) => {
          await view.shell.openPaths([work]);
          await view.connection.receive({
            type: 'pathCommand',
            path: work,
            command: 'openInCommander',
          });
          await view.connection.receive({ type: 'openWith' });
          await view.connection.receive({ type: 'openIn' });
          assert.deepStrictEqual(shownWith(view.page), [work, 'folder']);
          await view.connection.receive({
            type: 'pathCommand',
            path: file,
            command: 'view',
          });
          await view.connection.receive({ type: 'openWith' });
          await view.connection.receive({ type: 'openIn' });
          assert.deepStrictEqual(shownWith(view.page), [file, 'file']);
        },
        true,
        knowing([work], [file]),
        noGit,
      );
    } finally {
      removeFolder(work);
    }
  });

  test('says the path of the active tab cannot be opened once it is gone, offering nothing, as the folder a terminal tells comes from what runs in it, which may name one gone or made up', async () => {
    const work = tempFolder('work');
    const host = knowing([work], []);
    try {
      await withView(
        log,
        [],
        async (view) => {
          await view.shell.openPaths([work]);
          await view.connection.receive({
            type: 'pathCommand',
            path: work,
            command: 'openInCommander',
          });
          await view.connection.receive({ type: 'openWith' });
          removeFolder(work);
          host.facts.delete(work);
          view.page.clear();
          await view.connection.receive({ type: 'openIn' });
          assert.deepStrictEqual(noticesOf(view.page), [
            ['error', strings.messages.noToolOpens(work)],
          ]);
          assert.strictEqual(view.page.last('openWith'), undefined);
        },
        true,
        host,
        noGit,
      );
    } finally {
      removeFolder(work);
    }
  });

  test('offers a path the page names rather than that of the active tab, as each side of a commander has a button of its own, and nothing for what is no absolute path', async () => {
    const work = tempFolder('work');
    const other = tempFolder('other');
    try {
      await withView(
        log,
        [],
        async (view) => {
          await view.shell.openPaths([work]);
          await view.connection.receive({
            type: 'pathCommand',
            path: work,
            command: 'openInCommander',
          });
          await view.connection.receive({ type: 'openWith' });
          await view.connection.receive({ type: 'openIn', path: other });
          assert.deepStrictEqual(shownWith(view.page), [other, 'folder']);
          await view.connection.receive({ type: 'openWith' });
          view.page.clear();
          for (const forged of [
            5,
            '',
            'other',
            'C:\\bad\0path',
            '\\\\attacker\\share',
            '//attacker/share',
            '\\\\?\\C:\\work',
          ]) {
            await view.connection.receive(
              JSON.parse(JSON.stringify({ type: 'openIn', path: forged })),
            );
          }
          assert.strictEqual(view.page.last('openWith'), undefined);
        },
        true,
        knowing(
          [
            work,
            other,
            '\\\\attacker\\share',
            '//attacker/share',
            '\\\\?\\C:\\work',
          ],
          [],
        ),
        noGit,
      );
    } finally {
      removeFolder(work);
      removeFolder(other);
    }
  });

  test('offers a UNC folder through openIn only once that share is already opened, and ignores Windows drive paths on POSIX', async () => {
    const host = knowing(['\\\\nas\\work', '\\\\nas\\other', 'C:/win'], []);
    host.platform = 'win32';
    await withView(
      log,
      [],
      async (view) => {
        await view.connection.receive({
          type: 'openIn',
          path: '\\\\nas\\other',
        });
        assert.strictEqual(view.page.last('openWith'), undefined);

        await view.shell.openPaths(['\\\\nas\\work']);
        await view.connection.receive({ type: 'openWith' });
        view.page.clear();
        await view.connection.receive({
          type: 'openIn',
          path: '\\\\nas\\other',
        });
        assert.deepStrictEqual(shownWith(view.page), [
          '\\\\nas\\other',
          'folder',
        ]);
        await view.connection.receive({ type: 'openWith' });
        view.page.clear();

        host.platform = 'darwin';
        await view.connection.receive({ type: 'openIn', path: 'C:/win' });
        assert.strictEqual(view.page.last('openWith'), undefined);
      },
      true,
      host,
      noGit,
    );
  });

  test('says when the active tab does not know its folder, as a terminal whose shell has not told it', async () => {
    await withView(
      log,
      [],
      async (view) => {
        await view.connection.receive({ type: 'openIn' });
        assert.deepStrictEqual(noticesOf(view.page), []);
        await view.connection.receive({ type: 'newTab', tool: 'terminal' });
        await view.connection.receive({ type: 'openIn' });
        assert.deepStrictEqual(noticesOf(view.page), [
          ['info', strings.messages.noFolder(strings.tools.terminal)],
        ]);
        assert.strictEqual(view.page.last('openWith'), undefined);
      },
      true,
      undefined,
      noGit,
    );
  });

  test('does not duplicate an active openWith prompt onto another live window or allow another window to clear it', async () => {
    const first = tempFolder('first');
    const second = tempFolder('second');
    const host = knowing([first, second], []);
    try {
      await withView(
        log,
        [],
        async (view) => {
          await view.connection.receive({ type: 'newWindow' });
          const openedWindow = host.opened
            .map((entry) => /^open window (\S+)/.exec(entry)?.[1])
            .find((id): id is string => id !== undefined);
          assert.ok(openedWindow);
          const otherPage = new FakePage();
          const otherConn = view.shell.connect(openedWindow, (m) =>
            otherPage.receive(m),
          );
          try {
            await view.shell.openPaths([first]);
            await view.shell.openPaths([second]);
            assert.deepStrictEqual(shownWith(view.page), [first, 'folder']);

            otherPage.clear();
            await otherConn.receive({ type: 'ready' });
            assert.strictEqual(otherPage.last('openWith'), undefined);

            await otherConn.receive({ type: 'openWith' });
            assert.strictEqual(otherPage.last('openWith'), undefined);

            view.page.clear();
            await view.connection.receive({ type: 'ready' });
            assert.deepStrictEqual(shownWith(view.page), [first, 'folder']);

            view.page.clear();
            await view.connection.receive({ type: 'openWith' });
            assert.deepStrictEqual(shownWith(view.page), [second, 'folder']);
          } finally {
            otherConn.dispose();
          }
        },
        true,
        host,
        noGit,
      );
    } finally {
      removeFolder(first);
      removeFolder(second);
    }
  });
});
