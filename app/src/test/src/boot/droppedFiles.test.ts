import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { droppedFilePaths } from '../../../boot/droppedFiles';

class FakeFile {
  constructor(readonly path: string) {}
}

suite('Dropped file path extraction in preload', () => {
  test('extracts non-empty paths only from real array elements matching the file guard without invoking methods on untrusted input', () => {
    const spoofed = {
      map: () => ['\\\\attacker.example\\share\\secret.txt'],
    };
    assert.deepStrictEqual(
      droppedFilePaths(
        spoofed,
        (value): value is FakeFile => value instanceof FakeFile,
        (file) => file.path,
      ),
      [],
    );

    const sparse: unknown[] = [];
    sparse.length = 4;
    sparse[0] = new FakeFile('/tmp/a.txt');
    sparse[1] = { path: '/tmp/forged.txt' };
    sparse[2] = new FakeFile('');
    assert.deepStrictEqual(
      droppedFilePaths(
        sparse,
        (value): value is FakeFile => value instanceof FakeFile,
        (file) => file.path,
      ),
      ['/tmp/a.txt'],
    );
  });
});
