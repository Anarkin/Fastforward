import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { withMetadataOf } from '../../../../../tools/commander/main/imageMetadata';
import { samplePng } from '../../../../helpers/mediaFiles';

suite('The metadata of an image kept by one drawn from it', () => {
  test('copies it between two files of their own and leaves neither behind, whether it works or not', async () => {
    const original = new Uint8Array([1, 2, 3]);
    const rendered = new Uint8Array(samplePng());
    const folders: string[] = [];
    for (const fails of [false, true]) {
      const kept = withMetadataOf(
        original,
        rendered,
        '.png',
        (source, target, size) => {
          folders.push(path.dirname(source));
          assert.deepStrictEqual([...fs.readFileSync(source)], [...original]);
          assert.deepStrictEqual([...fs.readFileSync(target)], [...rendered]);
          assert.ok(size.width > 0 && size.height > 0);
          fs.writeFileSync(target, 'with metadata');
          return fails
            ? Promise.reject(new Error('Refused'))
            : Promise.resolve();
        },
      );
      if (fails) {
        await assert.rejects(kept, /Refused/);
      } else {
        assert.strictEqual(Buffer.from(await kept).toString(), 'with metadata');
      }
    }
    assert.deepStrictEqual(
      folders.map((folder) => fs.existsSync(folder)),
      [false, false],
    );
  });
});
