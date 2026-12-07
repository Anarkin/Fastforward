import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  loadKoffi,
  unpacked,
  unpackedKoffi,
} from '../../../../lib/main/unpacked';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

suite('Files unpacked from the asar', () => {
  test('loads koffi in a worker from where the app keeps it unpacked from its asar, as a worker can read no asar', () => {
    assert.strictEqual(
      unpacked(
        path.join(
          'C:',
          'Sample',
          'resources',
          'app.asar',
          'node_modules',
          'koffi',
          'index.cjs',
        ),
      ),
      path.join(
        'C:',
        'Sample',
        'resources',
        'app.asar.unpacked',
        'node_modules',
        'koffi',
        'index.cjs',
      ),
    );
    const outside = path.join(
      'C:',
      'app',
      'node_modules',
      'koffi',
      'index.cjs',
    );
    assert.strictEqual(unpacked(outside), outside);
  });

  test('finds koffi where it is installed, by a whole path a worker can load it from', () => {
    const koffi = unpackedKoffi();

    assert.ok(path.isAbsolute(koffi));
    assert.ok(fs.existsSync(koffi));
  });

  test('loads koffi from its resolved path and rejects modules that do not expose load', () => {
    const koffi = loadKoffi(unpackedKoffi());

    assert.strictEqual(typeof koffi.load, 'function');
    const folder = tempFolder('not-koffi');
    try {
      const dummy = path.join(folder, 'dummy.cjs');
      fs.writeFileSync(dummy, 'module.exports = {};\n');
      assert.throws(() => loadKoffi(dummy), {
        message: /Could not load koffi/,
      });
    } finally {
      removeFolder(folder);
    }
  });
});
