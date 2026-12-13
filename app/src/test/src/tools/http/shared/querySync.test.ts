import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import type { KeyValueRow } from '../../../../../tools/http/shared/model';
import {
  paramsFromUrl,
  syncParamsFromUrl,
  urlFromParams,
} from '../../../../../tools/http/shared/querySync';

suite('HTTP URL and query parameter sync', () => {
  test('extracts query parameters while preserving {{variable}} placeholders and decoding percent-encoded values', () => {
    const rows = paramsFromUrl(
      '{{dummyBase}}/products/search?q=fast+phone&limit={{defaultLimit}}&city=Z%C3%BCrich&empty=#results',
    );
    assert.deepStrictEqual(
      rows.map(({ enabled, name, value }) => ({ enabled, name, value })),
      [
        { enabled: true, name: 'q', value: 'fast phone' },
        { enabled: true, name: 'limit', value: '{{defaultLimit}}' },
        { enabled: true, name: 'city', value: 'Zürich' },
        { enabled: true, name: 'empty', value: '' },
      ],
    );
  });

  test('rebuilds URL query string from enabled rows without encoding {{variables}} and keeps hash fragment', () => {
    const params: readonly KeyValueRow[] = [
      { id: '1', enabled: true, name: 'q', value: 'mechanical keyboard' },
      { id: '2', enabled: false, name: 'draft', value: 'ignored' },
      { id: '3', enabled: true, name: 'limit', value: '{{defaultLimit}}' },
      { id: '4', enabled: true, name: 'filter', value: 'price>=100&EUR' },
      { id: '5', enabled: true, name: '', value: '' },
    ];
    assert.strictEqual(
      urlFromParams('{{baseUrl}}/items?old=1#top', params),
      '{{baseUrl}}/items?q=mechanical%20keyboard&limit={{defaultLimit}}&filter=price%3E%3D100%26EUR#top',
    );
  });

  test('strips the query mark when all parameters are disabled or empty', () => {
    const params: readonly KeyValueRow[] = [
      { id: '1', enabled: false, name: 'q', value: 'phone' },
      { id: '2', enabled: true, name: '', value: '' },
    ];
    assert.strictEqual(
      urlFromParams('https://example.com/search?q=phone#section', params),
      'https://example.com/search#section',
    );
  });

  test('preserves disabled rows and stable row ids when the URL bar is edited', () => {
    const before: readonly KeyValueRow[] = [
      { id: 'row-a', enabled: true, name: 'q', value: 'phone' },
      {
        id: 'row-disabled',
        enabled: false,
        name: 'includeArchived',
        value: 'true',
      },
      { id: 'row-b', enabled: true, name: 'limit', value: '5' },
    ];
    const synced = syncParamsFromUrl(
      'https://example.com/search?q=laptop&limit=10&page=2',
      before,
    );
    assert.deepStrictEqual(synced, [
      { id: 'row-a', enabled: true, name: 'q', value: 'laptop' },
      {
        id: 'row-disabled',
        enabled: false,
        name: 'includeArchived',
        value: 'true',
      },
      { id: 'row-b', enabled: true, name: 'limit', value: '10' },
      { id: synced[3]?.id ?? '', enabled: true, name: 'page', value: '2' },
    ]);
    assert.notStrictEqual(synced[3]?.id, '');
  });

  test('ignores question marks and ampersands inside {{$prompt ...}} tokens', () => {
    const rows = paramsFromUrl(
      'https://example.com/api?env={{$prompt env Which? a&b}}&ok=1',
    );
    assert.deepStrictEqual(
      rows.map(({ name, value }) => ({ name, value })),
      [
        { name: 'env', value: '{{$prompt env Which? a&b}}' },
        { name: 'ok', value: '1' },
      ],
    );
  });

  test('gives rows ids no other load of a page gives, as the rows outlive the page and a file chosen for a new one took the place of another too', async () => {
    const { nextRowId: here } =
      await import('../../../../../tools/http/shared/querySync');
    vi.resetModules();
    const { nextRowId: reloaded } =
      await import('../../../../../tools/http/shared/querySync');
    const before = new Set(Array.from({ length: 50 }, () => here('row')));
    const after = Array.from({ length: 50 }, () => reloaded('row'));
    assert.strictEqual(new Set([...before, ...after]).size, 100);
  });
});
