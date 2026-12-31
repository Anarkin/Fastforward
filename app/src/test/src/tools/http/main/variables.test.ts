import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { isRecord } from '../../../../../lib/shared/objects';
import { parseHttpAtCursor } from '../../../../../tools/http/main/parser';
import {
  emptyRequestDraft,
  type KeyValueRow,
} from '../../../../../tools/http/shared/model';
import {
  resolveRequest,
  resolveText,
} from '../../../../../tools/http/main/variables';

const sampleVars: readonly KeyValueRow[] = [
  { id: '1', enabled: true, name: 'echoBase', value: 'https://httpbun.com' },
  { id: '2', enabled: true, name: 'apiVersion', value: 'v1' },
  {
    id: '3',
    enabled: true,
    name: 'echoApi',
    value: '{{echoBase}}/anything/{{apiVersion}}',
  },
  { id: '4', enabled: false, name: 'apiVersion', value: 'v99-disabled' },
  { id: '5', enabled: true, name: 'cycleA', value: '{{cycleB}}' },
  { id: '6', enabled: true, name: 'cycleB', value: '{{cycleA}}' },
];

suite('HTTP variable and dynamic token resolution', () => {
  test('expands nested @variables, skips disabled variables, and guards against cycles and unknown tokens', () => {
    assert.strictEqual(
      resolveText(
        '{{echoApi}}/orders?keep={{unknown}}&loop={{cycleA}}',
        sampleVars,
      ),
      'https://httpbun.com/anything/v1/orders?keep={{unknown}}&loop={{cycleA}}',
    );
  });

  test('evaluates VS / VS Code and JetBrains built-in dynamic variables deterministically', () => {
    const fixedNow = new Date('2026-12-10T15:00:00.000Z');
    const env = {
      now: fixedNow,
      random: () => 0.5,
      uuid: () => '12345678-1234-4123-8123-123456789abc',
    };
    assert.strictEqual(
      resolveText('{{$guid}} {{$uuid}}', [], env),
      '12345678-1234-4123-8123-123456789abc 12345678-1234-4123-8123-123456789abc',
    );
    const epochSeconds = Math.floor(fixedNow.getTime() / 1000);
    assert.strictEqual(
      resolveText('{{$timestamp}}', [], env),
      String(epochSeconds),
    );
    assert.strictEqual(
      resolveText('{{$timestamp -1 d}}', [], env),
      String(epochSeconds - 86_400),
    );
    assert.strictEqual(
      resolveText('{{$datetime iso8601}} | {{$isoTimestamp}}', [], env),
      '2026-12-10T15:00:00.000Z | 2026-12-10T15:00:00.000Z',
    );
    assert.strictEqual(
      resolveText('{{$datetime rfc1123}}', [], env),
      fixedNow.toUTCString(),
    );
    assert.match(
      resolveText('{{$localDatetime iso8601}}', [], env),
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:Z|[+-]\d{2}:\d{2})$/,
    );
    assert.strictEqual(resolveText('{{$randomInt 10 20}}', [], env), '15');
    assert.strictEqual(
      resolveText('{{$random.integer(100, 200)}}', [], env),
      '150',
    );
    const slug = resolveText('{{$random.alphabetic(10)}}', [], env);
    assert.strictEqual(slug.length, 10);
    assert.match(slug, /^[A-Za-z]{10}$/);
    assert.match(
      resolveText('{{$random.email}}', [], env),
      /^[a-z0-9]+@example\.com$/,
    );
  });

  test('resolves URL, headers, auth, and GraphQL raw body into a wire-ready request', () => {
    const resolved = resolveRequest({
      ...emptyRequestDraft(),
      method: 'POST',
      url: '{{echoApi}}/graphql',
      headers: [
        {
          id: 'h1',
          enabled: true,
          name: 'Content-Type',
          value: 'application/json',
        },
        { id: 'h2', enabled: false, name: 'X-Disabled', value: 'nope' },
      ],
      auth: { kind: 'bearer', token: '{{tokenVar}}' },
      body: {
        kind: 'raw',
        rawFormat: 'graphql',
        urlencoded: [],
        multipart: [],
      },
      rawText: [
        'query Country($code: ID!) {',
        '  country(code: $code) { name }',
        '}',
        '',
        '{',
        '  "code": "{{country}}"',
        '}',
      ].join('\n'),
      variables: [
        ...sampleVars,
        { id: '7', enabled: true, name: 'tokenVar', value: 'secret-jwt' },
        { id: '8', enabled: true, name: 'country', value: 'HU' },
      ],
    });

    assert.strictEqual(resolved.url, 'https://httpbun.com/anything/v1/graphql');
    assert.deepStrictEqual(resolved.headers, [
      { name: 'Content-Type', value: 'application/json' },
      { name: 'Authorization', value: 'Bearer secret-jwt' },
    ]);
    assert.strictEqual(resolved.body.kind, 'bytes');
    const parsed: unknown = JSON.parse(resolved.body.bytes.toString('utf8'));
    assert.ok(isRecord(parsed) && typeof parsed.query === 'string');
    assert.match(parsed.query, /query Country/);
    assert.deepStrictEqual(parsed.variables, { code: 'HU' });
  });

  test('applies Basic Auth and API Key in query or header without duplicating user headers', () => {
    const basic = resolveRequest({
      ...emptyRequestDraft(),
      url: 'https://httpbun.com/basic-auth',
      auth: { kind: 'basic', username: '{{u}}', password: '{{p}}' },
      variables: [
        { id: '1', enabled: true, name: 'u', value: 'demo' },
        { id: '2', enabled: true, name: 'p', value: 'secret' },
      ],
    });
    assert.deepStrictEqual(basic.headers, [
      {
        name: 'Authorization',
        value: `Basic ${Buffer.from('demo:secret', 'utf8').toString('base64')}`,
      },
    ]);

    const apiKeyQuery = resolveRequest({
      ...emptyRequestDraft(),
      url: 'https://httpbun.com/items?limit=5',
      auth: { kind: 'apiKey', in: 'query', key: 'api_key', value: 'ak_123' },
    });
    assert.strictEqual(
      apiKeyQuery.url,
      'https://httpbun.com/items?limit=5&api_key=ak_123',
    );
  });

  test('resolves variable-templated external file paths against baseFolder and preserves variable Host headers for localhost scheme detection', () => {
    const baseFolder = path.resolve('/workspace/http');
    const rawIncludeText = [
      '@file = payloads/order.json',
      '### Upload JSON',
      'POST https://httpbun.com/post',
      'Content-Type: application/json',
      '',
      '< ./{{file}}',
    ].join('\n');
    const parsedFile = parseHttpAtCursor(
      rawIncludeText,
      rawIncludeText.indexOf('POST'),
      baseFolder,
    );
    assert.ok(parsedFile !== undefined);
    const resolvedFile = resolveRequest(parsedFile);
    assert.deepStrictEqual(resolvedFile.body, {
      kind: 'file',
      path: path.resolve(baseFolder, './payloads/order.json'),
      interpolate: false,
    });

    const originText = [
      '@localHost = localhost:4000',
      '### Origin form with variable Host',
      'GET /v1/health HTTP/1.1',
      'Host: {{localHost}}',
    ].join('\n');
    const parsedOrigin = parseHttpAtCursor(
      originText,
      originText.indexOf('GET'),
      baseFolder,
    );
    assert.ok(parsedOrigin !== undefined);
    const resolvedOrigin = resolveRequest(parsedOrigin);
    assert.strictEqual(resolvedOrigin.url, 'localhost:4000/v1/health');
  });

  test('bounds exponential DAG variable expansion, guards huge datetime offsets, percent-encodes expanded query/form values, filters empty headers, and strips Content-Type for multipart', () => {
    const bombVars: KeyValueRow[] = [
      { id: '0', enabled: true, name: 'v0', value: 'xxxxxxxxxx' },
    ];
    for (let i = 1; i <= 25; i += 1) {
      bombVars.push({
        id: String(i),
        enabled: true,
        name: `v${i}`,
        value: `{{v${i - 1}}}{{v${i - 1}}}`,
      });
    }
    const expanded = resolveText('{{v25}}', bombVars);
    assert.ok(expanded.length <= 1_100_000);

    const largeBody = `${'a'.repeat(1_500_000)}: {{token}}`;
    const expandedLarge = resolveText(largeBody, [
      { id: 't', enabled: true, name: 'token', value: 'ok-123' },
    ]);
    assert.ok(expandedLarge.endsWith(': ok-123'));

    assert.strictEqual(
      resolveText('{{$datetime iso8601 9999999999999 y}}', []),
      '{{$datetime iso8601 9999999999999 y}}',
    );
    assert.strictEqual(
      resolveText('{{$timestamp 9999999999999 y}}', []),
      '{{$timestamp 9999999999999 y}}',
    );

    const encodedReq = resolveRequest({
      ...emptyRequestDraft(),
      method: 'POST',
      url: 'https://api.example/search?q={{q}}',
      headers: [
        { id: 'h1', enabled: true, name: '{{emptyName}}', value: 'x' },
        {
          id: 'h2',
          enabled: true,
          name: 'Content-Type',
          value: 'application/json',
        },
      ],
      auth: { kind: 'apiKey', in: 'query', key: 'k', value: '{{q}}' },
      body: {
        kind: 'multipart',
        urlencoded: [],
        multipart: [
          {
            id: 'm1',
            enabled: true,
            name: 'note',
            kind: 'text',
            value: 'ok',
            contentType: '',
          },
        ],
        rawFormat: 'json',
      },
      variables: [
        { id: '1', enabled: true, name: 'q', value: 'a&b=c#d' },
        { id: '2', enabled: true, name: 'emptyName', value: '   ' },
      ],
    });
    assert.strictEqual(
      encodedReq.url,
      'https://api.example/search?q=a%26b%3Dc%23d&k=a%26b%3Dc%23d',
    );
    assert.deepStrictEqual(encodedReq.headers, []);

    const formReq = resolveRequest({
      ...emptyRequestDraft(),
      method: 'POST',
      url: 'https://api.example/form',
      body: {
        kind: 'urlencoded',
        rawFormat: 'json',
        urlencoded: [{ id: 'u1', enabled: true, name: 'a', value: '{{val}}' }],
        multipart: [],
      },
      variables: [{ id: '1', enabled: true, name: 'val', value: 'x&y=z' }],
    });
    assert.strictEqual(formReq.body.kind, 'bytes');
    assert.strictEqual(formReq.body.bytes.toString('utf8'), 'a=x%26y%3Dz');

    const emptyRaw = resolveRequest({
      ...emptyRequestDraft(),
      method: 'POST',
      url: 'https://api.example/empty',
      body: {
        kind: 'raw',
        rawFormat: 'json',
        urlencoded: [],
        multipart: [],
      },
      rawText: '',
    });
    assert.deepStrictEqual(emptyRaw.body, { kind: 'none' });

    const chainVars: KeyValueRow[] = [
      { id: 'c0', enabled: true, name: 'leaf', value: 'x'.repeat(200_000) },
    ];
    for (let i = 1; i <= 8; i += 1) {
      chainVars.push({
        id: `c${i}`,
        enabled: true,
        name: `hop${i}`,
        value: i === 1 ? '{{leaf}}' : `{{hop${i - 1}}}`,
      });
    }
    assert.strictEqual(resolveText('{{hop8}}', chainVars).length, 200_000);

    assert.strictEqual(
      resolveText('{{$timestamp tomorrow}}', []),
      '{{$timestamp tomorrow}}',
    );
    assert.strictEqual(
      resolveText('{{$datetime bogusFormat}}', []),
      '{{$datetime bogusFormat}}',
    );
    assert.strictEqual(
      resolveText('{{$randomInt 0.5 0.6}}', []),
      '{{$randomInt 0.5 0.6}}',
    );

    const fragReq = resolveRequest({
      ...emptyRequestDraft(),
      url: '{{baseWithFrag}}?page=1',
      auth: {
        kind: 'apiKey',
        in: 'query',
        key: 'key',
        value: '{{missingToken}}',
      },
      variables: [
        {
          id: 'f1',
          enabled: true,
          name: 'baseWithFrag',
          value: 'https://example.com/docs#intro',
        },
      ],
    });
    assert.strictEqual(
      fragReq.url,
      'https://example.com/docs?page=1&key={{missingToken}}#intro',
    );
  });

  test('infers multipart filename from the expanded file path only when inferFileName is set', () => {
    const resolved = resolveRequest({
      ...emptyRequestDraft(),
      method: 'POST',
      url: 'https://api.example/upload',
      baseFolder: '/workspace',
      body: {
        kind: 'multipart',
        rawFormat: 'json',
        urlencoded: [],
        multipart: [
          {
            id: 'm1',
            enabled: true,
            name: 'avatar',
            kind: 'file',
            value: '{{avatarPath}}',
            contentType: '',
            inferFileName: true,
          },
          {
            id: 'm2',
            enabled: true,
            name: 'meta',
            kind: 'file',
            value: '{{metaPath}}',
            contentType: 'application/json',
          },
        ],
      },
      variables: [
        {
          id: 'v1',
          enabled: true,
          name: 'avatarPath',
          value: './fixtures/photo.png',
        },
        {
          id: 'v2',
          enabled: true,
          name: 'metaPath',
          value: './fixtures/meta.json',
        },
      ],
    });
    assert.strictEqual(resolved.body.kind, 'multipart');
    assert.strictEqual(resolved.body.parts[0]?.fileName, 'photo.png');
    assert.strictEqual(resolved.body.parts[1]?.fileName, undefined);
  });

  test('shares a single expansion budget across resolveRequest and ignores disabled urlencoded rows', () => {
    const big = '&'.repeat(65_000);
    const medium = '{{v0}}'.repeat(15);
    const resolved = resolveRequest({
      ...emptyRequestDraft(),
      url: `https://example.com/?q=${'{{v1}}'.repeat(40)}`,
      headers: [
        { id: 'h1', enabled: true, name: 'X-One', value: '{{v1}}' },
        { id: 'h2', enabled: true, name: 'X-Two', value: '{{v1}}' },
      ],
      body: {
        kind: 'urlencoded',
        rawFormat: 'text',
        urlencoded: [
          { id: 'u1', enabled: false, name: 'skip', value: '{{v1}}' },
          { id: 'u2', enabled: true, name: 'keep', value: '{{v1}}' },
        ],
        multipart: [],
      },
      variables: [
        { id: 'v0', enabled: true, name: 'v0', value: big },
        { id: 'v1', enabled: true, name: 'v1', value: medium },
      ],
    });
    const totalChars =
      resolved.url.length +
      resolved.headers.reduce((n, h) => n + h.name.length + h.value.length, 0) +
      (resolved.body.kind === 'bytes' ? resolved.body.bytes.length : 0);
    assert.ok(totalChars < 5_000_000, String(totalChars));

    let uuidCalls = 0;
    const urlencodedResolved = resolveRequest(
      {
        ...emptyRequestDraft(),
        url: 'https://example.com/form',
        body: {
          kind: 'urlencoded',
          rawFormat: 'text',
          urlencoded: [
            {
              id: 'u1',
              enabled: false,
              name: 'skip',
              value: '{{$uuid}}{{v1}}',
            },
            { id: 'u2', enabled: true, name: 'keep', value: '{{ok}}' },
          ],
          multipart: [],
        },
        variables: [
          { id: 'v0', enabled: true, name: 'v0', value: big },
          { id: 'v1', enabled: true, name: 'v1', value: medium },
          { id: 'ok', enabled: true, name: 'ok', value: 'yes' },
        ],
      },
      {
        uuid: () => {
          uuidCalls += 1;
          return 'id-1';
        },
      },
    );
    assert.strictEqual(uuidCalls, 0);
    assert.strictEqual(urlencodedResolved.body.kind, 'bytes');
    assert.strictEqual(
      urlencodedResolved.body.bytes.toString('utf8'),
      'keep=yes',
    );
  });
});
