import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { editorToolOf } from '../../../boot/editorHost';
import { recoveryCopies } from '../../../lib/main/recoveryCopies';
import { UserSettings } from '../../../shell/main/userSettings';
import type { CommanderTool } from '../../../tools/commander/main/tool';
import { GitLocator } from '../../../tools/git/main/gitLocator';
import type { GitSearch } from '../../../tools/git/main/locate';
import { defaultSettings } from '../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../helpers/tempFolders';
import { fakeShell } from '../tools/commander/main/fakeShell';
import { EditorPage } from '../tools/editor/main/editingFixtures';

suite('Editor host wiring', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('editor-host');
  });

  afterEach(() => removeFolder(folder));

  test('forwards editor tab closure to commanderTool.viewClosed', async () => {
    const recovery = await recoveryCopies(path.join(folder, 'recovery'));
    const closed: string[] = [];
    const commanderTool: Pick<
      CommanderTool,
      'viewedCopy' | 'readOnlyCopy' | 'copySaved' | 'viewClosed'
    > = {
      viewedCopy: () => false,
      readOnlyCopy: () => false,
      copySaved: () => Promise.resolve(true),
      viewClosed: (file) => {
        closed.push(file);
      },
    };
    const tool = editorToolOf({
      userSettings: new UserSettings(defaultSettings()),
      git: new GitLocator({ kind: 'missing' }, () =>
        Promise.resolve({ kind: 'missing' }),
      ),
      defaultSettingsCopy: path.join(folder, 'settings.defaults.json'),
      commanderTool,
      viewEdited: () => Promise.resolve(),
      compareHistory: () => Promise.resolve(),
      recovery,
    });
    const page = new EditorPage();
    const { shell } = fakeShell(page);
    tool.attach(shell);
    const file = path.join(folder, 'archive-copy.txt');
    fs.writeFileSync(file, 'hello\n');
    const tab = { id: '1', tool: 'editor' as const, root: file };
    await tool.show(page, tab);
    tool.closed(page, tab);
    assert.deepStrictEqual(closed, [file]);
  });

  test('waits for an in-flight git search when reading git line-ending defaults', async () => {
    const recovery = await recoveryCopies(path.join(folder, 'recovery'));
    const initial = Promise.withResolvers<GitSearch>();
    const locator = new GitLocator(initial.promise, () =>
      Promise.resolve({ kind: 'missing' }),
    );
    const tool = editorToolOf({
      userSettings: new UserSettings(defaultSettings()),
      git: locator,
      defaultSettingsCopy: path.join(folder, 'settings.defaults.json'),
      commanderTool: {
        viewedCopy: () => false,
        readOnlyCopy: () => false,
        copySaved: () => Promise.resolve(true),
        viewClosed: () => undefined,
      },
      viewEdited: () => Promise.resolve(),
      compareHistory: () => Promise.resolve(),
      recovery,
    });
    const page = new EditorPage();
    const { shell } = fakeShell(page);
    tool.attach(shell);
    const file = path.join(folder, 'empty.txt');
    fs.writeFileSync(file, '');
    let settled = false;
    const showing = tool
      .show(page, { id: '1', tool: 'editor', root: file })
      .then(() => {
        settled = true;
      });
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(settled, false);
    initial.resolve({ kind: 'missing' });
    await showing;
    assert.strictEqual(settled, true);
  });
});
