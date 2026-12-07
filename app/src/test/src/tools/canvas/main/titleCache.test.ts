import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { TitleCache } from '../../../../../tools/canvas/main/titleCache';

suite('Canvas link title cache', () => {
  test('expires cached missing titles after the negative TTL, never caches sync or async rejections, deduplicates concurrent reads, and uses LRU eviction', async () => {
    let clock = 0;
    const calls: string[] = [];
    let asyncAttempt = 0;
    let syncAttempt = 0;
    const deferred = Promise.withResolvers<string | undefined>();
    const cache = new TitleCache(
      (url) => {
        calls.push(url);
        if (url === 'https://example.com/sync-fail') {
          syncAttempt += 1;
          if (syncAttempt === 1) {
            throw new Error('sync boom');
          }
          return Promise.resolve('Sync Recovered');
        }
        if (url === 'https://example.com/flaky') {
          asyncAttempt += 1;
          return asyncAttempt === 1
            ? Promise.reject(new Error('offline'))
            : Promise.resolve('Recovered');
        }
        if (url === 'https://example.com/shared') {
          return deferred.promise;
        }
        if (url === 'https://example.com/missing') {
          return Promise.resolve(clock >= 60_000 ? 'Now Titled' : undefined);
        }
        return Promise.resolve(`Title ${url}`);
      },
      () => clock,
      2,
      2,
    );

    assert.strictEqual(
      await cache.read('https://example.com/sync-fail'),
      undefined,
    );
    assert.strictEqual(
      await cache.read('https://example.com/sync-fail'),
      'Sync Recovered',
    );

    assert.strictEqual(
      await cache.read('https://example.com/flaky'),
      undefined,
    );
    assert.strictEqual(
      await cache.read('https://example.com/flaky'),
      'Recovered',
    );

    const [firstShared, secondShared] = [
      cache.read('https://example.com/shared'),
      cache.read('https://example.com/shared'),
    ];
    deferred.resolve('Shared Title');
    assert.deepStrictEqual(await Promise.all([firstShared, secondShared]), [
      'Shared Title',
      'Shared Title',
    ]);
    assert.strictEqual(
      calls.filter((url) => url === 'https://example.com/shared').length,
      1,
    );

    assert.strictEqual(
      await cache.read('https://example.com/missing'),
      undefined,
    );
    assert.strictEqual(
      await cache.read('https://example.com/missing'),
      undefined,
    );
    assert.strictEqual(
      calls.filter((url) => url === 'https://example.com/missing').length,
      1,
    );
    clock = 60_000;
    assert.strictEqual(
      await cache.read('https://example.com/missing'),
      'Now Titled',
    );

    assert.strictEqual(
      await cache.read('https://example.com/one'),
      'Title https://example.com/one',
    );
    assert.strictEqual(
      await cache.read('https://example.com/missing'),
      'Now Titled',
    );
    assert.strictEqual(
      await cache.read('https://example.com/two'),
      'Title https://example.com/two',
    );
    assert.strictEqual(
      await cache.read('https://example.com/missing'),
      'Now Titled',
    );
    assert.strictEqual(
      calls.filter((url) => url === 'https://example.com/missing').length,
      2,
    );
    assert.strictEqual(
      await cache.read('https://example.com/one'),
      'Title https://example.com/one',
    );
    assert.strictEqual(
      calls.filter((url) => url === 'https://example.com/one').length,
      2,
    );
  });

  test('caps queued fetches at maxEntries so huge boards cannot queue unbounded background requests', async () => {
    const pending: (() => void)[] = [];
    const cache = new TitleCache(
      () =>
        new Promise((resolve) => {
          pending.push(() => resolve('ok'));
        }),
      Date.now,
      1,
      2,
    );
    const active = cache.read('https://example.com/0');
    const q1 = cache.read('https://example.com/1');
    const q2 = cache.read('https://example.com/2');
    const dropped = cache.read('https://example.com/3');
    assert.strictEqual(await dropped, undefined);
    while (pending.length > 0) {
      pending.shift()?.();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.deepStrictEqual(await Promise.all([active, q1, q2]), [
      'ok',
      'ok',
      'ok',
    ]);
  });
});
