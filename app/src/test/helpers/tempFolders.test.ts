import * as assert from 'node:assert';
import * as fs from 'node:fs';
import { suite, test } from 'vitest';
import {
  foldersLeft,
  foldersToSweep,
  removeFolder,
  tempFolder,
} from './tempFolders';

suite('Folders left behind', () => {
  test('tries the folders again until its time is up, then names each one still there with why, rather than outlasting the hook', async () => {
    const tries = new Map<string, number>();
    const started = Date.now();
    const left = await foldersLeft(['a', 'b', 'c'], started + 600, (folder) => {
      const tried = (tries.get(folder) ?? 0) + 1;
      tries.set(folder, tried);
      return folder === 'c' || (folder === 'b' && tried === 1)
        ? new Error(`EBUSY: resource busy or locked, rmdir '${folder}'`)
        : undefined;
    });
    assert.deepStrictEqual(left, [
      "c: EBUSY: resource busy or locked, rmdir 'c'",
    ]);
    assert.strictEqual(tries.get('a'), 1);
    assert.strictEqual(tries.get('b'), 2);
    assert.ok((tries.get('c') ?? 0) > 2);
    assert.ok(Date.now() - started < 1500);
  });

  test("leaves a folder it can't remove, such as one a git still runs in on Windows, for after the file's tests rather than failing the teardown, which would skip the rest of its suite", () => {
    const folder = tempFolder('busy');
    assert.doesNotThrow(() =>
      removeFolder(folder, () => new Error('EBUSY: resource busy or locked')),
    );
    assert.ok(fs.existsSync(folder));
  });

  test('sweeps at the end of a file the folders it made and never removed, as well as those it could not, so a folder a test forgot is removed or named rather than left in the temporary folder for good', () => {
    const forgotten = tempFolder('forgotten');
    const removed = tempFolder('removed');
    removeFolder(removed);
    assert.ok(foldersToSweep().includes(forgotten));
    assert.ok(!foldersToSweep().includes(removed));
    removeFolder(forgotten);
    assert.ok(!foldersToSweep().includes(forgotten));
  });

  test('removes nothing for a folder its hook never got to make, as after a beforeAll timed out, so the folders left behind name only those made, not an undefined path', () => {
    const made = tempFolder('made-by-the-hook');
    const folder: string | undefined = undefined;
    assert.doesNotThrow(() => removeFolder(folder));
    assert.deepStrictEqual(
      foldersToSweep().filter((each) => each === made || each === folder),
      [made],
    );
    removeFolder(made);
  });
});
