import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { tabSizesOf } from '../../../../../tools/git/main/tabSizes';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Tab widths of the files of a diff', () => {
  test('takes the width of a tab of each file from the .editorconfig of the working tree, tab_width over indent_size, and names none for a file it sets nothing for', async () => {
    const root = tempFolder('tab-sizes');
    try {
      fs.mkdirSync(path.join(root, 'go'));
      fs.writeFileSync(
        path.join(root, '.editorconfig'),
        [
          'root = true',
          '[*.ts]',
          'indent_size = 2',
          '[*.go]',
          'tab_width = 8',
          '',
        ].join(String.fromCharCode(10)),
      );
      assert.deepStrictEqual(
        await tabSizesOf(root, ['a.ts', 'go/b.go', 'c.txt']),
        { 'a.ts': 2, 'go/b.go': 8 },
      );
    } finally {
      removeFolder(root);
    }
  });

  test('ignores paths escaping repository root so selectFile cannot read external .editorconfig files', async () => {
    const outer = tempFolder('tab-sizes-escape');
    try {
      const repo = path.join(outer, 'repo');
      const sibling = path.join(outer, 'other');
      fs.mkdirSync(repo);
      fs.mkdirSync(sibling);
      fs.writeFileSync(
        path.join(repo, '.editorconfig'),
        'root = true\n[*.ts]\nindent_size = 2\n',
      );
      fs.writeFileSync(
        path.join(sibling, '.editorconfig'),
        'root = true\n[*.ts]\nindent_size = 7\n',
      );
      assert.deepStrictEqual(
        await tabSizesOf(repo, ['a.ts', '../other/secret.ts']),
        { 'a.ts': 2 },
      );
    } finally {
      removeFolder(outer);
    }
  });
});
