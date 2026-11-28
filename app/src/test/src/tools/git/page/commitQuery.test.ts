import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  foundCommits,
  searchFound,
  textQuery,
} from '../../../../../tools/git/page/commitQuery';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { commitInfo } from '../../../../helpers/gitValues';

suite('Commit query', () => {
  test('puts the commits a typed hash may be before those found by text, each once', () => {
    const found = foundCommits(
      [commitInfo('a1')],
      [commitInfo('a1'), commitInfo('b2')],
    );
    assert.deepStrictEqual(
      found.map((commit) => commit.hash),
      ['a1', 'b2'],
    );
  });

  test('searches the text of a query of three characters or more, as fix, and of none shorter', () => {
    assert.deepStrictEqual(['fix', ' fix ', 'fi', ''].map(textQuery), [
      'fix',
      'fix',
      undefined,
      undefined,
    ]);
  });

  test('takes the commits found as found for the query typed only once the search answered that very query, limit and options, never the answer of the query before', () => {
    const answered = {
      query: 'fix',
      limit: 1000,
      options: plainSearch,
      result: 'found',
    };
    assert.strictEqual(
      searchFound('fix', plainSearch, 1000, answered),
      'found',
    );
    assert.strictEqual(
      searchFound('fixes', plainSearch, 1000, answered),
      undefined,
    );
    assert.strictEqual(
      searchFound('fix', plainSearch, 10, answered),
      undefined,
    );
    assert.strictEqual(
      searchFound('fix', { ...plainSearch, regex: true }, 1000, answered),
      undefined,
    );
    assert.strictEqual(
      searchFound('fix', plainSearch, 1000, undefined),
      undefined,
    );
  });
});
