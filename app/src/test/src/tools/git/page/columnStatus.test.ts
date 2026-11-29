import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  commitsCounted,
  filesCounted,
} from '../../../../../tools/git/page/columnStatus';
import { noFilter, searchFilter } from '../../../../../lib/shared/filter';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { fileChange } from '../../../../helpers/gitValues';

const changed = (count: string) => ({ said: count, hint: 'Files changed' });

const kept = (count: string) => ({
  said: count,
  hint: 'Files the filter keeps, of those changed',
});

suite('Git column status', () => {
  test('counts the commits of the history shown, and nothing before it is read or when it has none', () => {
    assert.strictEqual(commitsCounted(1234), '1,234 commits');
    assert.strictEqual(commitsCounted(1), '1 commit');
    assert.strictEqual(commitsCounted(0), undefined);
    assert.strictEqual(commitsCounted(undefined), undefined);
  });

  test('counts the files changed, or those the filter keeps of them while it narrows them, and nothing when none changed', () => {
    const files = [
      fileChange('src/a.ts'),
      fileChange('src/b.ts'),
      fileChange('docs/new.md', { oldPath: 'docs/old.md' }),
    ];
    assert.deepStrictEqual(filesCounted(files, noFilter), changed('3'));
    assert.deepStrictEqual(
      filesCounted(files.slice(0, 1), noFilter),
      changed('1'),
    );
    assert.deepStrictEqual(
      filesCounted(files, searchFilter('src', plainSearch)),
      kept('2 / 3'),
    );
    assert.deepStrictEqual(
      filesCounted(files, searchFilter('old', plainSearch)),
      kept('1 / 3'),
    );
    assert.deepStrictEqual(
      filesCounted(files.slice(0, 1), searchFilter('docs', plainSearch)),
      kept('0 / 1'),
    );
    assert.strictEqual(filesCounted([], noFilter), undefined);
  });
});
