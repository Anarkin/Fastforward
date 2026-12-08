import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  nodeSearchReader,
  windowsSearchReader,
} from '../../../../../tools/commander/main/searchReaders';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Search folder readers', () => {
  let dir = '';

  beforeEach(() => {
    dir = tempFolder('search-readers');
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'hello');
    fs.writeFileSync(path.join(dir, '.hidden'), 'secret');
    fs.mkdirSync(path.join(dir, 'sub'));
  });

  afterEach(() => {
    removeFolder(dir);
  });

  test('reads files and folders with sizes via nodeSearchReader and stops when signalled', () => {
    const read = nodeSearchReader();
    const entries = read(dir);
    assert.ok(entries !== undefined);
    const byName = new Map(entries.map((entry) => [entry.name, entry]));
    assert.strictEqual(byName.get('notes.txt')?.folder, false);
    assert.strictEqual(byName.get('notes.txt')?.size, 5);
    assert.strictEqual(byName.get('sub')?.folder, true);
    assert.strictEqual(byName.get('sub')?.size, undefined);
    assert.strictEqual(byName.get('.hidden')?.hidden, true);
    assert.strictEqual(
      read(dir, () => true),
      undefined,
    );
    assert.strictEqual(read(path.join(dir, 'missing')), undefined);
  });

  test.skipIf(process.platform !== 'win32')(
    'reads files and folders with NtQueryDirectoryFile via windowsSearchReader',
    async () => {
      const koffi = (await import('koffi')).default;
      const read = windowsSearchReader(koffi);
      const entries = read(dir);
      assert.ok(entries !== undefined);
      const byName = new Map(entries.map((entry) => [entry.name, entry]));
      assert.strictEqual(byName.get('notes.txt')?.folder, false);
      assert.strictEqual(byName.get('notes.txt')?.size, 5);
      assert.strictEqual(byName.get('sub')?.folder, true);
      assert.strictEqual(
        read(dir, () => true),
        undefined,
      );
      assert.strictEqual(read(path.join(dir, 'missing')), undefined);
    },
  );
});
