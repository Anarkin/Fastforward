import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  answered,
  reachedOnTheWeb,
  type Reach,
} from '../../../../lib/main/webReach';

suite('Reaching the web', () => {
  test('takes a request for answered only by a success with a body to read, as a 204 or a 205 given a body threw in the main process and left the request hanging', () => {
    assert.deepStrictEqual(
      [200, 203, 206, 204, 205, 301, 404, 500].map(answered),
      [true, true, true, false, false, false, false, false],
    );
  });

  test('blocks special and transition IPv6 ranges including hex IPv4-mapped addresses', async () => {
    const fetched: string[] = [];
    for (const address of [
      '::1',
      '::127.0.0.1',
      '::ffff:7f00:1',
      '::ffff:10.0.0.1',
      '64:ff9b::127.0.0.1',
      '64:ff9b:1::1',
      'fec0::1',
      '2002:7f00:1::1',
      '2001::1',
      '100::1',
    ]) {
      const reach: Reach = {
        lookup: () => Promise.resolve([address]),
        fetchPage: (url) => {
          fetched.push(url);
          return Promise.resolve(new Response('ok'));
        },
      };
      assert.strictEqual(
        await reachedOnTheWeb(
          'https://example.com/',
          reach,
          AbortSignal.timeout(500),
        ),
        undefined,
        address,
      );
    }
    assert.deepStrictEqual(fetched, []);
  });

  test('aborts a hung DNS lookup when the signal fires, handles malformed redirect locations without throwing, and passes validated addresses to fetchPage', async () => {
    const stalled: Reach = {
      lookup: () => new Promise(() => undefined),
      fetchPage: () => Promise.resolve(new Response('ok')),
    };
    const started = performance.now();
    assert.strictEqual(
      await reachedOnTheWeb(
        'https://example.com/',
        stalled,
        AbortSignal.timeout(50),
      ),
      undefined,
    );
    assert.ok(performance.now() - started < 1000);

    const malformedRedirect: Reach = {
      lookup: () => Promise.resolve(['93.184.215.14']),
      fetchPage: () => Promise.resolve({ moved: 'http://[::1' }),
    };
    assert.strictEqual(
      await reachedOnTheWeb(
        'https://example.com/',
        malformedRedirect,
        AbortSignal.timeout(500),
      ),
      undefined,
    );

    const seen: (readonly string[] | undefined)[] = [];
    const pinned: Reach = {
      lookup: () => Promise.resolve(['93.184.215.14']),
      fetchPage: (_url, _signal, addresses) => {
        seen.push(addresses);
        return Promise.resolve(new Response('ok'));
      },
    };
    const response = await reachedOnTheWeb(
      'https://example.com/',
      pinned,
      AbortSignal.timeout(500),
    );
    assert.strictEqual(response?.status, 200);
    assert.deepStrictEqual(seen, [['93.184.215.14']]);
  });
});
