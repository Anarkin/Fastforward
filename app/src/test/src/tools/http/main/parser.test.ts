import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { parseHttpAtCursor } from '../../../../../tools/http/main/parser';

const fixtureFile = [
  '@baseUrl = https://httpbun.com',
  '@apiKey = ak_live_123',
  '',
  '### List items',
  'GET {{baseUrl}}/items',
  '    ?q=keyboard',
  '    &limit=10',
  'Accept: application/json',
  'X-Upstream: https://internal.local:8443/v1',
  '',
  '### Create order',
  '# @no-redirect',
  '# @timeout 2500',
  'POST {{baseUrl}}/orders HTTP/1.1',
  'Authorization: Bearer my-token',
  'Content-Type: application/json; charset=utf-8',
  '',
  '{',
  '  "sku": "FF-01"',
  '}',
  '',
  '### Form login',
  'POST {{baseUrl}}/login',
  'Authorization: Basic demo secret',
  'Content-Type: application/x-www-form-urlencoded',
  '',
  'username=emilys',
  '&role=admin',
  '',
  '### Upload multipart',
  'POST {{baseUrl}}/upload',
  'Content-Type: multipart/form-data; boundary=----Boundary123',
  '',
  '------Boundary123',
  'Content-Disposition: form-data; name="title"',
  '',
  'Report',
  '------Boundary123',
  'Content-Disposition: form-data; name="attachment"; filename="report.pdf"',
  'Content-Type: application/pdf',
  '',
  '< ./docs/report.pdf',
  '------Boundary123--',
  '',
  '### GraphQL native',
  'POST https://countries.trevorblades.com/graphql',
  'Content-Type: application/json',
  'X-REQUEST-TYPE: GraphQL',
  '',
  'query { countries { code } }',
  '',
  '### External payload with JetBrains scripts',
  '< {%',
  '  request.variables.set("nonce", "1");',
  '%}',
  'POST {{baseUrl}}/import',
  'Content-Type: application/json',
  '',
  '<@ ./payload.json',
  '',
  '>> ./out.json',
  '> {%',
  '  client.assert(response.status === 200);',
  '%}',
  '',
  '### Origin form and implicit GET',
  '/status/200 HTTP/1.1',
  'Host: httpbun.com',
  '',
  '### Inline curl',
  'curl -X PATCH "{{baseUrl}}/patch" \\',
  '  -H "Content-Type: application/json" \\',
  '  -d \'{"patched":true}\'',
].join('\n');

function offsetOf(text: string, needle: string): number {
  const index = text.indexOf(needle);
  assert.notStrictEqual(index, -1, `Missing ${needle}`);
  return index;
}

const bodyOf = (type: string, ...body: readonly string[]) =>
  parseHttpAtCursor(
    ['POST https://a.test', `Content-Type: ${type}`, '', ...body].join('\n'),
    0,
  )?.rawText;

suite('HTTP .http file parser at cursor', () => {
  test('returns undefined when cursor sits in preamble variables above the first request', () => {
    assert.strictEqual(
      parseHttpAtCursor(fixtureFile, offsetOf(fixtureFile, '@apiKey')),
      undefined,
    );
  });

  test('selects a block from its ### header line through trailing blank lines, collecting all @variables and multiline query params', () => {
    const onHeader = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, '### List items'),
    );
    assert.ok(onHeader);
    assert.strictEqual(onHeader.title, 'List items');
    assert.strictEqual(onHeader.method, 'GET');
    assert.strictEqual(onHeader.url, '{{baseUrl}}/items?q=keyboard&limit=10');
    assert.deepStrictEqual(
      onHeader.params.map(({ name, value }) => ({ name, value })),
      [
        { name: 'q', value: 'keyboard' },
        { name: 'limit', value: '10' },
      ],
    );
    assert.deepStrictEqual(
      onHeader.headers.map(({ name, value }) => ({ name, value })),
      [
        { name: 'Accept', value: 'application/json' },
        { name: 'X-Upstream', value: 'https://internal.local:8443/v1' },
      ],
    );
    assert.deepStrictEqual(
      onHeader.variables.map(({ name, value }) => ({ name, value })),
      [
        { name: 'baseUrl', value: 'https://httpbun.com' },
        { name: 'apiKey', value: 'ak_live_123' },
      ],
    );

    const onTrailingBlank = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, '### Create order') - 1,
    );
    assert.strictEqual(onTrailingBlank?.title, 'List items');
  });

  test('parses # @no-redirect, # @timeout, Bearer auth, HTTP/1.1 suffix, and JSON raw body', () => {
    const draft = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, '"sku": "FF-01"'),
    );
    assert.ok(draft);
    assert.strictEqual(draft.title, 'Create order');
    assert.strictEqual(draft.method, 'POST');
    assert.strictEqual(draft.url, '{{baseUrl}}/orders');
    assert.strictEqual(draft.options.followRedirects, false);
    assert.strictEqual(draft.options.timeoutMs, 2500);
    assert.deepStrictEqual(draft.auth, { kind: 'bearer', token: 'my-token' });
    assert.deepStrictEqual(
      draft.headers.map((h) => h.name),
      ['Content-Type'],
    );
    assert.strictEqual(draft.body.kind, 'raw');
    assert.strictEqual(draft.body.rawFormat, 'json');
    assert.strictEqual(draft.rawText, '{\n  "sku": "FF-01"\n}');
  });

  test('parses Basic shorthand auth and multiline x-www-form-urlencoded body', () => {
    const draft = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, 'username=emilys'),
    );
    assert.ok(draft);
    assert.deepStrictEqual(draft.auth, {
      kind: 'basic',
      username: 'demo',
      password: 'secret',
    });
    assert.strictEqual(draft.body.kind, 'urlencoded');
    assert.deepStrictEqual(
      draft.body.urlencoded.map(({ name, value }) => ({ name, value })),
      [
        { name: 'username', value: 'emilys' },
        { name: 'role', value: 'admin' },
      ],
    );
  });

  test('keeps variable-wrapped Basic {{basicBase64}} as a raw Authorization header so it is not double-encoded', () => {
    const text = [
      '@basicBase64 = ZGVtbzpzZWNyZXQ=',
      '### Pre-encoded',
      'GET https://httpbun.com/basic-auth/demo/secret',
      'Authorization: Basic {{basicBase64}}',
    ].join('\n');
    const draft = parseHttpAtCursor(text, offsetOf(text, 'GET'));
    assert.ok(draft);
    assert.deepStrictEqual(draft.auth, { kind: 'none' });
    assert.deepStrictEqual(
      draft.headers.map(({ name, value }) => ({ name, value })),
      [{ name: 'Authorization', value: 'Basic {{basicBase64}}' }],
    );
  });

  test('parses multipart/form-data boundaries and resolves < ./file part paths against baseFolder', () => {
    const base = path.resolve('/workspace/api');
    const draft = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, '### Upload multipart'),
      base,
    );
    assert.ok(draft);
    assert.strictEqual(draft.body.kind, 'multipart');
    assert.deepStrictEqual(
      draft.body.multipart.map(
        ({ name, kind, value, contentType, fileName }) => ({
          name,
          kind,
          value,
          contentType,
          fileName,
        }),
      ),
      [
        {
          name: 'title',
          kind: 'text',
          value: 'Report',
          contentType: '',
          fileName: undefined,
        },
        {
          name: 'attachment',
          kind: 'file',
          value: path.resolve(base, './docs/report.pdf'),
          contentType: 'application/pdf',
          fileName: 'report.pdf',
        },
      ],
    );
  });

  test('parses X-REQUEST-TYPE: GraphQL into graphql raw format and strips the pseudo-header', () => {
    const draft = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, 'X-REQUEST-TYPE: GraphQL'),
    );
    assert.ok(draft);
    assert.strictEqual(draft.body.kind, 'raw');
    assert.strictEqual(draft.body.rawFormat, 'graphql');
    assert.deepStrictEqual(
      draft.headers.map((h) => h.name),
      ['Content-Type'],
    );
    assert.strictEqual(draft.rawText, 'query { countries { code } }');
  });

  test('strips JetBrains pre/post scripts and >> output redirect, and records <@ external file body', () => {
    const base = path.resolve('/workspace/api');
    const draft = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, '<@ ./payload.json'),
      base,
    );
    assert.ok(draft);
    assert.strictEqual(draft.method, 'POST');
    assert.strictEqual(draft.url, '{{baseUrl}}/import');
    assert.strictEqual(draft.body.kind, 'raw');
    assert.strictEqual(
      draft.body.rawFile,
      path.resolve(base, './payload.json'),
    );
    assert.strictEqual(draft.body.rawFileVariables, true);
  });

  test('combines origin-form path with Host header and supports inline curl blocks', () => {
    const origin = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, '/status/200'),
    );
    assert.ok(origin);
    assert.strictEqual(origin.method, 'GET');
    assert.strictEqual(origin.url, 'https://httpbun.com/status/200');

    const curl = parseHttpAtCursor(
      fixtureFile,
      offsetOf(fixtureFile, 'curl -X PATCH'),
    );
    assert.ok(curl);
    assert.strictEqual(curl.method, 'PATCH');
    assert.strictEqual(curl.url, '{{baseUrl}}/patch');
    assert.strictEqual(curl.body.kind, 'raw');
    assert.strictEqual(curl.rawText, '{"patched":true}');
  });

  test('supports single-request files without any ### separator', () => {
    const single = 'GET https://httpbun.com/get\nAccept: application/json\n';
    const draft = parseHttpAtCursor(single, 0);
    assert.ok(draft);
    assert.strictEqual(draft.method, 'GET');
    assert.strictEqual(draft.url, 'https://httpbun.com/get');
  });

  test('strips trailing section-banner comments before the next ### while keeping inline Markdown headings inside a text body', () => {
    const text = [
      '### Section end GET',
      'GET https://httpbun.com/get',
      '',
      '# ====================================',
      '# NEXT SECTION BANNER',
      '# ====================================',
      '',
      '### Markdown body',
      'PUT https://httpbun.com/anything/notes',
      'Content-Type: text/plain',
      '',
      '# Daily Engineering Log',
      '- Bullet one',
      '',
      '# ====================================',
      '# TRAILING SECTION BANNER',
      '# ====================================',
      '',
      '### After',
      'GET https://httpbun.com/status/200',
    ].join('\n');

    const getDraft = parseHttpAtCursor(text, offsetOf(text, 'Section end GET'));
    assert.ok(getDraft);
    assert.strictEqual(getDraft.body.kind, 'none');
    assert.strictEqual(getDraft.rawText, '');

    const mdDraft = parseHttpAtCursor(text, offsetOf(text, 'Markdown body'));
    assert.ok(mdDraft);
    assert.strictEqual(mdDraft.body.kind, 'raw');
    assert.strictEqual(
      mdDraft.rawText,
      '# Daily Engineering Log\n- Bullet one',
    );
  });

  test('scopes @variables per block so later redefinitions do not bleed backward, supports space-bearing dynamic tokens, Basic passwords with spaces, and inline curl options/escapes', () => {
    const scoped = [
      '@env = dev',
      '### First',
      'GET https://{{env}}.example/items/{{$randomInt 1 100}} HTTP/1.1',
      'Authorization: Basic alice:my secret',
      '',
      '### Second',
      '@env = prod',
      'GET https://{{env}}.example/status',
      'Authorization: Basic {{ encoded }}',
    ].join('\n');

    const first = parseHttpAtCursor(scoped, offsetOf(scoped, '### First'));
    assert.ok(first);
    assert.strictEqual(
      first.variables.find((v) => v.name === 'env')?.value,
      'dev',
    );
    assert.strictEqual(
      first.url,
      'https://{{env}}.example/items/{{$randomInt 1 100}}',
    );
    assert.deepStrictEqual(first.auth, {
      kind: 'basic',
      username: 'alice',
      password: 'my secret',
    });

    const second = parseHttpAtCursor(scoped, offsetOf(scoped, '### Second'));
    assert.ok(second);
    assert.strictEqual(
      second.variables.find((v) => v.name === 'env')?.value,
      'prod',
    );
    assert.deepStrictEqual(second.auth, { kind: 'none' });
    assert.strictEqual(second.headers[0]?.value, 'Basic {{ encoded }}');

    const curlText = [
      '### Curl escapes and flags',
      'curl -XPOST -A "MyAgent/1" -b "sid=1" --header="Content-Type: application/json" \\',
      '  -d "{\\"msg\\":\\"line1\\nline2\\"}" \\',
      '  https://api.example/v1/echo',
      '# trailing comment after curl',
    ].join('\n');
    const curlDraft = parseHttpAtCursor(
      curlText,
      offsetOf(curlText, 'curl -XPOST'),
    );
    assert.ok(curlDraft);
    assert.strictEqual(curlDraft.method, 'POST');
    assert.strictEqual(curlDraft.url, 'https://api.example/v1/echo');
    assert.strictEqual(curlDraft.rawText, '{"msg":"line1\\nline2"}');
    assert.ok(
      curlDraft.headers.some(
        (h) => h.name === 'User-Agent' && h.value === 'MyAgent/1',
      ),
    );
    assert.ok(
      curlDraft.headers.some((h) => h.name === 'Cookie' && h.value === 'sid=1'),
    );

    const curlForm = parseHttpAtCursor(
      '### Form curl\ncurl -X POST https://api.example/login -H "Content-Type: application/x-www-form-urlencoded" -d "user=alice&role=admin"\n',
      5,
    );
    assert.ok(curlForm);
    assert.strictEqual(curlForm.body.kind, 'urlencoded');
    assert.deepStrictEqual(
      curlForm.body.urlencoded.map(({ name, value }) => ({ name, value })),
      [
        { name: 'user', value: 'alice' },
        { name: 'role', value: 'admin' },
      ],
    );

    const mpVarText = [
      '### Multipart templated file',
      'POST https://api.example/upload',
      'Content-Type: multipart/form-data; boundary=----B',
      '',
      '------B',
      'Content-Disposition: form-data; name="file"',
      '',
      '< ./{{file}}',
      '------B--',
    ].join('\n');
    const mpVar = parseHttpAtCursor(
      mpVarText,
      offsetOf(mpVarText, 'POST'),
      '/workspace',
    );
    assert.ok(mpVar);
    assert.strictEqual(mpVar.body.multipart[0]?.fileName, undefined);

    const dialectText = [
      '### Bodiless GET followed by @var',
      '# @name = Custom Equals Name',
      '# @timeout = 4s',
      'GET https://httpbun.com/get#frag',
      '  ?page=2',
      '',
      '@afterGet = https://after.example',
      '',
      '### Markdown single heading',
      'POST {{afterGet}}/notes',
      'Content-Type: text/markdown',
      '',
      '# Release Notes',
      '',
      '### Hyphenated charset file include',
      'POST {{afterGet}}/upload',
      'Content-Type: application/json',
      '',
      '<@utf-8 ./payload.json',
      '',
      '### Chrome DevTools curl with ANSI-C string, combined flags, -m, and -F',
      'curl -sSLk -m 5 https://api.example/upload \\',
      '  -F \'meta={"a":1};type=application/json\' \\',
      "  -F 'doc=@./docs/spec.pdf' \\",
      '  # inline comment inside curl',
      '',
      '### Curl -G appends data to query',
      "curl -sSG https://api.example/search --data-raw $'q=hello\\nworld'",
    ].join('\n');

    const eqDraft = parseHttpAtCursor(
      dialectText,
      offsetOf(dialectText, 'Bodiless GET'),
    );
    assert.ok(eqDraft);
    assert.strictEqual(eqDraft.options.timeoutMs, 4000);
    assert.strictEqual(eqDraft.url, 'https://httpbun.com/get?page=2#frag');
    assert.strictEqual(eqDraft.body.kind, 'none');

    const mdSingle = parseHttpAtCursor(
      dialectText,
      offsetOf(dialectText, 'Markdown single heading'),
    );
    assert.ok(mdSingle);
    assert.strictEqual(mdSingle.rawText, '# Release Notes');
    assert.strictEqual(
      mdSingle.variables.find((v) => v.name === 'afterGet')?.value,
      'https://after.example',
    );

    const utfInclude = parseHttpAtCursor(
      dialectText,
      offsetOf(dialectText, 'Hyphenated charset'),
      '/workspace',
    );
    assert.ok(utfInclude);
    assert.strictEqual(utfInclude.body.rawFileVariables, true);
    assert.strictEqual(
      utfInclude.body.rawFile,
      path.resolve('/workspace', './payload.json'),
    );

    const chromeCurl = parseHttpAtCursor(
      dialectText,
      offsetOf(dialectText, 'Chrome DevTools curl'),
      '/workspace',
    );
    assert.ok(chromeCurl);
    assert.strictEqual(chromeCurl.options.followRedirects, true);
    assert.strictEqual(chromeCurl.options.verifyTls, false);
    assert.strictEqual(chromeCurl.options.timeoutMs, 5000);
    assert.strictEqual(chromeCurl.body.kind, 'multipart');
    assert.strictEqual(chromeCurl.body.multipart.length, 2);
    assert.strictEqual(chromeCurl.body.multipart[1]?.kind, 'file');

    const getCurl = parseHttpAtCursor(
      dialectText,
      offsetOf(dialectText, 'Curl -G'),
    );
    assert.ok(getCurl);
    assert.strictEqual(getCurl.method, 'GET');
    assert.strictEqual(getCurl.body.kind, 'none');
    assert.strictEqual(getCurl.params[0]?.value, 'hello\nworld');
  });

  test('percent-encodes inline cURL --data-urlencode values without splitting on embedded &, =, or + while preserving templates', () => {
    const getText =
      'curl -G https://api.example/search --data-urlencode "filter=a=1&b={{v}}" --data-urlencode "phone=+15551234"\n';
    const getDraft = parseHttpAtCursor(getText, 0);
    assert.ok(getDraft);
    assert.strictEqual(getDraft.method, 'GET');
    assert.deepStrictEqual(
      getDraft.params.map(({ name, value }) => ({ name, value })),
      [
        { name: 'filter', value: 'a=1&b={{v}}' },
        { name: 'phone', value: '+15551234' },
      ],
    );

    const postText =
      'curl https://api.example/search --data-urlencode "filter=a=1&b=2" --data-urlencode "phone=+15551234"\n';
    const postDraft = parseHttpAtCursor(postText, 0);
    assert.ok(postDraft);
    assert.strictEqual(postDraft.body.kind, 'urlencoded');
    assert.deepStrictEqual(
      postDraft.body.urlencoded.map(({ name, value }) => ({ name, value })),
      [
        { name: 'filter', value: 'a=1&b=2' },
        { name: 'phone', value: '+15551234' },
      ],
    );
  });

  test('leaves fileName undefined for .http multipart < ./file parts when Content-Disposition omits filename', () => {
    const text = [
      'POST https://api.example/upload',
      'Content-Type: multipart/form-data; boundary=----B',
      '',
      '------B',
      'Content-Disposition: form-data; name="meta"',
      'Content-Type: application/json',
      '',
      '< ./meta.json',
      '------B--',
    ].join('\n');
    const draft = parseHttpAtCursor(text, 0, '/workspace');
    assert.ok(draft);
    assert.strictEqual(draft.body.kind, 'multipart');
    assert.strictEqual(draft.body.multipart[0]?.kind, 'file');
    assert.strictEqual(draft.body.multipart[0]?.fileName, undefined);
  });

  test('keeps value-only inline cURL --data-urlencode payloads raw with form content type instead of appending a trailing equals sign', () => {
    for (const [snippet, expectedBody] of [
      [
        'curl https://api.example/submit --data-urlencode "=hello world"\n',
        'hello%20world',
      ],
      [
        'curl https://api.example/submit --data-urlencode "=a&b=c"\n',
        'a%26b%3Dc',
      ],
      [
        'curl https://api.example/submit -H "Content-Type: application/x-www-form-urlencoded" --data-urlencode "=hello world"\n',
        'hello%20world',
      ],
    ] as const) {
      const draft = parseHttpAtCursor(snippet, 0);
      assert.ok(draft);
      assert.strictEqual(draft.body.kind, 'raw');
      assert.strictEqual(draft.rawText, expectedBody);
      assert.strictEqual(
        draft.headers.filter((h) => h.name.toLowerCase() === 'content-type')
          .length,
        1,
      );
      assert.strictEqual(
        draft.headers.find((h) => h.name.toLowerCase() === 'content-type')
          ?.value,
        'application/x-www-form-urlencoded',
      );
    }
  });

  test('marks templated inline cURL @ file uploads to infer filename after variable expansion while leaving < file parts without a filename', () => {
    const text = [
      '@avatarPath = ./fixtures/photo.png',
      '@metaPath = ./fixtures/meta.json',
      'curl -F "avatar=@{{avatarPath}}" -F "meta=<{{metaPath}}" https://api.example/upload',
    ].join('\n');
    const draft = parseHttpAtCursor(text, offsetOf(text, 'curl'), '/workspace');
    assert.ok(draft);
    assert.strictEqual(draft.body.kind, 'multipart');
    assert.strictEqual(draft.body.multipart[0]?.fileName, undefined);
    assert.strictEqual(draft.body.multipart[0]?.inferFileName, true);
    assert.strictEqual(draft.body.multipart[1]?.fileName, undefined);
    assert.strictEqual(draft.body.multipart[1]?.inferFileName, undefined);
  });

  const curl = (...lines: readonly string[]) => {
    const parsed = parseHttpAtCursor(
      ['### curl', ...lines].join('\n'),
      12,
      folder,
    );
    assert.ok(parsed, lines.join(' '));
    return parsed;
  };
  const folder = path.resolve('/work');

  test('sends the file inline cURL names after -d, as the text of its name was sent, but the text --data-raw gives as it is', () => {
    for (const flag of ['-d', '--data', '--data-ascii', '--data-binary']) {
      const { body, method, headers, rawText } = curl(
        `curl https://a.test -H 'Content-Type: application/json' ${flag} @body.json`,
      );
      assert.strictEqual(method, 'POST');
      assert.strictEqual(body.kind, 'raw');
      assert.strictEqual(body.rawFile, path.join(folder, 'body.json'));
      assert.strictEqual(rawText, '');
      assert.deepStrictEqual(
        headers.map(({ name, value }) => [name, value]),
        [['Content-Type', 'application/json']],
      );
    }
    assert.deepStrictEqual(
      curl('curl https://a.test -d @form.txt').headers.map(
        ({ value }) => value,
      ),
      ['application/x-www-form-urlencoded'],
    );
    const raw = curl("curl https://a.test --data-raw '@body.json'");
    assert.strictEqual(raw.body.rawFile, undefined);
    assert.strictEqual(raw.rawText, '@body.json');
  });

  test('takes --json of inline cURL for a JSON body with its headers', () => {
    const { method, body, rawText, headers } = curl(
      `curl --json '{"a":1}' https://a.test -H 'Accept: text/plain'`,
    );
    assert.deepStrictEqual(
      [method, body.kind, body.rawFormat, rawText],
      ['POST', 'raw', 'json', '{"a":1}'],
    );
    assert.deepStrictEqual(
      headers.map(({ name, value }) => [name, value]),
      [
        ['Accept', 'text/plain'],
        ['Content-Type', 'application/json'],
      ],
    );
  });

  test('takes no value of an option of inline cURL for its URL, and flags written together with one that takes a value', () => {
    for (const options of [
      '--retry 3',
      '--max-redirs 5',
      '--ciphers TLS_AES_128_GCM_SHA256',
      '--connect-to a:1:b:2',
      '-C 5',
      '-w "%{http_code}"',
    ]) {
      const { url, method } = curl(`curl ${options} https://a.test`);
      assert.deepStrictEqual([url, method], ['https://a.test', 'GET'], options);
    }
    const together = curl(`curl -skXPUT https://a.test -d 'x'`);
    assert.deepStrictEqual(
      [together.url, together.method, together.options.verifyTls],
      ['https://a.test', 'PUT', false],
    );
    assert.strictEqual(curl(`curl -sd'a b' https://a.test`).rawText, 'a b');
    assert.deepStrictEqual(
      curl('curl --oauth2-bearer tok https://a.test').auth,
      { kind: 'bearer', token: 'tok' },
    );
    assert.strictEqual(
      curl('curl -r 0-99 https://a.test').headers[0]?.value,
      'bytes=0-99',
    );
  });

  test('strips scripts JetBrains names by their file and responses it refers to, as they were sent in the body', () => {
    const text = [
      '### Scripted',
      '< ./pre.js',
      'POST https://a.test',
      'Content-Type: application/json',
      '',
      '{"a":1}',
      '',
      '> ./check.js',
      '',
      '<> 2024-01-01T000000.200.json',
      '',
      '### File',
      'POST https://a.test',
      '',
      '< ./body.json',
      '',
      '> ./check.js',
      '',
      '### Get',
      'GET https://a.test',
      '',
      '> ./check.js',
    ].join('\n');
    const at = (title: string) =>
      parseHttpAtCursor(text, text.indexOf(`### ${title}`) + 5, folder);
    const scripted = at('Scripted');
    assert.strictEqual(scripted?.method, 'POST');
    assert.strictEqual(scripted.rawText, '{"a":1}');
    assert.strictEqual(
      at('File')?.body.rawFile,
      path.join(folder, 'body.json'),
    );
    assert.strictEqual(at('Get')?.body.kind, 'none');
  });

  test('marks a file of a multipart part whose variables are to be filled in', () => {
    const parsed = parseHttpAtCursor(
      [
        'POST https://a.test',
        'Content-Type: multipart/form-data; boundary=b',
        '',
        '--b',
        'Content-Disposition: form-data; name="v"',
        '',
        '<@ ./a.json',
        '--b',
        'Content-Disposition: form-data; name="w"',
        '',
        '< ./a.json',
        '--b--',
      ].join('\n'),
      1,
      folder,
    );
    assert.deepStrictEqual(
      parsed?.body.multipart.map(({ fileVariables }) => fileVariables),
      [true, undefined],
    );
  });

  test('leaves the lines of a body that only look like a script or a response in it, a quote of a Markdown text and a comparison of SQL, as they were dropped from what was sent', () => {
    const markdown = ['Notes', '', '> first edit app.js', '', '> app.js'];
    assert.strictEqual(
      bodyOf('text/markdown', ...markdown),
      markdown.join('\n'),
    );
    const sql = ['select * from t where a', "<> 'b'", 'and c', '<> t.id'];
    assert.strictEqual(bodyOf('text/plain', ...sql), sql.join('\n'));
    assert.strictEqual(bodyOf('text/plain', 'a', '', '> ./check.js'), 'a');
  });

  test('finds a script to run before the request right under a comment or a variable too, and keeps a line like a variable in a Markdown body that starts with a quote', () => {
    for (const above of ['# @name foo', '// @no-redirect', '@a = 1']) {
      const found = parseHttpAtCursor(
        [above, '< ./pre.js', 'POST https://a.test', '', 'body'].join('\n'),
        0,
      );
      assert.deepStrictEqual(
        [found?.method, found?.rawText],
        ['POST', 'body'],
        above,
      );
    }
    const markdown = ['> app.ts', '@x = 1'];
    assert.strictEqual(
      bodyOf('text/markdown', ...markdown),
      markdown.join('\n'),
    );
  });
});
