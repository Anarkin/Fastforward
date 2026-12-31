import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { Tab } from '../../../../../shell/main/toolContract';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { strings } from '../../../../../lib/shared/strings';
import { FakeStore } from '../../../../helpers/fakeStore';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { commander } from './commanderFixtures';
import { at, file, root } from './entryFixtures';
import { archiveItem } from './fakeArchives';

const tab: Tab = { id: '1', tool: 'commander' };

suite('Commander newFileInArchive checks archive tree', () => {
  let copiesFolder = '';

  beforeEach(() => {
    copiesFolder = tempFolder('archive-new-file');
  });

  afterEach(() => {
    removeFolder(copiesFolder);
  });

  test('opens existing archive file instead of creating a blank overwrite in search view, refuses existing folders with full path, and matches case-insensitively on win32', async () => {
    const made = commander(
      { [root]: [file('a.zip')] },
      [],
      undefined,
      new FakeStore(),
      'win32',
    );
    made.archived.set(at('a.zip'), [
      archiveItem('Readme.md'),
      archiveItem('other.txt'),
      archiveItem('sub/child.txt'),
    ]);
    made.copies.folder = copiesFolder;
    const { tool, page, send, edited, notices, tabs } = made;
    await tool.show(page, tab);
    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    await send({
      type: 'search',
      tab: '1',
      side: 'right',
      folder: at('a.zip'),
      search: {
        names: { query: 'other', options: plainSearch },
        kind: 'all',
        subfolders: true,
        includeHidden: false,
        includeOnline: false,
      },
    });
    await send({ type: 'newFile', tab: '1', side: 'right', name: 'Readme.md' });
    const first = edited[0];
    assert.ok(first !== undefined);
    assert.strictEqual(path.basename(first), 'Readme.md');
    assert.strictEqual(
      fs.readFileSync(first, 'utf8'),
      'the Readme.md of the archive',
    );
    tabs.push({ id: '2', tool: 'editor', root: first });

    await send({ type: 'newFile', tab: '1', side: 'right', name: 'readme.md' });
    assert.strictEqual(edited.length, 2);
    assert.strictEqual(edited[1], first);

    const noticesBefore = notices.length;
    await send({ type: 'newFile', tab: '1', side: 'right', name: 'SUB' });
    assert.strictEqual(edited.length, 2);
    assert.strictEqual(notices.length, noticesBefore + 1);
    assert.deepStrictEqual(notices.at(-1), {
      level: 'error',
      message: strings.editor.folder(path.join(at('a.zip'), 'sub')),
    });

    await send({
      type: 'newFile',
      tab: '1',
      side: 'right',
      name: 'Fresh.txt',
    });
    const fresh = edited[2];
    assert.ok(fresh !== undefined);
    assert.strictEqual(path.basename(fresh), 'Fresh.txt');
    tabs.push({ id: '3', tool: 'editor', root: fresh });

    await send({
      type: 'newFile',
      tab: '1',
      side: 'right',
      name: 'fresh.txt',
    });
    assert.strictEqual(edited.length, 4);
    assert.strictEqual(edited[3], fresh);
  });

  test('keeps sibling case-differing archive entries distinct when editing and prefers exact match in newFileInArchive', async () => {
    const made = commander(
      { [root]: [file('a.zip')] },
      [],
      undefined,
      new FakeStore(),
      'win32',
    );
    made.archived.set(at('a.zip'), [
      archiveItem('Readme.md'),
      archiveItem('readme.md'),
    ]);
    made.copies.folder = copiesFolder;
    const { tool, page, send, edited, tabs } = made;
    await tool.show(page, tab);
    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    await send({
      type: 'editFile',
      tab: '1',
      side: 'right',
      name: 'Readme.md',
    });
    const upper = edited[0];
    assert.ok(upper !== undefined);
    tabs.push({ id: '2', tool: 'editor', root: upper });

    await send({
      type: 'editFile',
      tab: '1',
      side: 'right',
      name: 'readme.md',
    });
    const lower = edited[1];
    assert.ok(lower !== undefined);
    assert.notStrictEqual(lower, upper);
    assert.strictEqual(path.basename(lower), 'readme.md');
    tabs.push({ id: '3', tool: 'editor', root: lower });

    await send({ type: 'newFile', tab: '1', side: 'right', name: 'readme.md' });
    assert.strictEqual(edited[2], lower);
  });

  test('treats different case as distinct on linux when creating a new file in an archive', async () => {
    const made = commander(
      { [root]: [file('a.zip')] },
      [],
      undefined,
      new FakeStore(),
      'linux',
    );
    made.archived.set(at('a.zip'), [archiveItem('Readme.md')]);
    made.copies.folder = copiesFolder;
    const { tool, page, send, edited } = made;
    await tool.show(page, tab);
    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });

    await send({ type: 'newFile', tab: '1', side: 'right', name: 'readme.md' });
    const created = edited[0];
    assert.ok(created !== undefined);
    assert.strictEqual(path.basename(created), 'readme.md');
    assert.strictEqual(fs.existsSync(created), false);
  });
});
