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
  newView,
  recoveryOf,
  settingsForViews,
  shellOf,
  withView,
} from '../../../helpers/harness';
import { fakeRecovery } from '../../../helpers/fakeRecovery';
import { FakeStore } from '../../../helpers/fakeStore';
import { quitNoteOf } from '../../../../shell/main/closing';
import { saying, twoWindows } from './shellFixtures';
import { FakeHost } from '../../../helpers/fakeHost';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

suite('Quitting and closing windows', () => {
  const noGit = path.join(os.tmpdir(), 'no-git');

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
        http: saying(),
        paint: saying(),
        diff: saying(),
        settings: saying(),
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
        http: saying(),
        paint: saying(),
        diff: saying(),
        settings: saying(),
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
          shell.askToQuit();
          await view.connection.receive({ type: 'quit' });
          assert.deepStrictEqual(Object.keys(recoveryOf(view.view).copies()), [
            `editor ${tab}`,
          ]);
          shell.askToQuit();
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

  test('saves what is typed while a closing tab is being saved too, as the tab closed without it and dropped its copy', async () => {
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
          await view.connection.receive({ type: 'openSettings' });
          const tab =
            view.page.tabs?.tabs.find((each) => each.root === file)?.id ?? '';
          const edit = (version: number, insert: string) =>
            view.connection.receive({
              type: 'tool',
              tool: 'editor',
              message: {
                type: 'editText',
                tab,
                update: {
                  version,
                  changes: ChangeSet.of(
                    { from: 0, insert },
                    4 + version,
                  ).toJSON(),
                },
              },
            });
          await edit(0, 'x');
          const tools: unknown = Reflect.get(shellOf(view.view), 'tools');
          const unsaved: unknown = Reflect.get(
            Object(Reflect.get(Object(tools), 'editor')),
            'unsaved',
          );
          const save: unknown = Reflect.get(Object(unsaved), 'save');
          assert.ok(typeof save === 'function');
          let saves = 0;
          Reflect.set(Object(unsaved), 'save', async (...args: unknown[]) => {
            const saved: unknown = await Reflect.apply(save, unsaved, args);
            saves += 1;
            if (saves === 1) {
              await edit(1, 'y');
            }
            return saved;
          });
          await view.connection.receive({ type: 'closeTab', tab, save: true });
          assert.strictEqual(fs.readFileSync(file, 'utf8'), 'yxone\n');
          assert.strictEqual(saves, 2);
          assert.strictEqual(
            view.page.tabs?.tabs.find((each) => each.id === tab),
            undefined,
          );
        },
        true,
        host,
        noGit,
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('asks before quitting and waits while a tool in the background has work to end, but not as one window of several closes', async () => {
    const host = new FakeHost();
    await withView(
      log,
      [],
      async (view) => {
        const shell = shellOf(view.view);
        let waits = 0;
        const background = {
          attach: () => undefined,
          start: () => undefined,
          reloadSettings: () => undefined,
          quit: () => undefined,
        };
        const tools = {
          awake: background,
          capture: {
            ...background,
            quitNote: () => 'A recording runs.',
            quitWaits: () => {
              waits += 1;
              return Promise.resolve();
            },
          },
          sizer: background,
        };
        Reflect.set(shell, 'backgroundTools', tools);
        const closing: unknown = Reflect.get(shell, 'closing');
        Reflect.set(Object(closing), 'background', tools);
        assert.strictEqual(shell.asksBeforeQuit(), true);
        shell.askToQuit();
        assert.deepStrictEqual(view.page.last('confirmQuit'), {
          type: 'confirmQuit',
          note: 'A recording runs.',
        });
        await shell.quitWaits(false);
        assert.strictEqual(waits, 0);
        await view.connection.receive({ type: 'quit' });
        assert.strictEqual(waits, 1);
      },
      true,
      host,
      noGit,
    );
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
    assert.strictEqual(first.shell.askToQuit(), '1');
    assert.deepStrictEqual(first.page.last('confirmQuit'), {
      type: 'confirmQuit',
    });
  });

  test('focuses the requesting window when quitApp arrives so confirmation goes to it, and ignores quitApp from a non-laid-out spare window', async () => {
    const host = new FakeHost();
    const { first, second } = await twoWindows(log, noGit, host);
    first.shell.focus('2');
    const spare = attach(first.view, 's1');
    await spare.connection.receive({ type: 'ready' });
    await spare.connection.receive({ type: 'quitApp' });
    assert.deepStrictEqual(host.opened, []);
    spare.connection.dispose();

    await first.connection.receive({ type: 'quitApp' });
    assert.deepStrictEqual(host.opened, ['quit app']);
    assert.strictEqual(first.shell.askToQuit(), '1');
    assert.deepStrictEqual(first.page.last('confirmQuit'), {
      type: 'confirmQuit',
    });
    assert.strictEqual(second.page.last('confirmQuit'), undefined);
  });

  test('marks unshown recovered Editor and Canvas tabs as unsaved, prompts before closing them, saves them on close or disconnected window save, and drops their recovery copies on quit discard', async () => {
    const host = new FakeHost();
    const folder = tempFolder('unshown-recovery');
    const textFile = path.join(folder, 'notes.txt');
    const canvasFile = path.join(folder, 'board.canvas');
    const changedFile = path.join(folder, 'changed.txt');
    fs.writeFileSync(textFile, 'original\n');
    fs.writeFileSync(canvasFile, '{"nodes":[],"edges":[]}');
    fs.writeFileSync(changedFile, 'external\n');
    try {
      const recoveredCanvas = JSON.stringify({
        nodes: [
          {
            id: 'n1',
            type: 'text',
            x: 0,
            y: 0,
            width: 100,
            height: 60,
            text: 'hello',
          },
        ],
        edges: [],
      });
      const seeded = fakeRecovery({
        'editor 2': {
          file: textFile,
          text: 'recovered text\n',
          encoding: 'utf-8',
          bom: false,
          ending: 'lf',
          strayEndings: [],
          keptBytes: [],
        },
        'canvas 3': {
          file: canvasFile,
          text: recoveredCanvas,
        },
        'editor 4': {
          file: changedFile,
          text: 'my edit\n',
          encoding: 'utf-8',
          bom: false,
          ending: 'lf',
          strayEndings: [],
          keptBytes: [],
          stamp: 'pre-crash-stamp',
        },
      });
      const store = new FakeStore();
      await store.update('tabs', [
        { id: '1', tool: 'commander' },
        { id: '2', tool: 'editor', root: textFile },
        { id: '3', tool: 'canvas', root: canvasFile },
        { id: '4', tool: 'editor', root: changedFile },
      ]);
      await store.update('windows', [
        { id: '1', active: '1', tabs: ['1', '2'] },
        { id: '2', active: '3', tabs: ['3', '4'] },
      ]);
      const view = newView(
        log,
        noGit,
        settingsForViews(),
        store,
        host,
        undefined,
        undefined,
        seeded,
      );
      const shell = shellOf(view);
      const { page, connection } = attach(view, '1');
      await connection.receive({ type: 'ready' });
      await view.idle();

      assert.strictEqual(
        page.tabs?.tabs.find((each) => each.id === '2')?.unsaved,
        true,
      );
      assert.strictEqual(shell.asksBeforeQuit(), true);
      assert.strictEqual(shell.asksBeforeClosing('1'), true);
      assert.strictEqual(shell.asksBeforeClosing('2'), true);
      assert.deepStrictEqual(shell.unsavedInWindow('2'), [
        canvasFile,
        changedFile,
      ]);
      assert.strictEqual(shell.askToCloseWindow('2'), false);

      await connection.receive({ type: 'closeTab', tab: '2' });
      assert.deepStrictEqual(page.last('confirmCloseTab'), {
        type: 'confirmCloseTab',
        tab: '2',
      });
      assert.ok(page.tabs?.tabs.some((each) => each.id === '2'));
      assert.strictEqual(seeded.dropped.length, 0);

      await connection.receive({ type: 'closeTab', tab: '2', save: true });
      assert.strictEqual(fs.readFileSync(textFile, 'utf8'), 'recovered text\n');
      assert.strictEqual(
        page.tabs?.tabs.some((each) => each.id === '2'),
        false,
      );

      assert.strictEqual(await shell.saveWindow('2'), false);
      assert.strictEqual(
        JSON.parse(fs.readFileSync(canvasFile, 'utf8')).nodes.length,
        1,
      );
      assert.strictEqual(fs.readFileSync(changedFile, 'utf8'), 'external\n');
      assert.strictEqual(shell.asksBeforeClosing('2'), true);

      shell.focus('2');
      assert.strictEqual(await shell.saveWindow('2'), false);
      assert.strictEqual(page.last('notice')?.level, 'error');

      shell.discardWindow('2');
      assert.ok(seeded.dropped.includes('editor 4'));
      connection.dispose();
    } finally {
      removeFolder(folder);
    }
  });

  test('drops recovery copies of truly unopened Editor and Canvas tabs on quit discard and prompts before closing an unshown recovered Canvas tab', async () => {
    const host = new FakeHost();
    const folder = tempFolder('unopened-discard');
    const textFile = path.join(folder, 'notes.txt');
    const canvasFile = path.join(folder, 'board.canvas');
    fs.writeFileSync(textFile, 'original\n');
    fs.writeFileSync(canvasFile, '{"nodes":[],"edges":[]}');
    try {
      const seeded = fakeRecovery({
        'editor 2': {
          file: textFile,
          text: 'draft\n',
          encoding: 'utf-8',
          bom: false,
          ending: 'lf',
          strayEndings: [],
          keptBytes: [],
        },
        'canvas 3': {
          file: canvasFile,
          text: JSON.stringify({
            nodes: [
              {
                id: 'n1',
                type: 'text',
                x: 0,
                y: 0,
                width: 100,
                height: 60,
                text: 'hello',
              },
            ],
            edges: [],
          }),
        },
      });
      const store = new FakeStore();
      await store.update('tabs', [
        { id: '1', tool: 'commander' },
        { id: '2', tool: 'editor', root: textFile },
        { id: '3', tool: 'canvas', root: canvasFile },
      ]);
      await store.update('activeTab', '1');
      const view = newView(
        log,
        noGit,
        settingsForViews(),
        store,
        host,
        undefined,
        undefined,
        seeded,
      );
      const { page, connection } = attach(view, '1');
      await connection.receive({ type: 'ready' });
      await view.idle();

      assert.strictEqual(
        page.tabs?.tabs.find((each) => each.id === '3')?.unsaved,
        true,
      );
      await connection.receive({ type: 'closeTab', tab: '3' });
      assert.deepStrictEqual(page.last('confirmCloseTab'), {
        type: 'confirmCloseTab',
        tab: '3',
      });
      assert.strictEqual(seeded.dropped.length, 0);

      shellOf(view).askToQuit();
      await connection.receive({ type: 'quit', discard: true });
      assert.ok(seeded.dropped.includes('editor 2'));
      assert.ok(seeded.dropped.includes('canvas 3'));
      connection.dispose();
    } finally {
      removeFolder(folder);
    }
  });

  test('ignores unasked quit, cancelQuit, and closeWindow messages, revokes closeWindow on cancelCloseWindow, and rejects tool or view updates from a spare window', async () => {
    const host = new FakeHost();
    const folder = tempFolder('unasked-quit');
    const file = path.join(folder, 'notes.txt');
    fs.writeFileSync(file, 'one\n');
    host.userSettingsFile = () => Promise.resolve(file);
    try {
      const { first, second } = await twoWindows(log, noGit, host);
      await first.connection.receive({ type: 'openSettings' });
      const tab =
        first.page.tabs?.tabs.find((each) => each.root === file)?.id ?? '';
      await first.connection.receive({
        type: 'tool',
        tool: 'editor',
        message: { type: 'readEdited', tab },
      });
      await first.connection.receive({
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
      assert.strictEqual(first.shell.asksBeforeQuit(), true);

      await first.connection.receive({ type: 'quit', discard: true });
      await first.connection.receive({ type: 'closeWindow' });
      assert.strictEqual(first.shell.asksBeforeQuit(), true);
      assert.deepStrictEqual(host.opened, []);

      first.shell.focus('2');
      assert.strictEqual(first.shell.askToQuit(), '2');
      await first.connection.receive({ type: 'quit', discard: true });
      await first.connection.receive({ type: 'cancelQuit' });
      assert.strictEqual(host.cancelledQuits, 0);
      assert.strictEqual(first.shell.asksBeforeQuit(), true);
      assert.deepStrictEqual(host.opened, []);

      await second.connection.receive({ type: 'cancelQuit' });
      await second.connection.receive({ type: 'cancelQuit' });
      assert.strictEqual(host.cancelledQuits, 1);
      await second.connection.receive({ type: 'quit', discard: true });
      assert.strictEqual(first.shell.asksBeforeQuit(), true);
      assert.deepStrictEqual(host.opened, []);

      assert.strictEqual(first.shell.askToCloseWindow('1'), true);
      await first.connection.receive({ type: 'cancelCloseWindow' });
      await first.connection.receive({ type: 'closeWindow' });
      assert.deepStrictEqual(host.opened, []);

      const spare = attach(first.view, 's1');
      await spare.connection.receive({ type: 'ready' });
      const beforeWrap = first.settings.settings.text.wordWrap;
      await spare.connection.receive({
        type: 'setTextView',
        view: {
          ...first.settings.settings.text,
          wordWrap: !beforeWrap,
        },
      });
      await spare.connection.receive({
        type: 'tool',
        tool: 'git',
        message: { type: 'setShowAllFiles', show: true },
      });
      assert.strictEqual(first.settings.settings.text.wordWrap, beforeWrap);
      assert.strictEqual(first.settings.settings.tools.git.showAllFiles, false);
      spare.connection.dispose();
    } finally {
      removeFolder(folder);
    }
  });
});
