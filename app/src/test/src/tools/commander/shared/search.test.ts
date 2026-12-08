import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import {
  fileSearchSchema,
  searchMatchesEntry,
  validFileSearch,
  type FileSearch,
} from '../../../../../tools/commander/shared/search';
import type { Entry } from '../../../../../tools/commander/shared/protocol';

const entry = (name: string, extra: Partial<Entry> = {}): Entry => ({
  name,
  folder: false,
  link: false,
  hidden: false,
  size: 10,
  modified: 0,
  ...extra,
});

const searchOf = (over: Partial<FileSearch> = {}): FileSearch => ({
  names: { query: '', options: plainSearch },
  kind: 'all',
  subfolders: true,
  includeHidden: true,
  includeOnline: false,
  ...over,
});

suite('File search matching', () => {
  test('requires a valid name or content criterion and rejects invalid regex patterns', () => {
    assert.strictEqual(validFileSearch(searchOf()), false);
    assert.strictEqual(
      validFileSearch(
        searchOf({ names: { query: 'report', options: plainSearch } }),
      ),
      true,
    );
    assert.strictEqual(
      validFileSearch(
        searchOf({ contents: { query: 'needle', options: plainSearch } }),
      ),
      true,
    );
    assert.strictEqual(
      validFileSearch(
        searchOf({ contents: { query: '', options: plainSearch } }),
      ),
      false,
    );
    assert.strictEqual(
      validFileSearch(
        searchOf({
          names: { query: '(', options: { ...plainSearch, regex: true } },
        }),
      ),
      false,
    );
    assert.strictEqual(
      validFileSearch(
        searchOf({
          contents: { query: '[', options: { ...plainSearch, regex: true } },
        }),
      ),
      false,
    );
  });

  test('matches files and folders by name, path segments when a slash is typed, kind, hidden flag, and excludes folders when searching file contents', () => {
    const file = entry('report.txt');
    const dir = entry('reports', { folder: true, size: undefined });
    const hidden = entry('.secret', { hidden: true });

    const byName = searchOf({
      names: { query: 'report', options: plainSearch },
    });
    assert.strictEqual(searchMatchesEntry(byName, 'sub\\', file), true);
    assert.strictEqual(searchMatchesEntry(byName, 'sub\\', dir), true);
    assert.strictEqual(
      searchMatchesEntry({ ...byName, kind: 'files' }, 'sub\\', dir),
      false,
    );
    assert.strictEqual(
      searchMatchesEntry({ ...byName, kind: 'folders' }, 'sub\\', file),
      false,
    );
    assert.strictEqual(
      searchMatchesEntry(
        { ...byName, contents: { query: 'abc', options: plainSearch } },
        'sub\\',
        dir,
      ),
      false,
    );

    const byPath = searchOf({
      names: { query: 'docs/report', options: plainSearch },
    });
    assert.strictEqual(searchMatchesEntry(byPath, 'docs\\', file), true);
    assert.strictEqual(searchMatchesEntry(byPath, 'other\\', file), false);

    assert.strictEqual(
      searchMatchesEntry(
        searchOf({
          names: { query: 'secret', options: plainSearch },
          includeHidden: false,
        }),
        '',
        hidden,
      ),
      false,
    );
    assert.strictEqual(
      searchMatchesEntry(
        searchOf({
          names: { query: 'secret', options: plainSearch },
          includeHidden: true,
        }),
        '',
        hidden,
      ),
      true,
    );
  });

  test('treats backslash escapes in regex mode as name regexes rather than path separators, while explicit slashes or escaped backslashes match the relative path', () => {
    const target = entry('target.txt');
    const dog = entry('dog.jpg');

    assert.strictEqual(
      searchMatchesEntry(
        searchOf({
          names: {
            query: '^target\\.txt$',
            options: { ...plainSearch, regex: true },
          },
        }),
        'nested\\',
        target,
      ),
      true,
    );
    assert.strictEqual(
      searchMatchesEntry(
        searchOf({
          names: { query: '\\d+', options: { ...plainSearch, regex: true } },
        }),
        '2024\\',
        dog,
      ),
      false,
    );
    assert.strictEqual(
      searchMatchesEntry(
        searchOf({
          names: {
            query: '2024/.*\\.jpg$',
            options: { ...plainSearch, regex: true },
          },
        }),
        '2024\\',
        dog,
      ),
      true,
    );
    assert.strictEqual(
      searchMatchesEntry(
        searchOf({
          names: {
            query: '2024\\\\.*\\.jpg$',
            options: { ...plainSearch, regex: true },
          },
        }),
        '2024\\',
        dog,
      ),
      true,
    );
  });

  test('rejects malformed optional contents or extra fields in fileSearchSchema', () => {
    assert.strictEqual(
      fileSearchSchema.decode({
        ...searchOf(),
        contents: 'not-a-search',
      }),
      undefined,
    );
    assert.strictEqual(
      fileSearchSchema.decode({
        ...searchOf(),
        extra: true,
      }),
      undefined,
    );
    assert.deepStrictEqual(fileSearchSchema.decode(searchOf()), searchOf());
  });
});
