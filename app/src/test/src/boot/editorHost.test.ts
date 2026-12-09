import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { editorToolOf } from '../../../boot/editorHost';
import { recoveryCopies } from '../../../lib/main/recoveryCopies';
import { UserSettings } from '../../../shell/main/userSettings';
import type { CommanderTool } from '../../../tools/commander/main/tool';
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
      git: { path: undefined },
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
});
