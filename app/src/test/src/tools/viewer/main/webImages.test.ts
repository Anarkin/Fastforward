import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { PageFetch, Reach } from '../../../../../lib/main/webReach';
import {
  mostWebImageBytes,
  webImage,
} from '../../../../../tools/viewer/main/webImages';
import { webImageUrl } from '../../../../../tools/viewer/shared/webImages';

const publicAddress = '93.184.215.14';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

const served =
  (body: BodyInit | null, type = 'image/png', status = 200): PageFetch =>
  () =>
    Promise.resolve(
      new Response(body, { status, headers: { 'content-type': type } }),
    );

const reach = (
  fetchPage: PageFetch,
  addresses: Readonly<Record<string, readonly string[]>> = {},
): Reach => ({
  fetchPage,
  lookup: (host) => Promise.resolve(addresses[host] ?? [publicAddress]),
});

const asked = (address: string, tab = '1') =>
  new URL(webImageUrl(tab, address), 'app://app');

const movedBadge: PageFetch = (url, signal, addresses) =>
  url === 'https://example.com/badge.svg'
    ? Promise.resolve({ moved: 'https://img.example.org/badge.svg' })
    : served('<svg/>', 'image/svg+xml')(url, signal, addresses);

const allowAll = async () => true;

suite('Images of the web', () => {
  test('serves an image of the web a document shows, in the type the web gives it, as the badges of a README are', async () => {
    const response = await webImage(
      asked('https://example.com/badge.png'),
      reach(served(png)),
      allowAll,
    );
    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.headers.get('content-type'), 'image/png');
    assert.deepStrictEqual(new Uint8Array(await response.arrayBuffer()), png);
  });

  test('serves no image that is no image, failed, comes over plain http or from an address of the local network, or is asked for without an address', async () => {
    const fetched: string[] = [];
    const fetchPage =
      (inner: PageFetch): PageFetch =>
      (url, signal, addresses) => {
        fetched.push(url);
        return inner(url, signal, addresses);
      };
    for (const [address, how] of [
      ['https://example.com/page', served('<html>', 'text/html')],
      ['https://example.com/custom.img', served(png, 'image/x-custom')],
      ['https://example.com/gone.png', served(null, 'image/png', 404)],
      ['http://example.com/a.png', served(png)],
      ['https://inside.example/a.png', served(png)],
      ['', served(png)],
    ] as const) {
      const response = await webImage(
        asked(address),
        reach(fetchPage(how), { 'inside.example': ['192.168.1.1'] }),
        allowAll,
      );
      assert.strictEqual(response.status, 404, address);
    }
    assert.deepStrictEqual(fetched, [
      'https://example.com/page',
      'https://example.com/custom.img',
      'https://example.com/gone.png',
    ]);
    const other = await webImage(
      new URL('app://app/viewer-file?url=https://example.com/a.png'),
      reach(served(png)),
      allowAll,
    );
    assert.strictEqual(other.status, 404);
    const missingTab = await webImage(
      new URL('app://app/web-image?url=https://example.com/a.png'),
      reach(served(png)),
      allowAll,
    );
    assert.strictEqual(missingTab.status, 404);
    const disallowed = await webImage(
      asked('https://example.com/a.png'),
      reach(served(png)),
      async () => false,
    );
    assert.strictEqual(disallowed.status, 404);
  });

  test('serves no image larger than its most bytes, letting go of it as soon as it grows past them', async () => {
    let cancelled = false;
    const chunk = new Uint8Array(1024 * 1024);
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull: (controller) => {
        sent += chunk.length;
        controller.enqueue(chunk);
      },
      cancel: () => {
        cancelled = true;
      },
    });
    const response = await webImage(
      asked('https://example.com/huge.png'),
      reach(served(endless)),
      allowAll,
    );
    assert.strictEqual(response.status, 404);
    assert.ok(cancelled);
    assert.ok(sent <= mostWebImageBytes + 2 * chunk.length, String(sent));
  });

  test('serves no image whose server stalls once its time is up', async () => {
    const stalled = new ReadableStream<Uint8Array>({
      start: (controller) => controller.enqueue(png),
    });
    const response = await webImage(
      asked('https://example.com/slow.png'),
      {
        ...reach(served(stalled)),
        wait: 50,
      },
      allowAll,
    );
    assert.strictEqual(response.status, 404);
  });

  test('follows an image moved elsewhere on the web', async () => {
    const response = await webImage(
      asked('https://example.com/badge.svg'),
      reach(movedBadge),
      allowAll,
    );
    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.headers.get('content-type'), 'image/svg+xml');
    assert.strictEqual(await response.text(), '<svg/>');
  });
});
