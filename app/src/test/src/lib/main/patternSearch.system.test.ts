import * as assert from 'node:assert';
import * as path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { inThread, patternWorker } from '../../../../lib/main/patternSearch';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

let built = '';

beforeAll(async () => {
  built = tempFolder('pattern-worker');
  await build({
    entryPoints: {
      patternWorker: path.join(
        __dirname,
        '../../../../lib/main/patternWorker.ts',
      ),
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outdir: built,
    logLevel: 'silent',
  });
}, 60_000);

afterAll(() => {
  removeFolder(built);
});

const regex = { caseSensitive: false, wholeWord: false, regex: true };
const backtracking = String.raw`^(\w+\s?)+$`;
const startsWithT = String.raw`t\w+`;
const words = `${'word '.repeat(30)}!`;

suite('Searching by a regular expression in a worker thread', () => {
  test('finds and filters as this thread does once the worker is built next to it', async () => {
    const search = patternWorker(built);
    try {
      const texts = ['one Two three', 'none here', 'two'];
      const expected = [
        [
          { start: 4, end: 7 },
          { start: 8, end: 13 },
        ],
        [],
        [{ start: 0, end: 3 }],
      ];
      assert.deepStrictEqual(
        await inThread.ranges(texts, startsWithT, regex),
        expected,
      );
      assert.deepStrictEqual(
        await search.ranges(texts, startsWithT, regex),
        expected,
      );
      const fields = [
        ['Ann', 'fix the bug'],
        ['Bob', 'feature'],
      ];
      assert.deepStrictEqual(await search.matching(fields, 'b.g', regex), [
        true,
        false,
      ]);
    } finally {
      search.close();
    }
  });

  test('ends a pattern that backtracks past its time rather than holding the main thread for ever, saying it was too slow, and searches again after it', async () => {
    const search = patternWorker(built, 300);
    try {
      const started = Date.now();
      assert.strictEqual(
        await search.ranges([words], backtracking, regex),
        'slow',
      );
      assert.ok(Date.now() - started < 5000);
      assert.deepStrictEqual(await search.ranges(['abc'], 'b', regex), [
        [{ start: 1, end: 2 }],
      ]);
    } finally {
      search.close();
    }
  });

  test('finds and filters by plain words in this thread, as matching them never backtracks', async () => {
    const search = patternWorker(built, 0);
    try {
      const plain = { caseSensitive: false, wholeWord: false, regex: false };
      assert.deepStrictEqual(await search.ranges([words], 'word', plain), [
        Array.from({ length: 30 }, (_, index) => ({
          start: index * 5,
          end: index * 5 + 4,
        })),
      ]);
      assert.deepStrictEqual(
        await search.matching([['Ada'], ['Bob']], 'ada', plain),
        [true, false],
      );
    } finally {
      search.close();
    }
  });

  test('ends a search at once when it is stopped, as by the next query, and answers the next', async () => {
    const search = patternWorker(built, 60_000);
    try {
      const stopping = new AbortController();
      const slow = search.ranges([words], backtracking, regex, stopping.signal);
      const queued = search.matching([['abc']], 'b', regex);
      setTimeout(() => stopping.abort(), 100);
      assert.strictEqual(await slow, 'stopped');
      assert.deepStrictEqual(await queued, [true]);
    } finally {
      search.close();
    }
  });

  test('settles a queued search immediately when its AbortSignal aborts while another search is still running', async () => {
    const search = patternWorker(built, 60_000);
    try {
      const firstStop = new AbortController();
      const queuedStop = new AbortController();
      const running = search.ranges(
        [words],
        backtracking,
        regex,
        firstStop.signal,
      );
      let runningSettled = false;
      void running.then(() => {
        runningSettled = true;
      });
      const queued = search.ranges(['abc'], 'b', regex, queuedStop.signal);
      queuedStop.abort();
      assert.strictEqual(await queued, 'stopped');
      assert.strictEqual(runningSettled, false);
      firstStop.abort();
      assert.strictEqual(await running, 'stopped');
    } finally {
      search.close();
    }
  });

  test('respects match limits across texts, stops accepting work after close, and recovers from synchronous worker errors without deadlocking the queue', async () => {
    const search = patternWorker(built);
    try {
      const limited = await search.ranges(
        ['a'.repeat(500), 'a'.repeat(500)],
        '.',
        regex,
        undefined,
        5,
      );
      assert.ok(Array.isArray(limited));
      assert.deepStrictEqual(
        limited.map((row) => row.length),
        [5, 0],
      );

      const uncloneable = await search.ranges(
        [
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          (() => undefined) as unknown as string,
        ],
        'a',
        regex,
      );
      assert.strictEqual(uncloneable, 'stopped');
      assert.deepStrictEqual(await search.ranges(['abc'], 'b', regex), [
        [{ start: 1, end: 2 }],
      ]);
    } finally {
      search.close();
    }
    assert.strictEqual(await search.ranges(['abc'], 'b', regex), 'stopped');
    assert.strictEqual(
      await search.ranges(['abc'], 'b', {
        caseSensitive: false,
        wholeWord: false,
        regex: false,
      }),
      'stopped',
    );
  });
});
