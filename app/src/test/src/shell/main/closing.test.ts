import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { ChangeSet } from '@codemirror/state';
import { afterAll, suite, test } from 'vitest';
import { recordingLog, failOnErrorsLogged } from '../../../helpers/stub';
import {
  attach,
  closeViews,
  recoveryOf,
  shellOf,
  withView,
} from '../../../helpers/harness';
import { quitNoteOf } from '../../../../shell/main/closing';
import { saying, twoWindows } from './shellFixtures';
import { FakeHost } from '../../../helpers/fakeHost';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

suite('Quitting and closing windows', () => {
  const noGit = path.join(os.tmpdir(), 'fastforward-no-git');

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  afterAll(closeViews);

  test('asks before quitting while a tool says quitting would cut its work short, saying what each tool says', () => {
    assert.strictEqual(
      quitNoteOf({
        terminal: saying(),
        commander: saying(),
        git: saying(),
        viewer: saying(),
        editor: saying(),
        canvas: saying(),
        diff: saying(),
      }),
      undefined,
    );
    assert.strictEqual(
      quitNoteOf({
        terminal: saying(),
        commander: saying('A copy runs.'),
        git: saying('A clone runs.'),
        viewer: saying(),
        editor: saying(),
        canvas: saying(),
        diff: saying(),
      }),
      'A copy runs. A clone runs.',
    );
  });

  test('asks the page before quitting while a tab of a tool that confirms closing is open, as closing a Terminal ends its shell, leaving quitting to the app once the page confirms, and asks nothing once only the page of the spare window, which shows no question, is left', async () => {
    const host = new FakeHost();
    await withView(
      log,
      [],
      async (view) => {
        const shell = shellOf(view.view);
        assert.strictEqual(shell.asksBeforeQuit(), false);
        const tools: unknown = Reflect.get(shell, 'tools');
        const commander: unknown = Reflect.get(Object(tools), 'commander');
        const held = Promise.withResolvers<undefined>();
        Reflect.set(Object(commander), 'quitNote', () => 'A copy runs.');
        Reflect.set(Object(commander), 'quitWaits', () => held.promise);
        try {
          assert.strictEqual(shell.asksBeforeQuit(), true);
          let waited = false;
          const waiting = shell.quitWaits().then(() => {
            waited = true;
          });
          await new Promise((resolve) => setTimeout(resolve, 0));
          assert.strictEqual(waited, false);
          held.resolve(undefined);
          await waiting;
          assert.strictEqual(waited, true);
        } finally {
          Reflect.deleteProperty(Object(commander), 'quitNote');
          Reflect.deleteProperty(Object(commander), 'quitWaits');
        }
        assert.strictEqual(shell.asksBeforeQuit(), false);
        await view.connection.receive({ type: 'newTab', tool: 'terminal' });
        assert.strictEqual(shell.asksBeforeQuit(), true);
        shell.askToQuit();
        assert.deepStrictEqual(view.page.last('confirmQuit'), {
          type: 'confirmQuit',
        });
        await view.connection.receive({ type: 'quit' });
        assert.deepStrictEqual(host.opened, ['quit']);
        const spare = attach(view.view, 's1');
        await spare.connection.receive({ type: 'ready' });
        view.connection.dispose();
        assert.strictEqual(shell.asksBeforeQuit(), false);
        spare.connection.dispose();
      },
      true,
      host,
      noGit,
    );
  });

  test('asks before quitting or closing the window while a file edited in a tab has unsaved changes, naming it, saves it first once told to and quits only once it is saved', async () => {
    const host = new FakeHost();
    const folder = tempFolder('unsaved');
    const file = path.join(folder, 'notes.txt');
    fs.writeFileSync(file, 'one\n');
    host.userSettingsFile = () => Promise.resolve(file);
    try {
      await withView(
        log,
        [],
        async (view) => {
          const shell = shellOf(view.view);
          await view.connection.receive({ type: 'openSettings' });
          const tab =
            view.page.tabs?.tabs.find((each) => each.root === file)?.id ?? '';
          await view.connection.receive({
            type: 'tool',
            tool: 'editor',
            message: { type: 'readEdited', tab },
          });
          assert.strictEqual(shell.asksBeforeQuit(), false);
          await view.connection.receive({
            type: 'tool',
            tool: 'editor',
            message: {
              type: 'editText',
              tab,
              update: {
                version: 0,
                changes: ChangeSet.of({ from: 0, insert: 'x' }, 4).toJSON(),
              },
            },
          });
          assert.strictEqual(
            view.page.tabs?.tabs.find((each) => each.id === tab)?.unsaved,
            true,
          );
          assert.strictEqual(shell.asksBeforeQuit(), true);
          assert.strictEqual(shell.asksBeforeClosing('1'), true);
          shell.askToCloseWindow('1');
          assert.deepStrictEqual(view.page.last('confirmCloseWindow'), {
            type: 'confirmCloseWindow',
            unsaved: [file],
          });
          shell.askToQuit();
          assert.deepStrictEqual(view.page.last('confirmQuit'), {
            type: 'confirmQuit',
            unsaved: [file],
          });
          await view.connection.receive({ type: 'quit', save: true });
          assert.strictEqual(fs.readFileSync(file, 'utf8'), 'xone\n');
          assert.deepStrictEqual(host.opened, ['quit']);
          assert.strictEqual(shell.asksBeforeQuit(), false);
        },
        true,
        host,
        noGit,
      );
    } finally {
      removeFolder(folder);
    }
  });

  test("keeps the copies to recover of the files not saved as the app quits unasked, as the crash screen quits, and drops them once Don't Save is chosen", async () => {
    const host = new FakeHost();
    const folder = tempFolder('unsaved');
    const file = path.join(folder, 'notes.txt');
    fs.writeFileSync(file, 'one\n');
    host.userSettingsFile = () => Promise.resolve(file);
    try {
      await withView(
        log,
        [],
        async (view) => {
          const shell = shellOf(view.view);
          await view.connection.receive({ type: 'openSettings' });
          const tab =
            view.page.tabs?.tabs.find((each) => each.root === file)?.id ?? '';
          await view.connection.receive({
            type: 'tool',
            tool: 'editor',
            message: { type: 'readEdited', tab },
          });
          assert.strictEqual(shell.asksBeforeQuit(), false);
          await view.connection.receive({
            type: 'tool',
            tool: 'editor',
            message: {
              type: 'editText',
              tab,
              update: {
                version: 0,
                changes: ChangeSet.of({ from: 0, insert: 'x' }, 4).toJSON(),
              },
            },
          });
          assert.strictEqual(
            view.page.tabs?.tabs.find((each) => each.id === tab)?.unsaved,
            true,
          );
          assert.strictEqual(shell.asksBeforeQuit(), true);
          assert.strictEqual(shell.asksBeforeClosing('1'), true);
          await view.connection.receive({ type: 'quit' });
          assert.deepStrictEqual(Object.keys(recoveryOf(view.view).copies()), [
            `editor ${tab}`,
          ]);
          await view.connection.receive({ type: 'quit', discard: true });
          assert.deepStrictEqual(recoveryOf(view.view).copies(), {});
        },
        true,
        host,
        noGit,
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('closes a tab of unsaved changes only once told to save them or not, saving them first when told to, and asks the page again when it closes one it did not know was unsaved, as a close sent right after the first edit dropped the text', async () => {
    const host = new FakeHost();
    const folder = tempFolder('unsaved');
    const file = path.join(folder, 'notes.txt');
    fs.writeFileSync(file, 'one\n');
    host.userSettingsFile = () => Promise.resolve(file);
    try {
      await withView(
        log,
        [],
        async (view) => {
          const edit = async (tab: string, version: number) => {
            await view.connection.receive({
              type: 'tool',
              tool: 'editor',
              message: { type: 'readEdited', tab },
            });
            await view.connection.receive({
              type: 'tool',
              tool: 'editor',
              message: {
                type: 'editText',
                tab,
                update: {
                  version,
                  changes: ChangeSet.of(
                    { from: 0, insert: '>' },
                    fs.readFileSync(file, 'utf8').length,
                  ).toJSON(),
                },
              },
            });
          };
          const editedTab = () =>
            view.page.tabs?.tabs.find((each) => each.root === file)?.id;
          await view.connection.receive({ type: 'openSettings' });
          await edit(editedTab() ?? '', 0);
          await view.connection.receive({
            type: 'closeTab',
            tab: editedTab() ?? '',
            save: true,
          });
          assert.strictEqual(fs.readFileSync(file, 'utf8'), '>one\n');
          assert.strictEqual(editedTab(), undefined);
          await view.connection.receive({ type: 'openSettings' });
          await edit(editedTab() ?? '', 0);
          const unsaved = editedTab() ?? '';
          await view.connection.receive({ type: 'closeTab', tab: unsaved });
          assert.strictEqual(editedTab(), unsaved);
          assert.deepStrictEqual(view.page.last('confirmCloseTab'), {
            type: 'confirmCloseTab',
            tab: unsaved,
          });
          await view.connection.receive({
            type: 'closeTab',
            tab: unsaved,
            discard: true,
          });
          assert.strictEqual(fs.readFileSync(file, 'utf8'), '>one\n');
          assert.strictEqual(editedTab(), undefined);
        },
        true,
        host,
        noGit,
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('saves and closes no tab of another window a page asks to close, as the page is not trusted', async () => {
    const host = new FakeHost();
    const folder = tempFolder('unsaved');
    const file = path.join(folder, 'notes.txt');
    fs.writeFileSync(file, 'one\n');
    host.userSettingsFile = () => Promise.resolve(file);
    try {
      const { first, second } = await twoWindows(log, noGit, host);
      await second.connection.receive({ type: 'openSettings' });
      const tab =
        second.page.tabs?.tabs.find((each) => each.root === file)?.id ?? '';
      await second.connection.receive({
        type: 'tool',
        tool: 'editor',
        message: { type: 'readEdited', tab },
      });
      await second.connection.receive({
        type: 'tool',
        tool: 'editor',
        message: {
          type: 'editText',
          tab,
          update: {
            version: 0,
            changes: ChangeSet.of({ from: 0, insert: 'x' }, 4).toJSON(),
          },
        },
      });
      await first.connection.receive({ type: 'closeTab', tab, save: true });
      assert.strictEqual(fs.readFileSync(file, 'utf8'), 'one\n');
      assert.strictEqual(
        second.page.tabs?.tabs.find((each) => each.id === tab)?.unsaved,
        true,
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('asks the page of a window before closing it while it holds a tab of a tool that confirms closing, as closing a Terminal ends its shell, and leaves closing it to the app once the page confirms', async () => {
    const host = new FakeHost();
    const { first, second } = await twoWindows(log, noGit, host);
    assert.strictEqual(first.shell.asksBeforeClosing('2'), false);
    await second.connection.receive({ type: 'newTab', tool: 'terminal' });
    assert.strictEqual(first.shell.asksBeforeClosing('2'), true);
    assert.strictEqual(first.shell.asksBeforeClosing('1'), false);

    assert.strictEqual(first.shell.askToCloseWindow('2'), true);
    assert.deepStrictEqual(second.page.last('confirmCloseWindow'), {
      type: 'confirmCloseWindow',
    });
    assert.strictEqual(first.page.last('confirmCloseWindow'), undefined);
    await second.connection.receive({ type: 'closeWindow' });
    assert.deepStrictEqual(host.opened, ['close window 2']);
  });

  test('asks before quitting in a window still open once the window in front closed, as the question went to the page of the window closed, and quitting did nothing', async () => {
    const { first, second } = await twoWindows(log, noGit);
    first.shell.focus('2');
    first.shell.closeWindow('2');
    second.connection.dispose();
    first.shell.askToQuit();
    assert.deepStrictEqual(first.page.last('confirmQuit'), {
      type: 'confirmQuit',
    });
  });
});
