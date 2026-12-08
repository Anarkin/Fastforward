import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  plainSearch,
  type SearchOptions,
} from '../../../../../lib/shared/searchOptions';
import { flatRowOf, rowsOf } from '../../../../../tools/commander/page/listing';
import { keysMatching } from '../../../../../tools/commander/page/markPattern';
import { entry, folder } from './listingFixtures';

const rows = [
  ...rowsOf(
    [
      entry('photo.jpg'),
      entry('Photo.JPG'),
      entry('photo.jpeg'),
      entry('a.png'),
      entry('ab.png'),
      entry('notes.txt'),
      folder('album.jpg'),
      folder('docs'),
    ],
    true,
    true,
    { column: 'name', descending: false, groupByColor: false },
  ),
  flatRowOf(entry('c.jpg'), 'sub\\'),
];

const matching = (query: string, options: SearchOptions = plainSearch) =>
  keysMatching(rows, { query, options });

suite('Marking the rows of a side by a search', () => {
  test('matches file and folder names by the shared filter rules, including case, whole-word and regex toggles, and never marks the parent folder', () => {
    assert.deepStrictEqual(matching('.jpg'), [
      'album.jpg',
      'Photo.JPG',
      'photo.jpg',
      'sub\\c.jpg',
    ]);
    assert.deepStrictEqual(
      matching('.jpg', { ...plainSearch, caseSensitive: true }),
      ['album.jpg', 'photo.jpg', 'sub\\c.jpg'],
    );
    assert.deepStrictEqual(matching('photo .jpg'), ['Photo.JPG', 'photo.jpg']);
    assert.deepStrictEqual(matching('a', { ...plainSearch, wholeWord: true }), [
      'a.png',
    ]);
    assert.deepStrictEqual(
      matching('^a.*\\.png$', { ...plainSearch, regex: true }),
      ['a.png', 'ab.png'],
    );
    assert.deepStrictEqual(matching(''), []);
    assert.deepStrictEqual(matching('   '), []);
    assert.strictEqual(
      matching('.*', { ...plainSearch, regex: true }).includes('..'),
      false,
    );
  });
});
