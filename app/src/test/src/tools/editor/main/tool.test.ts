import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { Tab } from '../../../../../shell/main/toolContract';
import { strings } from '../../../../../lib/shared/strings';
import { plainOf } from '../../../../../lib/shared/sentences';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { replaceBuiltin } from '../../../../helpers/builtins';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { waitFor } from '../../../../helpers/fixtures';
import { editFrom, settled } from './editingFixtures';
import { editor } from './editorFixtures';

suite('Editor tool', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('editor');
  });

  afterEach(() => removeFolder(opened));

  test('tells the page to close brackets as they are typed once the settings say so', () => {
    const { tool, page, closing } = editor();
    tool.ready(page);
    assert.strictEqual(page.last('settings')?.closeBrackets, false);
    closing.now = true;
    tool.reloadSettings();
    assert.strictEqual(page.last('settings')?.closeBrackets, true);
  });

  test('opens a new tab on a text file not made yet in the save folder, named by the date and time and skipping names taken on disk or by tabs, marked unsaved until saved, which makes it', async () => {
    const saves = path.join(opened, 'saves');
    const { tool, page, tabs, tabsOpened } = editor({
      saveFolder: saves,
      now: new Date(2026, 11, 13, 9, 50, 27),
    });
    await tool.newTab(page);
    const fresh = path.join(saves, '2026-12-13--09-50-27.txt');
    assert.deepStrictEqual(tabsOpened, [['editor', [fresh], true]]);
    assert.strictEqual(fs.existsSync(fresh), false);

    const tab: Tab = { id: '5', tool: 'editor', root: fresh };
    tabs.push(tab);
    fs.writeFileSync(path.join(saves, '2026-12-13--09-50-27-2.txt'), '');
    await tool.newTab(page);
    assert.deepStrictEqual(tabsOpened.at(-1), [
      'editor',
      [path.join(saves, '2026-12-13--09-50-27-3.txt')],
      true,
    ]);

    await tool.show(page, tab);
    await tool.receive(page, { type: 'readEdited', tab: '5' });
    await settled();
    assert.strictEqual(tool.unsaved.has(tab), true);
    assert.deepStrictEqual(tool.names([tab]).get('5'), {
      name: '2026-12-13--09-50-27.txt',
      unsaved: true,
    });

    assert.strictEqual(await tool.unsaved.save(page, tab), true);
    assert.strictEqual(fs.readFileSync(fresh, 'utf8'), '');
    assert.strictEqual(tool.unsaved.has(tab), false);
    assert.deepStrictEqual(tool.names([tab]).get('5'), {
      name: '2026-12-13--09-50-27.txt',
    });
  });

  test('posts the tabs of the window holding a tab in the background once its file is deleted outside, as the tab is marked unsaved from then on', async () => {
    const { tool, page, tabsPosted, watchers } = editor();
    const file = path.join(opened, 'notes.txt');
    fs.writeFileSync(file, 'one\n');
    const tab: Tab = { id: '5', tool: 'editor', root: file };
    await tool.show(page, tab);
    tool.hide(page);
    tabsPosted.length = 0;
    fs.rmSync(file);
    watchers.get(file)?.();
    await waitFor(
      () => tabsPosted.length > 0,
      'the tabs posted once the file was deleted',
    );
    assert.deepStrictEqual(tabsPosted, [page]);
    assert.deepStrictEqual(tool.names([tab]).get('5'), {
      name: 'notes.txt',
      unsaved: true,
    });
  });

  test('tells why no new tab opens when the save folder cannot be made', async () => {
    const blocked = path.join(opened, 'blocked');
    fs.writeFileSync(blocked, '');
    const { tool, page, tabsOpened, notices } = editor({
      saveFolder: path.join(blocked, 'saves'),
    });
    await tool.newTab(page);
    assert.deepStrictEqual(tabsOpened, []);
    assert.deepStrictEqual(
      notices.map((notice) => notice.level),
      ['error'],
    );
  });

  test('edits a file viewed in an editor tab of its own beside the viewer, starting at the line the viewer showed, or goes to the tab editing it already as it was', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one\ntwo\n');
    const { tool, page, tabs, edited } = editor();
    tabs.push({ id: '3', tool: 'viewer', root: notes });
    await tool.editViewed(page, notes, { byte: 4 });
    assert.deepStrictEqual(edited, [notes]);
    const editing: Tab = { id: '4', tool: 'editor', root: notes };
    tabs.push(editing);
    await tool.show(page, editing);
    await tool.receive(page, { type: 'readEdited', tab: '4' });
    await settled();
    assert.strictEqual(page.last('editedText')?.at, 4);

    await tool.editViewed(page, notes, { byte: 0 });
    assert.deepStrictEqual(edited, [notes, notes]);
  });

  test('views a file edited in a viewer tab of its own beside the editor, starting at the byte the line at the top of the editor starts at on disk, in the encoding of the file on disk', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, Buffer.from('é\r\ntwo\r\n', 'utf8'));
    const { tool, page, tabs, viewed } = editor();
    const editing: Tab = { id: '3', tool: 'editor', root: notes };
    tabs.push(editing);
    await tool.show(page, editing);
    await tool.receive(page, { type: 'readEdited', tab: '3' });
    await settled();
    await tool.receive(page, { type: 'viewEdited', tab: '3', at: 2 });
    assert.deepStrictEqual(viewed, [[notes, { byte: 4, encoding: 'utf-8' }]]);
  });

  test('views a file with changes not saved as it is on disk at once, keeping the changes in the editor unsaved', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one\n');
    const { tool, page, tabs, viewed } = editor();
    const editing: Tab = { id: '3', tool: 'editor', root: notes };
    tabs.push(editing);
    await tool.show(page, editing);
    await tool.receive(page, { type: 'readEdited', tab: '3' });
    await settled();
    const changed = async () => {
      await tool.receive(page, editFrom(page, '3', { from: 0, insert: 'x' }));
      await settled();
    };

    await changed();
    await tool.receive(page, { type: 'viewEdited', tab: '3', at: 0 });
    assert.deepStrictEqual(
      viewed.map(([file]) => file),
      [notes],
    );
    assert.strictEqual(fs.readFileSync(notes, 'utf8'), 'one\n');
    assert.strictEqual(tool.names([editing]).get('3')?.unsaved, true);
  });

  test('views no file not saved yet, saying why, as nothing of it is on disk', async () => {
    const notes = path.join(opened, 'new.txt');
    const { tool, page, tabs, viewed, notices } = editor();
    const editing: Tab = { id: '3', tool: 'editor', root: notes };
    tabs.push(editing);
    await tool.show(page, editing);
    await tool.receive(page, { type: 'readEdited', tab: '3' });
    await settled();
    await tool.receive(page, { type: 'viewEdited', tab: '3', at: 0 });
    assert.deepStrictEqual(viewed, []);
    assert.deepStrictEqual(
      notices.map((notice) => plainOf(notice.message)),
      [plainOf(strings.editor.notSavedToView('new.txt'))],
    );
  });

  test('opens the diff of the versions of the file edited, as it is on disk, and of no tab it does not know', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one\n');
    const { tool, page, tabs, compared } = editor();
    const editing: Tab = { id: '3', tool: 'editor', root: notes };
    tabs.push(editing);
    await tool.show(page, editing);
    await tool.receive(page, { type: 'compareVersions', tab: '3' });
    await tool.receive(page, { type: 'compareVersions', tab: '4' });
    assert.deepStrictEqual(compared, [notes]);
  });

  test('edits no copy taken out of an archive or a commit to view it, saying why', async () => {
    const copy = path.join(opened, 'viewed', 'ab12', 'notes.txt');
    fs.mkdirSync(path.dirname(copy), { recursive: true });
    fs.writeFileSync(copy, 'one\n');
    const { tool, page, tabs, edited, notices } = editor({
      viewedCopies: [copy],
    });
    tabs.push({ id: '3', tool: 'viewer', root: copy });
    await tool.editViewed(page, copy, { byte: 0 });
    assert.deepStrictEqual(edited, []);
    assert.deepStrictEqual(
      notices.map((notice) => plainOf(notice.message)),
      [plainOf(strings.editor.viewedCopy('notes.txt'))],
    );
  });

  test('names an editing tab after its file, leaving it the icon of the editor', () => {
    const code = path.join(opened, 'code.ts');
    const { tool } = editor();
    assert.deepStrictEqual(
      tool.names([{ id: '6', tool: 'editor', root: code }]).get('6'),
      { name: 'code.ts' },
    );
  });

  test('recovers an errored editor tab when refreshShown runs after the file becomes readable', async () => {
    const file = path.join(opened, 'transient.txt');
    fs.writeFileSync(file, Buffer.from([0x00, 0x01, 0x02]));
    const { tool, page, tabs } = editor();
    const tab: Tab = { id: '7', tool: 'editor', root: file };
    tabs.push(tab);
    await tool.show(page, tab);
    assert.notStrictEqual(page.last('editing')?.error, undefined);

    fs.writeFileSync(file, 'recovered text\n');
    await tool.refreshShown(page);
    assert.strictEqual(page.last('editing')?.error, undefined);
    assert.strictEqual(page.last('editedText')?.shown.text, 'recovered text\n');
  });

  test('does not post a late slow-open editing message after the page switched to another tab', async () => {
    const slow = path.join(opened, 'slow.txt');
    const fast = path.join(opened, 'fast.txt');
    fs.writeFileSync(slow, 'slow\n');
    fs.writeFileSync(fast, 'fast\n');
    const { tool, page, tabs } = editor();
    const first: Tab = { id: '1', tool: 'editor', root: slow };
    const second: Tab = { id: '2', tool: 'editor', root: fast };
    tabs.push(first, second);

    const readGate = Promise.withResolvers<void>();
    const enteredRead = Promise.withResolvers<void>();
    const realRead = fs.promises.readFile;
    let blocked = false;
    replaceBuiltin(
      fs.promises,
      'readFile',
      async (...args: Parameters<typeof realRead>) => {
        if (!blocked && args[0] === slow) {
          blocked = true;
          enteredRead.resolve();
          await readGate.promise;
        }
        return realRead(...args);
      },
    );
    try {
      const showingFirst = tool.show(page, first);
      await enteredRead.promise;
      await tool.show(page, second);
      readGate.resolve();
      await showingFirst;
      await settled();
    } finally {
      replaceBuiltin(fs.promises, 'readFile', realRead);
    }
    assert.strictEqual(page.last('editing')?.tab, '2');
    assert.deepStrictEqual(
      page.messages.flatMap((message) =>
        message.type === 'editing' ? [message.tab] : [],
      ),
      ['2'],
    );
  });

  test('stops watching before notifying access.closed when closing a rooted editor tab, and skips rootless tabs', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'hello\n');
    const { tool, page, tabs, closed, events } = editor();
    const rooted: Tab = { id: '1', tool: 'editor', root: notes };
    const rootless: Tab = { id: '2', tool: 'editor' };
    tabs.push(rooted, rootless);
    await tool.show(page, rooted);
    tool.closed(page, rooted);
    tool.closed(page, rootless);
    assert.deepStrictEqual(closed, [notes]);
    assert.deepStrictEqual(events, [`unwatch:${notes}`, `closed:${notes}`]);
  });

  test('stops open and in-flight watchers on quit without dropping recovery copies', async () => {
    const first = path.join(opened, 'open.txt');
    const second = path.join(opened, 'inflight.txt');
    fs.writeFileSync(first, 'initial\n');
    fs.writeFileSync(second, 'pending\n');
    const { recovery, copies } = fakeRecovery();
    const { tool, page, tabs, events, watched } = editor({ recovery });
    const tab1: Tab = { id: '1', tool: 'editor', root: first };
    const tab2: Tab = { id: '2', tool: 'editor', root: second };
    tabs.push(tab1, tab2);

    await tool.show(page, tab1);
    await tool.receive(page, { type: 'readEdited', tab: '1' });
    await settled();
    await tool.receive(
      page,
      editFrom(page, '1', { from: 0, insert: 'dirty ' }),
    );
    await settled();
    assert.strictEqual(Object.keys(copies()).length, 1);

    const readGate = Promise.withResolvers<void>();
    const enteredRead = Promise.withResolvers<void>();
    const realRead = fs.promises.readFile;
    let blocked = false;
    replaceBuiltin(
      fs.promises,
      'readFile',
      async (...args: Parameters<typeof realRead>) => {
        if (!blocked && args[0] === second) {
          blocked = true;
          enteredRead.resolve();
          await readGate.promise;
        }
        return realRead(...args);
      },
    );
    try {
      const openingSecond = tool.show(page, tab2);
      await enteredRead.promise;
      tool.quit();
      readGate.resolve();
      await openingSecond;
      await settled();
    } finally {
      replaceBuiltin(fs.promises, 'readFile', realRead);
    }

    assert.deepStrictEqual(events, [`unwatch:${first}`]);
    assert.deepStrictEqual(watched, [first]);
    assert.strictEqual(Object.keys(copies()).length, 1);
  });

  test('opens the viewer at byte 0 when viewEdited is sent for an errored binary file', async () => {
    const binary = path.join(opened, 'blob.bin');
    fs.writeFileSync(binary, Buffer.from([0x00, 0x01, 0x02]));
    const { tool, page, tabs, viewed } = editor();
    const tab: Tab = { id: '9', tool: 'editor', root: binary };
    tabs.push(tab);
    await tool.show(page, tab);
    assert.notStrictEqual(page.last('editing')?.error, undefined);

    await tool.receive(page, { type: 'viewEdited', tab: '9', at: 0 });
    assert.deepStrictEqual(viewed, [[binary, { byte: 0 }]]);
  });

  test('re-reads text defaults, refreshes new-file encodings, and re-posts editing on reloadSettings', async () => {
    const config = path.join(opened, '.editorconfig');
    const fresh = path.join(opened, 'fresh.txt');
    let indent = '  ';
    let charset: 'utf-8' | 'utf-16le' = 'utf-8';
    const { tool, page, tabs } = editor({
      textDefaults: () =>
        Promise.resolve({
          ending: 'lf',
          encoding: charset,
          bom: false,
          indent,
          indentFile: config,
          fallbackIndent: '  ',
          charsets: [{ kind: 'editorConfig', encoding: charset, file: config }],
        }),
    });
    const tab: Tab = { id: '10', tool: 'editor', root: fresh };
    tabs.push(tab);
    await tool.show(page, tab);
    await tool.receive(page, { type: 'readEdited', tab: '10' });
    await settled();
    assert.strictEqual(page.last('editedText')?.shown.indent, '  ');
    assert.strictEqual(
      page
        .last('editing')
        ?.encodingSources?.some((each) => each.encoding === 'utf-8'),
      true,
    );

    indent = '      ';
    charset = 'utf-16le';
    tool.reloadSettings();
    await waitFor(
      () =>
        page
          .last('editing')
          ?.encodingSources?.some((each) => each.encoding === 'utf-16le') ===
        true,
      'updated encoding sources posted after reloadSettings',
    );
    await tool.receive(page, { type: 'readEdited', tab: '10' });
    await settled();
    assert.strictEqual(page.last('editedText')?.shown.indent, '      ');
  });
});
