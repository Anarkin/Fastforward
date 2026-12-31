import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, suite, test } from 'vitest';
import { plainOf } from '../../../../lib/shared/sentences';
import { strings } from '../../../../lib/shared/strings';
import { recordingLog, failOnErrorsLogged } from '../../../helpers/stub';
import { attach, closeViews, commanderTabName } from '../../../helpers/harness';
import { Pages } from '../../../../shell/main/pages';
import type { ShellAccess } from '../../../../shell/main/toolContract';
import type { GitTool } from '../../../../tools/git/main/tool';
import { tabsKey, windowsKey } from '../../../../shell/main/storage';
import { noticesOf, shownIn, twoWindows } from './shellFixtures';
import { FakeHost } from '../../../helpers/fakeHost';
import type { FakePage } from '../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

const savedIds = (saved: unknown) =>
  Array.isArray(saved)
    ? saved.flatMap((tab: unknown) =>
        typeof tab === 'object' && tab !== null && 'id' in tab ? [tab.id] : [],
      )
    : [];

const isAccess = (value: unknown): value is ShellAccess =>
  typeof value === 'object' &&
  value !== null &&
  ['pages', 'active', 'tabsOf'].every((name) => name in value);

const accessOf = (tool: GitTool): ShellAccess => {
  const access: unknown = Reflect.get(tool, 'shell');
  assert.ok(isAccess(access));
  return access;
};

const windowsListed = (page: FakePage) =>
  page.messages.flatMap((message) =>
    message.type === 'windows' ? [message.windows] : [],
  );

suite('Shell with several windows', () => {
  const noGit = path.join(os.tmpdir(), 'no-git');

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  afterAll(closeViews);

  test('tells each window its own tabs and the one active in it', async () => {
    const { first, second } = await twoWindows(log, noGit);
    assert.deepStrictEqual(shownIn(first.page), [['1', '5'], '1']);
    assert.deepStrictEqual(shownIn(second.page), [['2', '3', '4'], '4']);
  });

  test('tells a tool every tab of the window of a page, not only the one it shows, so a tool can hold a page to the tabs of its own window', async () => {
    const { first } = await twoWindows(log, noGit);
    const access = accessOf(first.view);
    const tabsByActive = new Map(
      access
        .pages()
        .map((page) => [
          access.active(page)?.id,
          access.tabsOf(page).map((tab) => tab.id),
        ]),
    );
    assert.deepStrictEqual(
      tabsByActive,
      new Map([
        ['1', ['1', '5']],
        ['4', ['2', '3', '4']],
      ]),
    );
  });

  test('opens a new tab in the window whose page asked for it', async () => {
    const { first, second } = await twoWindows(log, noGit);
    await second.connection.receive({ type: 'newTab', tool: 'commander' });
    assert.deepStrictEqual(shownIn(second.page), [['2', '3', '4', '6'], '6']);
    assert.deepStrictEqual(shownIn(first.page), [['1', '5'], '1']);
  });

  test('closes a window and its tabs while another window is open', async () => {
    const { first } = await twoWindows(log, noGit);
    first.shell.closeWindow('2');
    assert.deepStrictEqual(first.shell.windows(), ['1']);
    assert.deepStrictEqual(savedIds(first.store.get(tabsKey)), ['1', '5']);
  });

  test('closes a window once its last tab closes while another window is open, as it stayed open showing no tab, and no tab could open in it again', async () => {
    const host = new FakeHost();
    const { first, second } = await twoWindows(log, noGit, host);
    for (const tab of ['2', '3', '4']) {
      await second.connection.receive({ type: 'closeTab', tab });
    }
    assert.deepStrictEqual(host.opened, ['close window 2']);
    assert.deepStrictEqual(first.shell.windows(), ['1']);
    assert.deepStrictEqual(windowsListed(first.page).at(-1), []);
  });

  test('lets go of the page of a window closed, or of one kept ready for a tab torn off, once it is gone, as every window torn off and closed in a long run was held for good', async () => {
    const { first, second } = await twoWindows(log, noGit);
    const spare = attach(first.view, 's1');
    await spare.connection.receive({ type: 'ready' });
    first.shell.closeWindow('2');
    second.connection.dispose();
    spare.connection.dispose();
    first.connection.dispose();
    const shellPages: unknown = Reflect.get(first.shell, 'pages');
    assert.ok(shellPages instanceof Pages);
    const pages: unknown = Reflect.get(shellPages, 'pages');
    assert.ok(pages instanceof Map);
    assert.deepStrictEqual([...pages.keys()], ['1']);
  });

  test('never closes the last window, as quitting keeps its tabs for the next start', async () => {
    const { first } = await twoWindows(log, noGit);
    first.shell.closeWindow('2');
    first.shell.closeWindow('1');
    assert.deepStrictEqual(first.shell.windows(), ['1']);
    assert.deepStrictEqual(shownIn(first.page), [['1', '5'], '1']);
  });

  test('badges the taskbar button of the window whose page asks, and only with the tool every tab of that window is of, as the page is not trusted', async () => {
    const host = new FakeHost();
    const { first, second } = await twoWindows(log, noGit, host);
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    await first.connection.receive({
      type: 'taskbarBadge',
      tool: 'commander',
      png,
    });
    await second.connection.receive({
      type: 'taskbarBadge',
      tool: 'terminal',
      png,
    });
    await first.connection.receive({ type: 'taskbarBadge' });
    assert.deepStrictEqual(host.badges, [
      ['1', { png, description: strings.tools.commander }],
      ['2', undefined],
      ['1', undefined],
    ]);
  });

  test('selects, moves and closes only the tabs of the window whose page asks, as the page is not trusted', async () => {
    const { first } = await twoWindows(log, noGit);
    await first.connection.receive({ type: 'selectTab', tab: '2' });
    await first.connection.receive({ type: 'moveTab', tab: '3', index: 0 });
    for (const index of [-1, 1.5, 2, Number.NaN, Infinity]) {
      await first.connection.receive({ type: 'moveTab', tab: '1', index });
    }
    await first.connection.receive(
      JSON.parse('{ "type": "moveTab", "tab": "5", "index": "0" }'),
    );
    await first.connection.receive({ type: 'closeTab', tab: '4' });
    assert.deepStrictEqual(shownIn(first.page), [['1', '5'], '1']);
    assert.deepStrictEqual(first.store.get(windowsKey), [
      { id: '1', tabs: ['1', '5'], active: '1' },
      { id: '2', tabs: ['2', '3', '4'], active: '4' },
    ]);
  });

  test('shows the tab shown before in the same window once its active tab closes, passing over those shown since in another window', async () => {
    const { first, second } = await twoWindows(log, noGit);
    await second.connection.receive({ type: 'selectTab', tab: '2' });
    await first.connection.receive({ type: 'selectTab', tab: '5' });
    await first.connection.receive({ type: 'selectTab', tab: '1' });
    await second.connection.receive({ type: 'selectTab', tab: '4' });
    await second.connection.receive({ type: 'closeTab', tab: '4' });
    assert.deepStrictEqual(shownIn(second.page), [['2', '3'], '2']);
    assert.deepStrictEqual(shownIn(first.page), [['1', '5'], '1']);
  });

  test('gives a window opened after others closed an id no window had since the app started, as the pages and windows of the app are kept by its id', async () => {
    const { first, second } = await twoWindows(log, noGit);
    const opened = async () => {
      const before = first.shell.windows();
      await second.connection.receive({ type: 'newWindow' });
      const made = first.shell.windows().find((id) => !before.includes(id));
      assert.ok(made !== undefined);
      return made;
    };
    const third = await opened();
    first.shell.closeWindow(third);
    const fourth = await opened();
    first.shell.closeWindow(fourth);
    first.shell.closeWindow('2');
    await first.connection.receive({ type: 'newWindow' });
    const fifth = first.shell.windows().find((id) => id !== '1');
    assert.deepStrictEqual(
      new Set(['1', '2', third, fourth, fifth]).size,
      5,
      JSON.stringify([third, fourth, fifth]),
    );
  });

  test('tells each window the others, named after the tab each shows, again only once they change', async () => {
    const { first, second } = await twoWindows(log, noGit);
    assert.deepStrictEqual(windowsListed(first.page).at(-1), [
      { id: '2', name: commanderTabName },
    ]);
    assert.deepStrictEqual(windowsListed(second.page).at(-1), [
      { id: '1', name: commanderTabName },
    ]);
    const told = windowsListed(first.page).length;
    await first.connection.receive({ type: 'selectTab', tab: '5' });
    assert.strictEqual(windowsListed(first.page).length, told);
    await second.connection.receive({ type: 'newWindow' });
    assert.deepStrictEqual(windowsListed(first.page).at(-1), [
      { id: '2', name: commanderTabName },
      { id: '3', name: strings.tabs.noTabWindow },
    ]);
  });

  test('asks about the folders of the command in a window still shown once the one it took for focused is gone, as a torn-off tab put back left it on the window that closed and swallowed the next one', async () => {
    const work = tempFolder('work');
    try {
      const host = new FakeHost();
      host.facts.set(work, {
        kind: 'folder',
        inRepository: false,
        gitMissing: false,
      });
      const { first, second } = await twoWindows(log, noGit, host);
      first.shell.focus('2');
      second.connection.dispose();
      await first.shell.openPaths([work]);
      assert.deepStrictEqual(first.page.last('openWith')?.path, work);
    } finally {
      removeFolder(work);
    }
  });

  test('asks about the folders of the command in the window with the focus, not in the one whose page reloaded last, as saving the settings reloads every page and left the question in the window behind', async () => {
    const work = tempFolder('work');
    try {
      const host = new FakeHost();
      host.facts.set(work, {
        kind: 'folder',
        inRepository: false,
        gitMissing: false,
      });
      const { first, second } = await twoWindows(log, noGit, host);
      first.shell.focus('1');
      second.connection.dispose();
      const reloaded = attach(first.view, '2');
      await reloaded.connection.receive({ type: 'ready' });
      await first.shell.openPaths([work]);
      assert.deepStrictEqual(first.page.last('openWith')?.path, work);
      assert.strictEqual(reloaded.page.last('openWith'), undefined);
    } finally {
      removeFolder(work);
    }
  });

  test('tells the window kept ready for a tab torn off neither the notices waiting for a window nor the folders asked about, as it shows them only once a tab is torn into it, long after they were answered or gone', async () => {
    const work = tempFolder('work');
    try {
      const host = new FakeHost();
      host.facts.set(work, {
        kind: 'folder',
        inRepository: false,
        gitMissing: false,
      });
      const { first, second } = await twoWindows(log, noGit, host);
      await first.shell.openPaths([work]);
      assert.ok(second.page.last('openWith'));
      first.connection.dispose();
      second.connection.dispose();
      first.shell.notify({ level: 'info', message: 'update ready' });
      host.unsavedState = [strings.state.putAside('state.json.corrupt')];
      const spare = attach(first.view, 's1');
      await spare.connection.receive({ type: 'ready' });
      assert.deepStrictEqual(noticesOf(spare.page), []);
      assert.strictEqual(spare.page.last('openWith'), undefined);

      const reloaded = attach(first.view, '1');
      await reloaded.connection.receive({ type: 'ready' });
      assert.deepStrictEqual(
        noticesOf(reloaded.page).map(([, message]) => plainOf(message)),
        [plainOf(strings.state.putAside('state.json.corrupt')), 'update ready'],
      );
      assert.deepStrictEqual(reloaded.page.last('openWith')?.path, work);
    } finally {
      removeFolder(work);
    }
  });

  test('shows the menu of a path a window asks for once the window that showed the last one closed without closing it, as the next menu waited for an answer from a window gone', async () => {
    const work = tempFolder('work');
    const other = tempFolder('other');
    try {
      const host = new FakeHost();
      for (const folder of [work, other]) {
        host.facts.set(folder, {
          kind: 'folder',
          inRepository: false,
          gitMissing: false,
        });
      }
      const { first, second } = await twoWindows(log, noGit, host);
      await first.connection.receive({ type: 'openIn', path: work });
      assert.deepStrictEqual(first.page.last('openWith')?.path, work);
      first.connection.dispose();
      await second.connection.receive({ type: 'openIn', path: other });
      assert.deepStrictEqual(second.page.last('openWith')?.path, other);
    } finally {
      removeFolder(work);
      removeFolder(other);
    }
  });

  test("tells every window how text is shown once one of them changes it, as that is the app's setting", async () => {
    const { first, second } = await twoWindows(log, noGit);
    const view = {
      wordWrap: false,
      showWhitespace: true,
      highlightSyntax: false,
      highlightOccurrences: false,
    };
    await first.connection.receive({ type: 'setTextView', view });
    assert.deepStrictEqual(second.page.last('textView')?.view, view);
  });

  test('ignores malformed shell and tool IPC messages before mutating window or host state', async () => {
    const host = new FakeHost();
    const { first } = await twoWindows(log, noGit, host);
    const beforeTabs = shownIn(first.page);
    for (const invalid of [
      null,
      'ready',
      [],
      { type: 'unknown' },
      { type: 'closeTab', tab: '1', save: 'yes' },
      { type: 'openIn', path: 7 },
      {
        type: 'taskbarBadge',
        tool: 'bogus',
        png: 'data:image/png;base64,AA==',
      },
      { type: 'partLooks', paths: [] },
      { type: 'partLooks', paths: [123] },
      { type: 'setTextView', view: { wordWrap: 'yes' } },
      { type: 'tool', tool: 'bogus', message: { type: 'refresh' } },
      { type: 'tool', tool: 'terminal', message: null },
      {
        type: 'tool',
        tool: 'terminal',
        message: { type: 'forgetFolder', folder: 42 },
      },
    ]) {
      await first.connection.receiveRaw(invalid);
    }
    assert.deepStrictEqual(shownIn(first.page), beforeTabs);
    assert.deepStrictEqual(host.badges, []);
    assert.deepStrictEqual(host.opened, []);
    await first.connection.receive({ type: 'newTab', tool: 'commander' });
    assert.deepStrictEqual(shownIn(first.page), [['1', '6', '5'], '6']);
  });

  test('catches synchronous throws from a tool receive handler, logs them, and posts an error notice', async () => {
    const local = recordingLog();
    const { first } = await twoWindows(local.log, noGit);
    const tools: unknown = Reflect.get(first.shell, 'tools');
    assert.ok(typeof tools === 'object' && tools !== null);
    const terminal: unknown = Reflect.get(tools, 'terminal');
    assert.ok(typeof terminal === 'object' && terminal !== null);
    const original: unknown = Reflect.get(terminal, 'receive');
    Reflect.set(terminal, 'receive', () => {
      throw new Error('sync boom');
    });
    try {
      await first.connection.receiveRaw({
        type: 'tool',
        tool: 'terminal',
        message: { type: 'forgetFolder', folder: '/tmp' },
      });
    } finally {
      Reflect.set(terminal, 'receive', original);
    }
    assert.strictEqual(
      local.error.some((entry) =>
        String(entry).includes(strings.log.handlingFailed('forgetFolder')),
      ),
      true,
    );
    assert.deepStrictEqual(
      noticesOf(first.page).map(([level, text]) => [level, plainOf(text)]),
      [['error', 'sync boom']],
    );
  });

  test('never reuses a restored tab id or restored window id closed before any new tab or window opens', async () => {
    const { first } = await twoWindows(log, noGit);
    await first.connection.receive({ type: 'closeTab', tab: '5' });
    await first.connection.receive({ type: 'newTab', tool: 'commander' });
    const [tabIds] = shownIn(first.page) ?? [];
    assert.ok(Array.isArray(tabIds));
    const addedTab = tabIds.find((id) => id !== '1');
    assert.notStrictEqual(addedTab, '5');

    first.shell.closeWindow('2');
    await first.connection.receive({ type: 'newWindow' });
    const addedWindow = first.shell.windows().find((id) => id !== '1');
    assert.notStrictEqual(addedWindow, '2');
  });

  test('updates the requesting window when opening multiple roots adds a new tab before reusing a tab in another window', async () => {
    const host = new FakeHost();
    const { first, second } = await twoWindows(log, noGit, host);
    const access = accessOf(first.view);
    const firstPage = access
      .pages()
      .find((page) => access.active(page)?.id === '1');
    const secondPage = access
      .pages()
      .find((page) => access.active(page)?.id === '4');
    assert.ok(firstPage && secondPage);
    const existingFile = path.join(os.tmpdir(), 'existing-in-second.txt');
    const addedFile = path.join(os.tmpdir(), 'newly-opened-first.txt');
    await access.open(secondPage, 'viewer', [existingFile], true);
    const reusedId = shownIn(second.page)[1];
    assert.ok(typeof reusedId === 'string');
    first.page.clear();
    second.page.clear();

    await access.open(firstPage, 'viewer', [addedFile, existingFile], true);

    const firstTabs = shownIn(first.page)[0];
    assert.strictEqual(firstTabs?.length, 3);
    assert.strictEqual(shownIn(second.page)[1], reusedId);
    assert.ok(host.opened.includes('show window 2'));

    await second.connection.receive({ type: 'selectTab', tab: '4' });
    second.connection.dispose();
    first.page.clear();
    await access.open(
      firstPage,
      'viewer',
      [path.join(os.tmpdir(), 'third-local.txt'), existingFile],
      true,
    );
    const windowsMsg = first.page.last('windows');
    assert.ok(
      windowsMsg?.windows.some(
        (win) =>
          win.id === '2' && win.name.includes(path.basename(existingFile)),
      ),
    );
  });

  test('updates the reloaded page when closeTab finishes saving after the window reloaded', async () => {
    const { first } = await twoWindows(log, noGit);
    const tools: unknown = Reflect.get(first.shell, 'tools');
    assert.ok(typeof tools === 'object' && tools !== null);
    const commander: unknown = Reflect.get(tools, 'commander');
    assert.ok(typeof commander === 'object' && commander !== null);
    const gate = Promise.withResolvers<boolean>();
    let dirty = true;
    const previousUnsaved: unknown = Reflect.get(commander, 'unsaved');
    Reflect.set(commander, 'unsaved', {
      has: (tab: { readonly id: string }) => tab.id === '5' && dirty,
      save: async () => {
        const ok = await gate.promise;
        if (ok) {
          dirty = false;
        }
        return ok;
      },
      discard: () => {
        dirty = false;
      },
    });
    try {
      const closing = first.connection.receive({
        type: 'closeTab',
        tab: '5',
        save: true,
      });
      await Promise.resolve();
      first.connection.dispose();
      const reloaded = attach(first.view, '1');
      await reloaded.connection.receive({ type: 'ready' });
      assert.deepStrictEqual(shownIn(reloaded.page), [['1', '5'], '1']);
      reloaded.page.clear();

      gate.resolve(true);
      await closing;

      assert.deepStrictEqual(shownIn(reloaded.page), [['1'], '1']);
    } finally {
      Reflect.set(commander, 'unsaved', previousUnsaved);
    }
  });
});
