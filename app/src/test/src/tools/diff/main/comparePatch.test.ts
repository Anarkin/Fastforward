import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  CompareTooLarge,
  compareMaxBytes,
  comparedFilesPatch,
  comparedNames,
  comparedText,
  filesAlike,
  namedPatch,
  type GitRun,
} from '../../../../../tools/diff/main/compare';
import { parsePatch } from '../../../../../components/diff/page/diff';
import { shownFiles } from '../../../../../components/diff/page/files';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const retryRun: GitRun = (_cwd, _args, options) => {
  options.onErrorOutput(
    Buffer.from(
      "warning: unable to access '.gitconfig': Permission denied\nfatal: unknown error occurred while reading the configuration files\n",
    ),
  );
  options.onRetry?.();
  return Promise.resolve('');
};

const emptyRun: GitRun = () => Promise.resolve('');

suite('Compared patch edge cases', () => {
  test('clears stderr collected from a retried git attempt before checkedPatch evaluates a successful empty retry', async () => {
    const folder = tempFolder('compare-retry-stderr');
    try {
      const oldFile = path.join(folder, 'a.txt');
      const newFile = path.join(folder, 'b.txt');
      fs.writeFileSync(oldFile, 'same\n');
      fs.writeFileSync(newFile, 'same\n');
      const patch = await comparedFilesPatch(retryRun, {
        old: oldFile,
        new: newFile,
      });
      assert.strictEqual(patch, '');
    } finally {
      removeFolder(folder);
    }
  });

  test('quotes special filenames in namedPatch so parsePatch and shownFiles recover trailing tabs, quotes, newlines, backslashes, and b/ markers', async () => {
    const folder = tempFolder('compare-quoted-names');
    try {
      const oldDisk = path.join(folder, 'old.txt');
      const newDisk = path.join(folder, 'new.txt');
      fs.writeFileSync(oldDisk, 'before\n');
      fs.writeFileSync(newDisk, 'after\n');
      const rawTextPatch = [
        'diff --git a/tmp1 b/tmp2',
        'index 1111111..2222222 100644',
        '--- a/tmp1',
        '+++ b/tmp2',
        '@@ -1 +1 @@',
        '-before',
        '+after',
        '',
      ].join('\n');
      const rawBinaryPatch = [
        'diff --git a/tmp1 b/tmp2',
        'index 1111111..2222222 100644',
        'Binary files a/tmp1 and b/tmp2 differ',
        '',
      ].join('\n');
      const cases: readonly (readonly [string, string, string])[] = [
        ['/dir/old\t', '/dir/new\t', '\t'],
        ['/dir/"old"', '/dir/"new"', '"'],
        ['/dir/old\nline', '/dir/new\nline', '\n'],
        ['/dir/x b/same.txt', '/dir/p b/same.txt', ' b/'],
      ];
      for (const [oldVirtual, newVirtual, marker] of cases) {
        const compared = { old: oldVirtual, new: newVirtual };
        const [expectedOld, expectedNew] = comparedNames(compared);
        assert.ok(expectedOld.includes(marker));
        assert.ok(expectedNew.includes(marker));
        for (const raw of [rawTextPatch, rawBinaryPatch]) {
          const run: GitRun = () => Promise.resolve(raw);
          const patch = await comparedFilesPatch(run, compared, {}, undefined, {
            old: oldDisk,
            new: newDisk,
          });
          assert.ok(patch.startsWith('diff --git "a/'));
          const parsed = parsePatch(patch);
          assert.strictEqual(
            parsed.length,
            1,
            `${oldVirtual} -> ${newVirtual}`,
          );
          assert.strictEqual(parsed[0]?.path, expectedNew);
          assert.strictEqual(parsed[0]?.oldPath, expectedOld);
          const shown = shownFiles(parsed, expectedNew, [], [], new Map(), []);
          assert.strictEqual(shown.length, 1);
          assert.strictEqual(shown[0]?.path, expectedNew);
        }
      }

      const directCases: readonly (readonly [string, string])[] = [
        ['a\\b', 'c\\d'],
        ['a\\b', 'a\\b'],
        ['x b/same.txt', 'x b/same.txt'],
        ['same\tname', 'same\tname'],
      ];
      for (const [oldName, newName] of directCases) {
        for (const raw of [rawTextPatch, rawBinaryPatch]) {
          const patch = namedPatch(raw, oldName, newName);
          assert.ok(patch.startsWith('diff --git "a/'));
          if (oldName === newName) {
            assert.ok(!patch.includes('rename from '));
          }
          const parsed = parsePatch(patch);
          assert.strictEqual(parsed.length, 1, `${oldName} -> ${newName}`);
          assert.strictEqual(parsed[0]?.path, newName);
          assert.strictEqual(
            parsed[0]?.oldPath,
            oldName === newName ? undefined : oldName,
          );
        }
      }
    } finally {
      removeFolder(folder);
    }
  });

  test('enforces the combined compareMaxBytes limit consistently against original files rather than transcoded UTF-8 copies', async () => {
    const folder = tempFolder('compare-size-originals');
    try {
      const smallOld = path.join(folder, 'small-old.txt');
      const smallNew = path.join(folder, 'small-new.txt');
      const expandedOld = path.join(folder, 'expanded-old.txt');
      const expandedNew = path.join(folder, 'expanded-new.txt');
      const overHalf = Math.floor(compareMaxBytes / 2) + 1024;
      fs.writeFileSync(smallOld, 'a\n');
      fs.writeFileSync(smallNew, 'b\n');
      fs.writeFileSync(expandedOld, 'a\n');
      fs.truncateSync(expandedOld, overHalf);
      fs.writeFileSync(expandedNew, 'a\n');
      fs.truncateSync(expandedNew, overHalf);

      const originalsSmall = { old: smallOld, new: smallNew };
      const copiesLarge = { old: expandedOld, new: expandedNew };

      assert.strictEqual(
        await comparedFilesPatch(
          emptyRun,
          originalsSmall,
          {},
          undefined,
          copiesLarge,
          originalsSmall,
        ),
        '',
      );
      assert.strictEqual(
        await filesAlike(originalsSmall, copiesLarge),
        'encoding',
      );
      assert.ok(
        (await comparedText(copiesLarge, 'old', originalsSmall)) !== undefined,
      );

      await assert.rejects(
        comparedFilesPatch(
          emptyRun,
          copiesLarge,
          {},
          undefined,
          originalsSmall,
          copiesLarge,
        ),
        CompareTooLarge,
      );
      await assert.rejects(
        filesAlike(copiesLarge, originalsSmall),
        CompareTooLarge,
      );
      assert.strictEqual(
        await comparedText(originalsSmall, 'old', copiesLarge),
        undefined,
      );
    } finally {
      removeFolder(folder);
    }
  });
});
