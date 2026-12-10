import * as assert from 'node:assert';
import { Text } from '@codemirror/state';
import { suite, test } from 'vitest';
import {
  foundIn,
  keptCount,
  replacedText,
  type FindQuery,
} from '../../../../../components/editing/page/find';
import {
  plainSearch,
  type SearchOptions,
} from '../../../../../lib/shared/searchOptions';
import { matchesIn } from '../../../../../lib/shared/textMatches';

const query = (
  text: string,
  chosen: Partial<SearchOptions> = {},
): FindQuery => ({
  text,
  options: { ...plainSearch, ...chosen },
});

const doc = Text.of(['Let let LET', 'letter (a+b)']);

const places = (found: ReturnType<typeof foundIn>) =>
  found.found.map(({ from, to }) => doc.sliceString(from, to));

suite('Finding in the editor', () => {
  test('keeps the count it had while a newer one says the same, so the editor is not drawn again each time it scrolls or its colors come, and takes one that differs', () => {
    const had = { current: 2, matches: 5, capped: false, invalid: false };
    assert.strictEqual(keptCount(had, { ...had }), had);
    for (const change of [
      { current: 3 },
      { matches: 6 },
      { capped: true },
      { invalid: true },
    ]) {
      const next = { ...had, ...change };
      assert.strictEqual(keptCount(had, next), next);
    }
    const first = { ...had };
    assert.strictEqual(keptCount(undefined, first), first);
  });

  test('finds the text typed in any case, in its case once told to, as whole words only once told to', () => {
    assert.deepStrictEqual(places(foundIn(doc, query('let'))), [
      'Let',
      'let',
      'LET',
      'let',
    ]);
    assert.deepStrictEqual(
      places(foundIn(doc, query('let', { caseSensitive: true }))),
      ['let', 'let'],
    );
    assert.deepStrictEqual(
      places(foundIn(doc, query('let', { wholeWord: true }))),
      ['Let', 'let', 'LET'],
    );
  });

  test('finds text with characters of regular expressions as it is, and a regular expression once told to, saying one that is not valid', () => {
    assert.deepStrictEqual(places(foundIn(doc, query('(a+b)'))), ['(a+b)']);
    assert.deepStrictEqual(
      places(foundIn(doc, query('l\\w+r', { regex: true }))),
      ['letter'],
    );
    assert.strictEqual(foundIn(doc, query('(', { regex: true })).invalid, true);
    assert.strictEqual(foundIn(doc, query('')).invalid, false);
  });

  test('finds what the diff and the viewer find, a letter however it is composed and a sigma however it is spelt, line by line, and a regular expression across lines', () => {
    const lines = ['ΟΔΟΣ café', 'café οδος', 'end'];
    const text = Text.of(lines);
    for (const chosen of [{}, { caseSensitive: true }, { wholeWord: true }]) {
      for (const asked of ['οδος', 'ΟΔΟΣ', 'café', 'caf']) {
        const options = { ...plainSearch, ...chosen };
        let at = 0;
        const expected = lines.flatMap((line) => {
          const found = matchesIn(line, asked, options).map(
            ({ start, end }) => ({ from: at + start, to: at + end }),
          );
          at += line.length + 1;
          return found;
        });
        assert.deepStrictEqual(
          foundIn(text, query(asked, chosen)).found,
          expected,
          `${asked} with ${JSON.stringify(chosen)}`,
        );
      }
    }
    assert.deepStrictEqual(
      foundIn(text, query(String.raw`οδος\nend`, { regex: true })).found,
      [{ from: 16, to: 24 }],
    );
  });

  test('replaces a match with the text typed, and with the groups of a regular expression put in, matched where it was found in its line, so a lookahead, a lookbehind or a word boundary at its edge holds, as matching the found text alone put it back unchanged', () => {
    assert.strictEqual(
      replacedText('let', 0, query('let'), '$1 const'),
      '$1 const',
    );
    assert.strictEqual(
      replacedText(
        'x a+b',
        2,
        query(String.raw`(\w)\+(\w)`, { regex: true }),
        '$2-$1',
      ),
      'b-a',
    );
    assert.strictEqual(
      replacedText('foobar', 0, query('foo(?=bar)', { regex: true }), 'baz'),
      'baz',
    );
    assert.strictEqual(
      replacedText('xfoo', 1, query('(?<=x)foo', { regex: true }), 'baz'),
      'baz',
    );
    assert.strictEqual(
      replacedText(
        'a foo b',
        2,
        query(String.raw`\bfoo\b`, { regex: true }),
        '[$&]',
      ),
      '[foo]',
    );
  });
});
