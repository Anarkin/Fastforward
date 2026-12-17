import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainFilter } from '../../../../helpers/filters';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { inThread } from '../../../../../lib/main/patternSearch';
import {
  matchesCommit,
  parseSearchedCommit,
  searchCommits,
  SearchMatches,
  takeRecords,
} from '../../../../../tools/git/main/commitMatches';

suite('Commit search matching', () => {
  const commit = parseSearchedCommit(
    'aaa\0Ada Lovelace\0ada@example.com\0Test\0test@example.com\0Subject\n\nBody about ADA\n',
  );

  test('reads the hash, the author and committer with their emails, and the whole message', () => {
    assert.deepStrictEqual(commit, {
      hash: 'aaa',
      author: 'Ada Lovelace <ada@example.com>',
      committer: 'Test <test@example.com>',
      message: 'Subject\n\nBody about ADA\n',
    });
  });

  test('finds the text in any of them, ignoring case, emails and the description included', () => {
    assert.strictEqual(matchesCommit(commit, plainFilter('LOVELACE')), true);
    assert.strictEqual(matchesCommit(commit, plainFilter('TEST@')), true);
    assert.strictEqual(matchesCommit(commit, plainFilter('body')), true);
    assert.strictEqual(matchesCommit(commit, plainFilter('nothing')), false);
  });

  test('finds a commit by every word of the search, each in its author, committer or message, as every filter of the app does', () => {
    assert.strictEqual(
      matchesCommit(commit, plainFilter('body lovelace')),
      true,
    );
    assert.strictEqual(matchesCommit(commit, plainFilter('ADA subject')), true);
    assert.strictEqual(
      matchesCommit(commit, plainFilter('body nothing')),
      false,
    );
  });

  test('folds the text as every find of the page does, so a final sigma and letters composed or not match alike', () => {
    const greek = parseSearchedCommit(
      'bbb\0Ada\0ada@example.com\0Ada\0ada@example.com\0ΟΔΟΣ and élan\n',
    );
    assert.strictEqual(matchesCommit(greek, plainFilter('οδοσ')), true);
    assert.strictEqual(matchesCommit(greek, plainFilter('ÉLAN')), true);
  });
});

suite('Commit search stream', () => {
  test('cuts the commits by their fields, whatever their messages hold, keeping the unfinished one', () => {
    assert.deepStrictEqual(
      takeRecords(
        'aaa\0A\0a@x\0B\0b@x\0One\x1eline\n\0bbb\0A\0a@x\0B\0b@x\0Two\n\0ccc\0A',
      ),
      {
        records: [
          'aaa\0A\0a@x\0B\0b@x\0One\x1eline\n',
          'bbb\0A\0a@x\0B\0b@x\0Two\n',
        ],
        rest: 'ccc\0A',
      },
    );
  });

  test('takes the commits that match from the one walk of the history, settling at one past the limit without waiting for the rest', () => {
    const matches = new SearchMatches('ada', plainSearch, 2);
    assert.strictEqual(
      matches.add('aaa\0Ada\0a@x\0B\0b@x\0About ada'),
      undefined,
    );
    assert.strictEqual(matches.add('bbb\0B\0b@x\0B\0b@x\0Nothing'), undefined);
    assert.strictEqual(matches.add('ccc\0B\0b@x\0Ada\0a@x\0'), undefined);
    assert.deepStrictEqual(matches.add('ddd\0B\0b@x\0B\0b@x\0ADA'), {
      found: ['aaa', 'ccc'],
      capped: true,
    });
  });

  test('stops at 50 matches unless told another limit, as each search walks every commit', () => {
    const matches = new SearchMatches('ada', plainSearch);
    for (let i = 0; i < 50; i++) {
      assert.strictEqual(matches.add(`h${i}\0Ada\0a@x\0B\0b@x\0`), undefined);
    }
    assert.strictEqual(matches.add('last\0Ada\0a@x\0B\0b@x\0')?.capped, true);
  });

  test('ends after the last commit, with every match in any letters', () => {
    const matches = new SearchMatches('ada', plainSearch, 5);
    matches.add('aaa\0Ada\0a@x\0B\0b@x\0');
    matches.add('bbb\0B\0b@x\0B\0b@x\0Nothing');
    assert.deepStrictEqual(matches.end(), {
      found: ['aaa'],
      capped: false,
    });
    const whole = new SearchMatches('ÉLAN', plainSearch, 5);
    whole.add('aaa\0B\0b@x\0B\0b@x\0élan');
    assert.deepStrictEqual(whole.end(), {
      found: ['aaa'],
      capped: false,
    });
  });

  test('checks the commits by a regular expression through the pattern search it is given, a batch at a time in the order git gives them, settling at the limit, and as too slow once a batch takes the pattern too long', async () => {
    const regex = { caseSensitive: false, wholeWord: false, regex: true };
    const asked: (readonly string[])[][] = [];
    const matches = new SearchMatches('a.a', regex, 2, new Set(['eee']), {
      ...inThread,
      matching: (fields, query, options, signal) => {
        asked.push(fields.map((each) => [...each]));
        return inThread.matching(fields, query, options, signal);
      },
    });

    assert.strictEqual(
      await matches.addAll([
        'aaa\0Ada\0a@x\0B\0b@x\0One',
        'bbb\0B\0b@x\0B\0b@x\0Nothing',
        'eee\0Ada\0a@x\0B\0b@x\0Hidden',
      ]),
      undefined,
    );
    assert.deepStrictEqual(
      await matches.addAll([
        'ccc\0B\0b@x\0B\0b@x\0About ada',
        'ddd\0ADA\0a@x\0B\0b@x\0',
      ]),
      { found: ['aaa', 'ccc'], capped: true },
    );
    assert.deepStrictEqual(asked, [
      [
        ['Ada <a@x>', 'B <b@x>', 'One'],
        ['B <b@x>', 'B <b@x>', 'Nothing'],
      ],
      [
        ['B <b@x>', 'B <b@x>', 'About ada'],
        ['ADA <a@x>', 'B <b@x>', ''],
      ],
    ]);
    const slow = new SearchMatches('a.a', regex, 2, new Set(), {
      ...inThread,
      matching: () => Promise.resolve('slow'),
    });
    assert.strictEqual(
      await slow.addAll(['aaa\0Ada\0a@x\0B\0b@x\0One']),
      'slow',
    );
  });

  test('rejects blank and whitespace-only queries without matching every commit or spawning git', async () => {
    for (const blank of ['', '   \t  ']) {
      const matches = new SearchMatches(blank, plainSearch, 10);
      assert.strictEqual(matches.add('aaa\0Ada\0a@x\0B\0b@x\0One'), undefined);
      assert.deepStrictEqual(matches.end(), { found: [], capped: false });
      assert.deepStrictEqual(
        await matches.addAll(['aaa\0Ada\0a@x\0B\0b@x\0One']),
        { found: [], capped: false },
      );
      assert.deepStrictEqual(
        await searchCommits(
          'nonexistent-git',
          process.cwd(),
          blank,
          plainSearch,
          false,
        ),
        { commits: [], capped: false },
      );
    }
  });
});
