import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite.skipIf(process.platform !== 'win32')('Files Google Drive streams', () => {
  test('says a file on this disk does not stream from Google Drive, whether Drive is installed or not, asking twice as the app does for each file', async () => {
    const koffi = (await import('koffi')).default;
    const { cloudFilesIn } =
      await import('../../../../../tools/commander/main/windowsCloudFilesIn');
    const checker = cloudFilesIn(koffi);
    const folder = tempFolder('cloud-files');
    try {
      const file = path.join(folder, 'photo.jpg');
      fs.writeFileSync(file, 'on disk');
      assert.strictEqual(checker.check(file), false);
      assert.strictEqual(checker.check(file), false);
    } finally {
      checker.close();
      removeFolder(folder);
    }
  });
});
