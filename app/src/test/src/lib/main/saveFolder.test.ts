import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  nextSavePath,
  resolvedSaveFolder,
  timestampFileName,
  timestampStem,
} from '../../../../lib/main/saveFolder';

suite('Save folder and timestamped filenames', () => {
  test('formats local timestamps as YYYY-MM-DD--HH-mm-ss', () => {
    const at = new Date(2026, 0, 12, 19, 57, 52);
    assert.strictEqual(timestampStem(at), '2026-01-12--19-57-52');
    assert.strictEqual(
      timestampFileName('png', at),
      '2026-01-12--19-57-52.png',
    );
  });

  test('falls back to the OS downloads folder when saveFolder is blank and resolves configured paths', () => {
    assert.strictEqual(
      resolvedSaveFolder('', () => 'C:\\Users\\Me\\Downloads'),
      'C:\\Users\\Me\\Downloads',
    );
    assert.strictEqual(
      resolvedSaveFolder('   ', () => '/home/me/Downloads'),
      '/home/me/Downloads',
    );
    assert.strictEqual(
      resolvedSaveFolder('  /tmp/captures  ', () => '/unused'),
      path.resolve('/tmp/captures'),
    );
  });

  test('picks the next unused numbered filename when a timestamp already exists', async () => {
    const at = new Date(2026, 11, 10, 23, 36, 0);
    const taken = new Set([
      path.join('/saves', '2026-12-10--23-36-00.png'),
      path.join('/saves', '2026-12-10--23-36-00-2.png'),
    ]);

    const chosen = await nextSavePath('/saves', 'png', {
      at,
      exists: (candidate) => Promise.resolve(taken.has(candidate)),
    });

    assert.strictEqual(
      chosen,
      path.join('/saves', '2026-12-10--23-36-00-3.png'),
    );
  });
});
