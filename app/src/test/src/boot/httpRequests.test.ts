import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { sendHttpRequest } from '../../../boot/httpRequests';
import { isRecord } from '../../../lib/shared/objects';
import { strings } from '../../../lib/shared/strings';
import { SendFailure } from '../../../tools/http/main/sender';
import { removeFolder, tempFolder } from '../../helpers/tempFolders';

function parseRecord(raw: Buffer | string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(
    typeof raw === 'string' ? raw : raw.toString('utf8'),
  );
  assert.ok(isRecord(parsed));
  return parsed;
}

const defaultOptions = {
  followRedirects: true,
  verifyTls: true,
  timeoutMs: 10_000,
} as const;

suite('HTTP main-process request runner', () => {
  let folder: string;
  let serverA: http.Server;
  let serverB: http.Server;
  let portA = 0;
  let portB = 0;

  beforeAll(async () => {
    folder = tempFolder('http-requests');
    fs.mkdirSync(path.join(folder, 'allowed'), { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'allowed', 'payload.txt'),
      'hello-upload',
      'utf8',
    );
    fs.writeFileSync(
      path.join(folder, 'allowed', '..dots.txt'),
      'double-dot-name',
      'utf8',
    );
    fs.writeFileSync(
      path.join(folder, 'allowed', 'query.graphql'),
      'query { ping }\n\n{"id":7}',
      'utf8',
    );
    fs.writeFileSync(path.join(folder, 'secret.txt'), 'top-secret', 'utf8');

    serverB = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            method: req.method,
            url: req.url,
            headers: req.headers,
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      });
    });

    serverA = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const parsed = new URL(req.url ?? '/', 'http://127.0.0.1');
        if (parsed.pathname === '/cross-origin') {
          res.statusCode = 302;
          res.setHeader('Location', `http://127.0.0.1:${portB}/landed`);
          res.end('redirecting');
          return;
        }
        if (parsed.pathname === '/see-other') {
          res.statusCode = 303;
          res.setHeader('Location', `http://127.0.0.1:${portA}/echo`);
          res.end();
          return;
        }
        if (parsed.pathname === '/loop') {
          res.statusCode = 302;
          res.setHeader('Location', '/loop');
          res.end();
          return;
        }
        if (parsed.pathname === '/chained-encoding') {
          const inner = zlib.gzipSync(Buffer.from('{"chained":true}', 'utf8'));
          const outer = zlib.brotliCompressSync(inner);
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('Content-Encoding', 'gzip, br');
          res.end(outer);
          return;
        }
        if (parsed.pathname === '/upgrade') {
          res.writeHead(101, 'Switching Protocols', {
            Connection: 'Upgrade',
            Upgrade: 'websocket',
          });
          res.end();
          return;
        }
        if (parsed.pathname === '/echo') {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('X-Echo-Method', req.method ?? '');
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          res.end(
            JSON.stringify({
              method: req.method,
              url: req.url,
              headers: req.headers,
              body: Buffer.concat(chunks).toString('utf8'),
            }),
          );
          return;
        }
        res.statusCode = 404;
        res.end('not found');
      });
    });

    await new Promise<void>((resolve) =>
      serverB.listen(0, '127.0.0.1', () => resolve()),
    );
    await new Promise<void>((resolve) =>
      serverA.listen(0, '127.0.0.1', () => resolve()),
    );
    const addrA = serverA.address();
    const addrB = serverB.address();
    assert.ok(addrA !== null && typeof addrA === 'object');
    assert.ok(addrB !== null && typeof addrB === 'object');
    portA = addrA.port;
    portB = addrB.port;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => serverA.close(() => resolve()));
    await new Promise<void>((resolve) => serverB.close(() => resolve()));
    removeFolder(folder);
  });

  test('strips Authorization, Proxy-Authorization, Cookie, custom sensitiveHeaders, and Host across cross-origin redirects', async () => {
    const response = await sendHttpRequest({
      request: {
        method: 'GET',
        url: `http://127.0.0.1:${portA}/cross-origin`,
        headers: [
          { name: 'Authorization', value: 'Bearer top-secret' },
          { name: 'Proxy-Authorization', value: 'Basic abc' },
          { name: 'Cookie', value: 'sid=123' },
          { name: 'X-Api-Key', value: 'ak_secret' },
          { name: 'Host', value: `127.0.0.1:${portA}` },
          { name: 'X-Keep', value: 'yes' },
        ],
        sensitiveHeaders: ['x-api-key'],
        body: { kind: 'none' },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });

    assert.strictEqual(response.status, 200);
    assert.strictEqual(response.redirects.length, 1);
    assert.strictEqual(
      response.redirects[0]?.url,
      `http://127.0.0.1:${portB}/landed`,
    );
    const json = parseRecord(response.body);
    assert.ok(isRecord(json.headers));
    assert.strictEqual(json.headers.authorization, undefined);
    assert.strictEqual(json.headers['proxy-authorization'], undefined);
    assert.strictEqual(json.headers.cookie, undefined);
    assert.strictEqual(json.headers['x-api-key'], undefined);
    assert.strictEqual(json.headers.host, `127.0.0.1:${portB}`);
    assert.strictEqual(json.headers['x-keep'], 'yes');
  });

  test('preserves HEAD on 303 redirects and downgrades POST stripping content headers', async () => {
    const headRes = await sendHttpRequest({
      request: {
        method: 'HEAD',
        url: `http://127.0.0.1:${portA}/see-other`,
        headers: [],
        body: { kind: 'none' },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });
    const echoMethod = headRes.headers.find(
      (h) => h.name.toLowerCase() === 'x-echo-method',
    )?.value;
    assert.strictEqual(echoMethod, 'HEAD');

    const postRes = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/see-other`,
        headers: [
          { name: 'Content-Type', value: 'application/json' },
          { name: 'Content-Encoding', value: 'gzip' },
        ],
        body: { kind: 'bytes', bytes: Buffer.from('{"a":1}', 'utf8') },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });
    const json = parseRecord(postRes.body);
    assert.ok(isRecord(json.headers));
    assert.strictEqual(json.method, 'GET');
    assert.strictEqual(json.headers['content-type'], undefined);
    assert.strictEqual(json.headers['content-encoding'], undefined);
    assert.strictEqual(json.body, '');
  });

  test('enforces redirect limits, defaults localhost?query to http, rejects non-http URLs, and decodes chained gzip, br responses', async () => {
    await assert.rejects(
      sendHttpRequest({
        request: {
          method: 'GET',
          url: `http://127.0.0.1:${portA}/loop`,
          headers: [],
          body: { kind: 'none' },
          options: defaultOptions,
        },
        signal: new AbortController().signal,
      }),
      (err: unknown) =>
        err instanceof SendFailure && err.kind === 'tooManyRedirects',
    );

    for (const badUrl of [
      'file:///etc/passwd',
      'file:/etc/passwd',
      'mailto:user@example.com',
      'data:text/plain,hello',
      'javascript:alert(1)',
    ]) {
      await assert.rejects(
        sendHttpRequest({
          request: {
            method: 'GET',
            url: badUrl,
            headers: [],
            body: { kind: 'none' },
            options: defaultOptions,
          },
          signal: new AbortController().signal,
        }),
        (err: unknown) =>
          err instanceof SendFailure && err.kind === 'invalidUrl',
      );
    }

    const upgraded = await sendHttpRequest({
      request: {
        method: 'GET',
        url: `http://127.0.0.1:${portA}/upgrade`,
        headers: [
          { name: 'Connection', value: 'Upgrade' },
          { name: 'Upgrade', value: 'websocket' },
        ],
        body: { kind: 'none' },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });
    assert.strictEqual(upgraded.status, 101);

    const localQuery = await sendHttpRequest({
      request: {
        method: 'GET',
        url: `127.0.0.1:${portA}?from=root`,
        headers: [],
        body: { kind: 'none' },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });
    assert.strictEqual(localQuery.status, 404);

    const decoded = await sendHttpRequest({
      request: {
        method: 'GET',
        url: `http://127.0.0.1:${portA}/chained-encoding`,
        headers: [],
        body: { kind: 'none' },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });
    assert.strictEqual(decoded.body.toString('utf8'), '{"chained":true}');
  });

  test('enforces uploadPolicy for external files and multipart parts, wraps GraphQL external files, and sanitizes multipart CRLFs', async () => {
    const allowedDir = path.join(folder, 'allowed');
    const allowedFile = path.join(allowedDir, 'payload.txt');
    const graphqlFile = path.join(allowedDir, 'query.graphql');
    const secretFile = path.join(folder, 'secret.txt');

    await assert.rejects(
      sendHttpRequest({
        request: {
          method: 'POST',
          url: `http://127.0.0.1:${portA}/echo`,
          headers: [],
          body: { kind: 'file', path: secretFile, interpolate: false },
          options: defaultOptions,
        },
        signal: new AbortController().signal,
        uploadPolicy: { approvedFiles: new Set(), baseFolder: allowedDir },
      }),
      (err: unknown) =>
        err instanceof SendFailure && err.kind === 'fileNotAllowed',
    );

    await assert.rejects(
      sendHttpRequest({
        request: {
          method: 'POST',
          url: `http://127.0.0.1:${portA}/echo`,
          headers: [],
          body: {
            kind: 'file',
            path: '\\\\127.0.0.1\\untrusted-share\\leak.txt',
            interpolate: false,
          },
          options: defaultOptions,
        },
        signal: new AbortController().signal,
        uploadPolicy: { approvedFiles: new Set(), baseFolder: allowedDir },
      }),
      (err: unknown) =>
        err instanceof SendFailure && err.kind === 'fileNotAllowed',
    );

    const gqlRes = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/echo`,
        headers: [{ name: 'Content-Type', value: 'application/json' }],
        body: {
          kind: 'file',
          path: graphqlFile,
          interpolate: false,
          graphql: true,
        },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
      uploadPolicy: { approvedFiles: new Set(), baseFolder: allowedDir },
    });
    const gqlEcho = parseRecord(gqlRes.body);
    assert.ok(typeof gqlEcho.body === 'string');
    assert.deepStrictEqual(JSON.parse(gqlEcho.body), {
      query: 'query { ping }',
      variables: { id: 7 },
    });

    const mpRes = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/echo`,
        headers: [],
        body: {
          kind: 'multipart',
          parts: [
            {
              name: 'doc',
              kind: 'file',
              value: allowedFile,
              contentType: 'text/plain\r\nX-Injected: evil',
              fileName: 'good.txt\r\nEvil: 1',
            },
          ],
        },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
      uploadPolicy: { approvedFiles: new Set([allowedFile]) },
    });
    const mpEcho = parseRecord(mpRes.body);
    assert.ok(typeof mpEcho.body === 'string');
    assert.ok(mpEcho.body.includes('hello-upload'));
    assert.ok(!mpEcho.body.includes('\r\nX-Injected:'));
    assert.ok(!mpEcho.body.includes('\r\nEvil:'));

    const noFileNameRes = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/echo`,
        headers: [],
        body: {
          kind: 'multipart',
          parts: [
            {
              name: 'meta',
              kind: 'file',
              value: allowedFile,
              contentType: 'text/plain',
            },
          ],
        },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
      uploadPolicy: { approvedFiles: new Set([allowedFile]) },
    });
    const noFileNameEcho = parseRecord(noFileNameRes.body);
    assert.ok(typeof noFileNameEcho.body === 'string');
    assert.ok(
      noFileNameEcho.body.includes(
        'Content-Disposition: form-data; name="meta"\r\n',
      ),
    );
    assert.ok(!noFileNameEcho.body.includes('filename='));

    const dotsRes = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/echo`,
        headers: [],
        body: {
          kind: 'file',
          path: path.join(allowedDir, '..dots.txt'),
          interpolate: false,
        },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
      uploadPolicy: { approvedFiles: new Set(), baseFolder: allowedDir },
    });
    assert.strictEqual(parseRecord(dotsRes.body).body, 'double-dot-name');
  });

  test('follows a redirect to a name a server sends as plain UTF-8, as each byte of it was taken for a character', async () => {
    const asked: string[] = [];
    const server = http.createServer((req, res) => {
      asked.push(decodeURI(req.url ?? ''));
      if (req.url === '/start') {
        res.writeHead(302, {
          Location: Buffer.from('/é/ő?q=ű', 'utf8').toString('latin1'),
        });
      }
      res.end('done');
    });
    await new Promise<void>((resolve) =>
      server.listen(0, '127.0.0.1', resolve),
    );
    const address = server.address();
    assert.ok(typeof address === 'object' && address !== null);
    try {
      await sendHttpRequest({
        request: {
          method: 'GET',
          url: `http://127.0.0.1:${address.port}/start`,
          headers: [],
          body: { kind: 'none' },
          options: defaultOptions,
        },
        signal: new AbortController().signal,
      });
      assert.deepStrictEqual(asked, ['/start', '/é/ő?q=ű']);
    } finally {
      server.close();
    }
  });

  test('fills the variables in the file of a multipart part in where its <@ asks for it, as in that of a whole body', async () => {
    const file = path.join(folder, 'allowed', 'variables.txt');
    fs.writeFileSync(file, '{{who}}');
    const part = {
      name: 'v',
      kind: 'file' as const,
      value: file,
      contentType: 'text/plain',
    };
    const response = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/echo`,
        headers: [],
        body: {
          kind: 'multipart',
          parts: [
            { ...part, interpolate: true },
            { ...part, name: 'w' },
          ],
        },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
      interpolateFile: (text) => text.replace('{{who}}', 'me'),
      uploadPolicy: { approvedFiles: new Set([file]) },
    });
    const { body } = parseRecord(response.body);
    assert.ok(typeof body === 'string');
    assert.match(body, /name="v"[^]*\r\n\r\nme\r\n[^]*name="w"[^]*\{\{who\}\}/);
  });

  test('reports missing allowed files as ENOENT instead of fileNotAllowed while still refusing missing paths outside baseFolder', async () => {
    const allowedDir = path.join(folder, 'allowed');
    const missingAllowed = path.join(allowedDir, 'does-not-exist.json');
    const deletedApproved = path.join(folder, 'deleted-approved.txt');
    const missingOutside = path.join(folder, 'outside-missing.txt');

    for (const [filePath, policy] of [
      [
        missingAllowed,
        { approvedFiles: new Set<string>(), baseFolder: allowedDir },
      ],
      [deletedApproved, { approvedFiles: new Set([deletedApproved]) }],
    ] as const) {
      await assert.rejects(
        sendHttpRequest({
          request: {
            method: 'POST',
            url: `http://127.0.0.1:${portA}/echo`,
            headers: [],
            body: { kind: 'file', path: filePath, interpolate: false },
            options: defaultOptions,
          },
          signal: new AbortController().signal,
          uploadPolicy: policy,
        }),
        (err: unknown) =>
          err instanceof SendFailure &&
          err.kind === 'failed' &&
          err.message === strings.commander.gone,
      );
    }

    const outsideExisting = path.join(folder, 'outside-dir');
    fs.mkdirSync(outsideExisting, { recursive: true });
    const linkType = process.platform === 'win32' ? 'junction' : 'dir';
    const linkToExisting = path.join(allowedDir, 'escape-existing');
    const linkToMissing = path.join(allowedDir, 'escape-missing');
    fs.symlinkSync(outsideExisting, linkToExisting, linkType);
    fs.symlinkSync(
      path.join(folder, 'outside-does-not-exist'),
      linkToMissing,
      linkType,
    );

    for (const blockedPath of [
      missingOutside,
      path.join(linkToExisting, 'missing.txt'),
      linkToMissing,
      path.join(linkToMissing, 'file.txt'),
    ]) {
      await assert.rejects(
        sendHttpRequest({
          request: {
            method: 'POST',
            url: `http://127.0.0.1:${portA}/echo`,
            headers: [],
            body: { kind: 'file', path: blockedPath, interpolate: false },
            options: defaultOptions,
          },
          signal: new AbortController().signal,
          uploadPolicy: { approvedFiles: new Set(), baseFolder: allowedDir },
        }),
        (err: unknown) =>
          err instanceof SendFailure && err.kind === 'fileNotAllowed',
      );
    }
  });

  test('strips mixed-case sensitiveHeaders on cross-origin redirects and trims whitespace-only multipart file contentType', async () => {
    const redirected = await sendHttpRequest({
      request: {
        method: 'GET',
        url: `http://127.0.0.1:${portA}/cross-origin`,
        headers: [
          { name: 'X-Api-Key', value: 'secret-token' },
          { name: 'X-Keep', value: 'visible' },
        ],
        sensitiveHeaders: ['X-Api-Key'],
        body: { kind: 'none' },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
    });
    const landed = parseRecord(redirected.body);
    assert.ok(isRecord(landed.headers));
    assert.strictEqual(landed.headers['x-api-key'], undefined);
    assert.strictEqual(landed.headers['x-keep'], 'visible');

    const uploaded = path.join(folder, 'allowed', 'payload.txt');
    const multipart = await sendHttpRequest({
      request: {
        method: 'POST',
        url: `http://127.0.0.1:${portA}/echo`,
        headers: [],
        body: {
          kind: 'multipart',
          parts: [
            {
              kind: 'file',
              name: 'doc',
              value: uploaded,
              fileName: 'payload.txt',
              contentType: '   ',
            },
          ],
        },
        options: defaultOptions,
      },
      signal: new AbortController().signal,
      uploadPolicy: { approvedFiles: new Set([uploaded]) },
    });
    const echoed = parseRecord(multipart.body);
    assert.ok(typeof echoed.body === 'string');
    assert.ok(echoed.body.includes('Content-Type: text/plain\r\n'));
    assert.ok(!echoed.body.includes('Content-Type:    \r\n'));
  });
});
