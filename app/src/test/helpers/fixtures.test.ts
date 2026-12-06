import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { writeOver, writeWhole } from './fixtures';
import { holdAlone } from './fileHolds';
import { removeFolder, tempFolder } from './tempFolders';

suite('A file written over', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('written-over');
  });

  afterAll(() => {
    removeFolder(folder);
  });

  test('gets its new text in place of the old, byte for byte, as the same file', () => {
    const file = path.join(folder, 'edited.md');
    fs.writeFileSync(file, 'Edited 1 times.\n');
    const before = fs.statSync(file, { bigint: true }).ino;
    writeOver(file, 'Edited 2 times.\n');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'Edited 2 times.\n');
    assert.strictEqual(fs.statSync(file, { bigint: true }).ino, before);
  });

  test('is refused a text of another length, which only cutting the file first could write, leaving it empty or with the end of its old text for whoever reads it meanwhile', () => {
    const file = path.join(folder, 'longer.md');
    fs.writeFileSync(file, 'Edited 9 times.\n');
    assert.throws(
      () => writeOver(file, 'Edited 10 times.\n'),
      /holds 16 bytes, so 17 can't be written over them/,
    );
    assert.throws(
      () => writeOver(file, 'Edited.\n'),
      /holds 16 bytes, so 8 can't be written over them/,
    );
    assert.strictEqual(fs.readFileSync(file, 'utf8'), 'Edited 9 times.\n');
  });
});

suite('A file written whole', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('written-whole');
  });

  afterAll(() => {
    removeFolder(folder);
  });

  test('gets its new text of any length at once, put in place of the old rather than written into it, so whoever reads it meanwhile reads the old text or the new, never an empty file', async () => {
    const file = path.join(folder, 'settings.json');
    fs.writeFileSync(file, '{"old":true}\n');
    const before = fs.statSync(file, { bigint: true }).ino;
    await writeWhole(file, '{"new":"longer"}\n');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"new":"longer"}\n');
    assert.notStrictEqual(fs.statSync(file, { bigint: true }).ino, before);
    assert.deepStrictEqual(fs.readdirSync(folder), ['settings.json']);
  });

  test.runIf(process.platform === 'win32')(
    'waits for a program holding the file to let it go, as the app reading it does for a moment',
    async () => {
      const file = path.join(folder, 'held.json');
      fs.writeFileSync(file, '{"old":true}\n');
      const release = holdAlone(file);
      const released = setTimeout(release, 100);
      try {
        await writeWhole(file, '{"new":true}\n');
      } finally {
        clearTimeout(released);
        release();
      }
      assert.strictEqual(fs.readFileSync(file, 'utf8'), '{"new":true}\n');
    },
  );
});
