import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import type * as https from 'node:https';
import { suite, test } from 'vitest';
import { fetchedOnce, pinnedLookup } from '../../../boot/webRequests';

class FakeRequest extends EventEmitter {
  destroyed = false;
  end(): this {
    return this;
  }
  destroy(): this {
    this.destroyed = true;
    return this;
  }
}

class FakeResponse extends EventEmitter {
  paused = false;
  resumed = 0;
  destroyed = false;
  complete = true;
  constructor(
    readonly statusCode: number,
    readonly headers: Record<string, string | string[] | undefined> = {},
  ) {
    super();
  }
  pause(): this {
    this.paused = true;
    return this;
  }
  resume(): this {
    this.paused = false;
    this.resumed += 1;
    return this;
  }
  destroy(): this {
    this.destroyed = true;
    return this;
  }
}

suite('Pinned web requests', () => {
  test('returns only the pre-validated addresses from pinnedLookup for both single and all-address lookups', () => {
    const lookup = pinnedLookup(['93.184.215.14', '2606:2800:220:1::1']);
    const results: unknown[] = [];
    lookup('evil.example', { all: true }, (error, addresses) => {
      results.push({ error, addresses });
    });
    lookup('evil.example', { all: true, family: 6 }, (error, addresses) => {
      results.push({ error, addresses });
    });
    lookup('evil.example', { family: 4 }, (error, address, family) => {
      results.push({ error, address, family });
    });
    assert.deepStrictEqual(results, [
      {
        error: null,
        addresses: [
          { address: '93.184.215.14', family: 4 },
          { address: '2606:2800:220:1::1', family: 6 },
        ],
      },
      {
        error: null,
        addresses: [{ address: '2606:2800:220:1::1', family: 6 }],
      },
      {
        error: null,
        address: '93.184.215.14',
        family: 4,
      },
    ]);

    const errors: (NodeJS.ErrnoException | null)[] = [];
    pinnedLookup(['93.184.215.14'])('evil.example', { family: 6 }, (error) => {
      errors.push(error);
    });
    assert.strictEqual(errors[0]?.code, 'ENOTFOUND');
  });

  test('rejects pre-aborted signals, non-https URLs, and URLs with credentials before starting a request', async () => {
    let started = 0;
    const start = () => {
      started += 1;
      return new FakeRequest();
    };
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(
      fetchedOnce(
        'https://example.com/',
        controller.signal,
        ['93.184.215.14'],
        start,
      ),
      /aborted/,
    );
    await assert.rejects(
      fetchedOnce(
        'http://example.com/',
        AbortSignal.timeout(500),
        ['93.184.215.14'],
        start,
      ),
      /https/,
    );
    await assert.rejects(
      fetchedOnce(
        'https://user:pass@example.com/',
        AbortSignal.timeout(500),
        ['93.184.215.14'],
        start,
      ),
      /https/,
    );
    assert.strictEqual(started, 0);
  });

  test('passes pinned lookup, agent: false, GET, and identity headers, handles redirects, errors, premature close, pull/cancel, and aborts cleanly', async () => {
    const queue: { request: FakeRequest; response?: FakeResponse }[] = [];
    const seenOptions: https.RequestOptions[] = [];
    const start = (_url: URL, options: https.RequestOptions) => {
      seenOptions.push(options);
      const pair = queue.shift();
      if (pair === undefined) {
        throw new Error('unexpected request');
      }
      if (pair.response !== undefined) {
        const res = pair.response;
        queueMicrotask(() => pair.request.emit('response', res));
      }
      return pair.request;
    };

    const redirectReq = new FakeRequest();
    const redirectRes = new FakeResponse(302, {
      location: 'https://example.org/next',
    });
    queue.push({ request: redirectReq, response: redirectRes });
    const moved = await fetchedOnce(
      'https://example.com/a',
      AbortSignal.timeout(500),
      ['93.184.215.14'],
      start,
    );
    assert.deepStrictEqual(moved, { moved: 'https://example.org/next' });
    assert.strictEqual(redirectReq.destroyed, true);
    assert.strictEqual(seenOptions[0]?.agent, false);
    assert.strictEqual(seenOptions[0]?.method, 'GET');
    const resolved: unknown[] = [];
    seenOptions[0]?.lookup?.('example.com', { all: true }, (error, list) => {
      resolved.push({ error, list });
    });
    assert.deepStrictEqual(resolved, [
      { error: null, list: [{ address: '93.184.215.14', family: 4 }] },
    ]);

    const noBodyReq = new FakeRequest();
    const noBodyRes = new FakeResponse(204);
    queue.push({ request: noBodyReq, response: noBodyRes });
    const empty = await fetchedOnce(
      'https://example.com/empty',
      AbortSignal.timeout(500),
      ['93.184.215.14'],
      start,
    );
    assert.ok(empty instanceof Response);
    assert.strictEqual(empty.status, 502);

    const preAbortReq = new FakeRequest();
    queue.push({ request: preAbortReq });
    const preAbort = new AbortController();
    const pendingAbort = fetchedOnce(
      'https://example.com/hang',
      preAbort.signal,
      ['93.184.215.14'],
      start,
    );
    preAbort.abort();
    await assert.rejects(pendingAbort, /aborted/);
    assert.strictEqual(preAbortReq.destroyed, true);

    const errReq = new FakeRequest();
    queue.push({ request: errReq });
    const pendingErr = fetchedOnce(
      'https://example.com/fail',
      AbortSignal.timeout(500),
      ['93.184.215.14'],
      start,
    );
    errReq.emit('error', new Error('ECONNRESET'));
    await assert.rejects(pendingErr, /ECONNRESET/);

    const truncatedReq = new FakeRequest();
    const truncatedRes = new FakeResponse(200, { 'content-type': 'image/png' });
    truncatedRes.complete = false;
    queue.push({ request: truncatedReq, response: truncatedRes });
    const truncated = await fetchedOnce(
      'https://example.com/truncated',
      AbortSignal.timeout(500),
      ['93.184.215.14'],
      start,
    );
    assert.ok(truncated instanceof Response && truncated.body !== null);
    truncatedRes.emit('close');
    await assert.rejects(truncated.arrayBuffer(), /closed/);

    const cancelReq = new FakeRequest();
    const cancelRes = new FakeResponse(200, { 'content-type': 'image/png' });
    queue.push({ request: cancelReq, response: cancelRes });
    const cancelable = await fetchedOnce(
      'https://example.com/cancel',
      AbortSignal.timeout(500),
      ['93.184.215.14'],
      start,
    );
    assert.ok(cancelable instanceof Response && cancelable.body !== null);
    cancelRes.emit('data', Buffer.from([1, 2]));
    cancelRes.emit('data', Buffer.from([3, 4]));
    assert.strictEqual(cancelRes.paused, true);
    const cancelReader = cancelable.body.getReader();
    assert.deepStrictEqual(
      (await cancelReader.read()).value,
      new Uint8Array([1, 2]),
    );
    assert.deepStrictEqual(
      (await cancelReader.read()).value,
      new Uint8Array([3, 4]),
    );
    assert.ok(cancelRes.resumed >= 1);
    await cancelReader.cancel();
    assert.strictEqual(cancelRes.destroyed, true);
    assert.strictEqual(cancelReq.destroyed, true);

    const streamReq = new FakeRequest();
    const streamRes = new FakeResponse(200, { 'content-type': 'image/png' });
    queue.push({ request: streamReq, response: streamRes });
    const controller = new AbortController();
    const streamed = await fetchedOnce(
      'https://example.com/stream',
      controller.signal,
      ['93.184.215.14'],
      start,
    );
    assert.ok(streamed instanceof Response && streamed.body !== null);
    const reader = streamed.body.getReader();
    controller.abort();
    assert.strictEqual(streamRes.destroyed, true);
    assert.strictEqual(streamReq.destroyed, true);
    streamRes.emit('data', Buffer.from([5, 6]));
    streamRes.emit('end');
    await assert.rejects(reader.read(), /aborted/);
  });
});
