import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { freeSpaceOf } from '../../../../../tools/commander/main/freeSpace';
import { strings } from '../../../../../lib/shared/strings';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const gb = 1024 ** 3;

suite('Free space', () => {
  test('reads the room left and the size of the drive a folder is on, none for a folder that is not there', async () => {
    const folder = tempFolder('free-space');
    try {
      const space = await freeSpaceOf(folder);
      assert.ok(space !== undefined);
      assert.ok(space.total > 0);
      assert.ok(space.free >= 0 && space.free <= space.total);
      assert.strictEqual(
        await freeSpaceOf(path.join(folder, 'missing', 'deeper')),
        undefined,
      );
    } finally {
      removeFolder(folder);
    }
  });

  test('tells the room left of the size of a drive in gigabytes as Explorer counts them, whole, and to a tenth below 10', () => {
    assert.strictEqual(
      strings.commander.driveSpace(130 * gb + 0.4 * gb, 900 * gb),
      '130 / 900 GB free',
    );
    assert.strictEqual(
      strings.commander.driveSpace(4.24 * gb, 256 * gb),
      '4.2 / 256 GB free',
    );
    assert.strictEqual(
      strings.commander.driveSpace(1500 * gb, 2000 * gb),
      '1,500 / 2,000 GB free',
    );
  });
});
