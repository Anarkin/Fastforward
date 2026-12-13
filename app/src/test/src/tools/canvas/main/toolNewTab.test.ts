import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import type { Tab } from '../../../../../shell/main/toolContract';
import { board, canvas, file, saveFolder, tab } from './canvasToolFixtures';

function markedCanvas(files: Record<string, string>) {
  const made = canvas(files);
  const marks: boolean[] = [];
  made.tool.attach({
    ...made.shell,
    postTabs: () => marks.push(made.tool.unsaved.has(tab)),
  });
  return { ...made, marks };
}

suite('Canvas tool new tabs', () => {
  test('opens a new tab on a canvas not made yet in the save folder, named by the date and time and skipping names taken on disk or by tabs, marked unsaved until saved, which makes it', async () => {
    const fresh = path.join(saveFolder, '2026-12-13--09-50-27.canvas');
    const {
      tool,
      page,
      tabs,
      tabsOpened,
      madeFolders,
      notices,
      saved,
      tabsPosted,
    } = canvas({
      [path.join(saveFolder, '2026-12-13--09-50-27-2.canvas')]: '{}',
    });
    await tool.newTab(page);
    assert.deepStrictEqual(tabsOpened, [['canvas', [fresh], true]]);
    assert.deepStrictEqual(madeFolders, [saveFolder]);

    const opened: Tab = { id: '9', tool: 'canvas', root: fresh };
    tabs.push(opened);
    await tool.newTab(page);
    assert.deepStrictEqual(tabsOpened.at(-1), [
      'canvas',
      [path.join(saveFolder, '2026-12-13--09-50-27-3.canvas')],
      true,
    ]);
    assert.deepStrictEqual(notices, []);

    await tool.show(page, opened);
    assert.strictEqual(tool.unsaved.has(opened), true);
    assert.deepStrictEqual(tool.names([opened]).get('9'), {
      name: '2026-12-13--09-50-27.canvas',
      unsaved: true,
    });
    assert.ok(tabsPosted.includes(page));
    assert.strictEqual(board(page).newFile, true);

    assert.strictEqual(await tool.unsaved.save(page, opened), true);
    assert.deepStrictEqual(saved, [[fresh, '{}']]);
    assert.strictEqual(tool.unsaved.has(opened), false);
    assert.deepStrictEqual(tool.names([opened]).get('9'), {
      name: '2026-12-13--09-50-27.canvas',
    });
    assert.strictEqual(board(page).newFile, undefined);
  });

  test('posts the tabs once the file of a canvas shown is made or deleted outside, as the tab kept the mark it had while the path row changed', async () => {
    const files: Record<string, string> = {};
    const { tool, page, changed, marks } = markedCanvas(files);
    await tool.show(page, tab);
    assert.deepStrictEqual(marks, [true]);

    files[file] = '{}';
    await changed(file);
    assert.strictEqual(board(page).newFile, undefined);
    assert.deepStrictEqual(marks, [true, false]);

    files[file] = '{ }';
    await changed(file);
    assert.deepStrictEqual(marks, [true, false]);

    delete files[file];
    await changed(file);
    assert.strictEqual(board(page).newFile, true);
    assert.deepStrictEqual(marks, [true, false, true]);
  });

  test('marks a canvas in the background unsaved or not as its file is deleted or made outside, so closing it asks only when there is something to save', async () => {
    const files: Record<string, string> = { [file]: '{}' };
    const { tool, page, changed, marks } = markedCanvas(files);
    await tool.show(page, tab);
    tool.hide(page);
    assert.deepStrictEqual(marks, []);
    const told = page.messages.length;

    delete files[file];
    await changed(file);
    assert.deepStrictEqual(marks, [true]);

    files[file] = '{}';
    await changed(file);
    assert.deepStrictEqual(marks, [true, false]);
    assert.strictEqual(page.messages.length, told);
  });

  test.for([
    ['shown', false],
    ['in the background', true],
  ] as const)(
    'tells once of the nodes left out of a canvas changed outside while %s, as it lost the notice counting them',
    async ([, hidden]) => {
      const files: Record<string, string> = { [file]: '{}' };
      const { tool, page, changed, notices } = canvas(files);
      await tool.show(page, tab);
      if (hidden) {
        tool.hide(page);
      }
      files[file] = JSON.stringify({ nodes: [{ id: 'a', type: 'odd' }] });
      await changed(file);
      await tool.show(page, tab);
      await tool.show(page, tab);
      assert.deepStrictEqual(
        notices.map(({ message }) => message),
        [strings.canvas.skipped(file, 1)],
      );
    },
  );

  test('saves the edits of a canvas in the background without asking once its file is back as it was read, as it stayed changed outside', async () => {
    const files: Record<string, string> = { [file]: '{}' };
    const { tool, page, changed, notices, saved } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: tab.id,
      edit: {
        kind: 'add',
        node: { type: 'text', x: 0, y: 0, width: 70, height: 36 },
      },
    });
    tool.hide(page);
    files[file] = '{ }';
    await changed(file);
    files[file] = '{}';
    await changed(file);
    assert.strictEqual(await tool.unsaved.save(page, tab), true);
    assert.strictEqual(saved.length, 1);
    assert.deepStrictEqual(notices, []);
  });

  test.for([
    ['a canvas', '{}'],
    ['text that is no canvas', '{half-written'],
  ] as const)(
    'posts the tabs once a canvas not made yet is shown again, its file made as %s while another tab was shown',
    async ([, text]) => {
      const files: Record<string, string> = {};
      const { tool, page, marks } = markedCanvas(files);
      await tool.show(page, tab);
      tool.hide(page);
      files[file] = text;
      await tool.show(page, tab);
      assert.deepStrictEqual(marks, [true, false]);
    },
  );
});
