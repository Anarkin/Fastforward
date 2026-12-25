import type * as http from 'node:http';
import type * as https from 'node:https';
import type * as zlib from 'node:zlib';
import { reasonOf } from '../lib/main/reasons';
import { brand } from '../lib/shared/brand';
import { maxTimeoutMs, type Method } from '../tools/http/shared/model';
import type {
  RedirectHop,
  ResponseHeader,
} from '../tools/http/shared/protocol';
import {
  SendFailure,
  type SendInput,
  type SentResponse,
} from '../tools/http/main/sender';
import type { ResolvedHeader } from '../tools/http/main/variables';
import { materializeBody } from './httpPayloads';

const maxResponseBytes = 32 * 1024 * 1024;
const maxRedirectHops = 10;
const maxEncodingLayers = 5;

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

function isHostPortStart(value: string): boolean {
  const match = /^[a-z0-9.-]+:(\d{1,5})(?:\/|\?|#|$)/i.exec(value);
  if (match === null) {
    return false;
  }
  const port = Number(match[1]);
  return port >= 1 && port <= 65_535;
}

function normalizeInputUrl(raw: string): URL {
  const trimmed = raw.trim();
  if (trimmed === '') {
    throw new SendFailure('invalidUrl', raw);
  }
  const hasExplicitScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed);
  if (
    !hasExplicitScheme &&
    /^[a-z][a-z0-9+.-]*:/i.test(trimmed) &&
    !isHostPortStart(trimmed)
  ) {
    throw new SendFailure('invalidUrl', raw);
  }
  const withScheme = hasExplicitScheme
    ? trimmed
    : /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::\d+)?(?:\/|\?|#|$)/i.test(
          trimmed,
        )
      ? `http://${trimmed}`
      : `https://${trimmed}`;
  const parsed = URL.parse(withScheme);
  if (
    parsed === null ||
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:')
  ) {
    throw new SendFailure('invalidUrl', raw);
  }
  return parsed;
}

function buildOutgoingHeaders(
  headers: readonly ResolvedHeader[],
  method: Method,
  payload: Buffer | undefined,
): http.OutgoingHttpHeaders {
  const map = new Map<
    string,
    { readonly name: string; readonly values: string[] }
  >();
  for (const header of headers) {
    const key = header.name.toLowerCase();
    const existing = map.get(key);
    if (existing !== undefined) {
      existing.values.push(header.value);
    } else {
      map.set(key, { name: header.name, values: [header.value] });
    }
  }
  if (!map.has('user-agent')) {
    map.set('user-agent', { name: 'User-Agent', values: [brand.name] });
  }
  if (!map.has('accept')) {
    map.set('accept', { name: 'Accept', values: ['*/*'] });
  }
  if (!map.has('accept-encoding')) {
    map.set('accept-encoding', {
      name: 'Accept-Encoding',
      values: ['gzip, deflate, br'],
    });
  }
  if (!map.has('content-length') && !map.has('transfer-encoding')) {
    if (payload !== undefined) {
      map.set('content-length', {
        name: 'Content-Length',
        values: [String(payload.length)],
      });
    } else if (method === 'POST' || method === 'PUT' || method === 'PATCH') {
      map.set('content-length', { name: 'Content-Length', values: ['0'] });
    }
  }
  const entries: [string, string | string[] | undefined][] = [];
  for (const [key, { name, values }] of map) {
    if (key !== '__proto__') {
      entries.push([name, values.length === 1 ? values[0] : values]);
    }
  }
  return Object.fromEntries(entries);
}

function parseRawResponseHeaders(
  rawHeaders: readonly string[],
): ResponseHeader[] {
  const list: ResponseHeader[] = [];
  for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
    const name = rawHeaders[i];
    const value = rawHeaders[i + 1];
    if (name !== undefined && value !== undefined) {
      list.push({ name, value });
    }
  }
  return list;
}

function runBoundedTransform(
  raw: Buffer,
  stream: zlib.Gunzip | zlib.BrotliDecompress | zlib.Inflate | zlib.InflateRaw,
  wireTruncated: boolean,
  abortSignal: AbortSignal,
  failureReason: () => 'cancelled' | 'timedOut',
): Promise<{ readonly body: Buffer; readonly truncated: boolean }> {
  if (abortSignal.aborted) {
    stream.destroy();
    const kind = failureReason();
    return Promise.reject(new SendFailure(kind, kind));
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    let truncated = false;
    let settled = false;

    const cleanup = () => {
      abortSignal.removeEventListener('abort', onAbort);
    };

    const finishOk = () => {
      if (!settled) {
        settled = true;
        cleanup();
        resolve({ body: Buffer.concat(chunks, total), truncated });
      }
    };
    const finishErr = (err: unknown) => {
      if (!settled) {
        settled = true;
        cleanup();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    };
    const onAbort = () => {
      const kind = failureReason();
      finishErr(new SendFailure(kind, kind));
      stream.destroy();
    };

    abortSignal.addEventListener('abort', onAbort, { once: true });

    stream.on('data', (chunk: Buffer) => {
      if (settled) {
        return;
      }
      const remaining = maxResponseBytes - total;
      if (chunk.length > remaining) {
        if (remaining > 0) {
          chunks.push(chunk.subarray(0, remaining));
          total += remaining;
        }
        truncated = true;
        finishOk();
        stream.destroy();
        return;
      }
      chunks.push(chunk);
      total += chunk.length;
    });
    stream.on('end', finishOk);
    stream.on('error', (err) => {
      if (truncated || (wireTruncated && total > 0)) {
        truncated = true;
        finishOk();
      } else {
        finishErr(err);
      }
    });
    stream.on('close', () => {
      if (truncated) {
        finishOk();
      } else {
        finishErr(new Error('Stream closed before finishing'));
      }
    });
    stream.end(raw);
  });
}

async function decodeResponseBytes(
  raw: Buffer,
  contentEncoding: string | undefined,
  wireTruncated: boolean,
  abortSignal: AbortSignal,
  failureReason: () => 'cancelled' | 'timedOut',
): Promise<{ readonly body: Buffer; readonly truncated: boolean }> {
  if (raw.length === 0 || contentEncoding === undefined) {
    return { body: raw, truncated: false };
  }
  const layers = contentEncoding
    .split(',')
    .map((part) => part.trim().toLowerCase())
    .filter((part) => part !== '' && part !== 'identity');
  if (layers.length === 0 || layers.length > maxEncodingLayers) {
    return { body: raw, truncated: false };
  }

  const zlibModule = await import('node:zlib');
  let current = raw;
  let truncated = false;
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const enc = layers[i];
    const layerTruncated = wireTruncated || truncated;
    try {
      let decoded: { readonly body: Buffer; readonly truncated: boolean };
      if (enc === 'gzip' || enc === 'x-gzip') {
        decoded = await runBoundedTransform(
          current,
          zlibModule.createGunzip(),
          layerTruncated,
          abortSignal,
          failureReason,
        );
      } else if (enc === 'br') {
        decoded = await runBoundedTransform(
          current,
          zlibModule.createBrotliDecompress(),
          layerTruncated,
          abortSignal,
          failureReason,
        );
      } else if (enc === 'deflate') {
        decoded = await runBoundedTransform(
          current,
          zlibModule.createInflate(),
          layerTruncated,
          abortSignal,
          failureReason,
        ).catch((err) => {
          if (err instanceof SendFailure) {
            throw err;
          }
          return runBoundedTransform(
            current,
            zlibModule.createInflateRaw(),
            layerTruncated,
            abortSignal,
            failureReason,
          );
        });
      } else {
        break;
      }
      current = decoded.body;
      truncated = truncated || decoded.truncated;
    } catch (err) {
      if (err instanceof SendFailure) {
        throw err;
      }
      return { body: current, truncated };
    }
  }
  return { body: current, truncated };
}

type HopOutcome =
  | {
      readonly kind: 'redirect';
      readonly status: number;
      readonly location: string;
    }
  | {
      readonly kind: 'final';
      readonly status: number;
      readonly statusText: string;
      readonly headers: readonly ResponseHeader[];
      readonly contentEncoding: string | undefined;
      readonly rawBody: Buffer;
      readonly truncated: boolean;
    };

function sentText(header: string): string {
  const text = Buffer.from(header, 'latin1').toString('utf8');
  return text.includes('\uFFFD') ? header : text;
}

async function executeSingleHop(
  target: URL,
  method: Method,
  headers: http.OutgoingHttpHeaders,
  payload: Buffer | undefined,
  followRedirects: boolean,
  verifyTls: boolean,
  abortSignal: AbortSignal,
  failureReason: () => 'cancelled' | 'timedOut',
): Promise<HopOutcome> {
  if (abortSignal.aborted) {
    const kind = failureReason();
    throw new SendFailure(kind, kind);
  }
  const isHttps = target.protocol === 'https:';
  const startRequest: (
    url: URL,
    options: https.RequestOptions,
  ) => http.ClientRequest = isHttps
    ? (
        (https) => (url, options) =>
          https.request(url, options)
      )(await import('node:https'))
    : (
        (http) => (url, options) =>
          http.request(url, options)
      )(await import('node:http'));
  if (abortSignal.aborted) {
    const kind = failureReason();
    throw new SendFailure(kind, kind);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    const requestOptions: https.RequestOptions = {
      method,
      headers,
      agent: false,
      ...(isHttps && { rejectUnauthorized: verifyTls }),
    };

    let req: http.ClientRequest;
    try {
      req = startRequest(target, requestOptions);
    } catch (err) {
      reject(new SendFailure('failed', reasonOf(err)));
      return;
    }

    let activeRes: http.IncomingMessage | undefined;

    const finishReject = (err: Error) => {
      if (settled) {
        return;
      }
      settled = true;
      abortSignal.removeEventListener('abort', onAbort);
      activeRes?.destroy();
      req.destroy();
      reject(err);
    };

    const onAbort = () => {
      const kind = failureReason();
      finishReject(new SendFailure(kind, kind));
    };

    abortSignal.addEventListener('abort', onAbort, { once: true });

    req.on('response', (res) => {
      activeRes = res;
      if (settled || abortSignal.aborted) {
        res.on('error', () => undefined);
        res.destroy();
        onAbort();
        return;
      }
      const status = res.statusCode ?? 0;
      const location = res.headers.location;
      if (
        followRedirects &&
        redirectStatuses.has(status) &&
        typeof location === 'string' &&
        location !== ''
      ) {
        res.on('error', () => undefined);
        settled = true;
        abortSignal.removeEventListener('abort', onAbort);
        res.destroy();
        req.destroy();
        resolve({ kind: 'redirect', status, location: sentText(location) });
        return;
      }

      const chunks: Buffer[] = [];
      let total = 0;
      let truncated = false;

      const finishResolve = () => {
        if (settled) {
          return;
        }
        settled = true;
        abortSignal.removeEventListener('abort', onAbort);
        const encodingHeader = res.headers['content-encoding'];
        const contentEncoding =
          typeof encodingHeader === 'string' ? encodingHeader : undefined;
        resolve({
          kind: 'final',
          status,
          statusText: res.statusMessage ?? '',
          headers: parseRawResponseHeaders(res.rawHeaders),
          contentEncoding,
          rawBody:
            method === 'HEAD' ? Buffer.alloc(0) : Buffer.concat(chunks, total),
          truncated,
        });
      };

      if (method === 'HEAD') {
        res.on('error', () => undefined);
        finishResolve();
        res.destroy();
        req.destroy();
        return;
      }

      res.on('data', (chunk: Buffer) => {
        if (settled) {
          return;
        }
        const remaining = maxResponseBytes - total;
        if (chunk.length > remaining) {
          if (remaining > 0) {
            chunks.push(chunk.subarray(0, remaining));
            total += remaining;
          }
          truncated = true;
          finishResolve();
          res.destroy();
          req.destroy();
          return;
        }
        chunks.push(chunk);
        total += chunk.length;
      });
      res.on('end', finishResolve);
      res.on('error', (err) => {
        if (!settled && !truncated) {
          finishReject(new SendFailure('failed', reasonOf(err)));
        }
      });
      res.on('close', () => {
        if (!settled) {
          if (res.complete || truncated) {
            finishResolve();
          } else {
            finishReject(
              new SendFailure(
                'connectionClosedEarly',
                'Connection closed early',
              ),
            );
          }
        }
      });
    });

    req.on('upgrade', (res, socket, head) => {
      socket.on('error', () => undefined);
      socket.destroy();
      if (settled) {
        return;
      }
      settled = true;
      abortSignal.removeEventListener('abort', onAbort);
      req.destroy();
      const truncated = head.length > maxResponseBytes;
      resolve({
        kind: 'final',
        status: res.statusCode ?? 101,
        statusText: res.statusMessage ?? '',
        headers: parseRawResponseHeaders(res.rawHeaders),
        contentEncoding: undefined,
        rawBody: truncated ? head.subarray(0, maxResponseBytes) : head,
        truncated,
      });
    });

    req.on('error', (err) => {
      finishReject(new SendFailure('failed', reasonOf(err)));
    });

    req.on('close', () => {
      if (!settled && activeRes === undefined) {
        finishReject(
          new SendFailure('connectionClosedEarly', 'Connection closed early'),
        );
      }
    });

    try {
      if (payload !== undefined && payload.length > 0) {
        req.end(payload);
      } else {
        req.end();
      }
    } catch (err) {
      finishReject(new SendFailure('failed', reasonOf(err)));
    }
  });
}

export async function sendHttpRequest({
  request,
  signal,
  interpolateFile,
  uploadPolicy,
}: SendInput): Promise<SentResponse> {
  let target = normalizeInputUrl(request.url);

  const combined = new AbortController();
  let timedOut = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const failureReason = (): 'cancelled' | 'timedOut' =>
    timedOut ? 'timedOut' : 'cancelled';

  const onUserAbort = () => combined.abort();
  if (signal.aborted) {
    throw new SendFailure('cancelled', 'cancelled');
  }
  signal.addEventListener('abort', onUserAbort, { once: true });
  const timeoutMs = Number.isFinite(request.options.timeoutMs)
    ? Math.max(0, Math.min(maxTimeoutMs, Math.round(request.options.timeoutMs)))
    : 0;
  if (timeoutMs > 0) {
    timer = setTimeout(() => {
      if (!combined.signal.aborted) {
        timedOut = true;
        combined.abort();
      }
    }, timeoutMs);
  }

  const startedAt = performance.now();
  try {
    let materialized: Awaited<ReturnType<typeof materializeBody>>;
    try {
      materialized = await materializeBody(
        request.body,
        request.headers,
        combined.signal,
        failureReason,
        interpolateFile,
        uploadPolicy,
      );
    } catch (err) {
      if (err instanceof SendFailure) {
        throw err;
      }
      if (combined.signal.aborted) {
        const kind = failureReason();
        throw new SendFailure(kind, kind);
      }
      throw new SendFailure('failed', reasonOf(err));
    }

    let currentMethod: Method = request.method;
    let currentPayload = materialized.payload;
    let currentHeaders = materialized.headers;
    const redirects: RedirectHop[] = [];

    for (let hop = 0; ; hop += 1) {
      const outgoingHeaders = buildOutgoingHeaders(
        currentHeaders,
        currentMethod,
        currentPayload,
      );
      const outcome = await executeSingleHop(
        target,
        currentMethod,
        outgoingHeaders,
        currentPayload,
        request.options.followRedirects,
        request.options.verifyTls,
        combined.signal,
        failureReason,
      );

      if (outcome.kind === 'final') {
        const decoded = await decodeResponseBytes(
          outcome.rawBody,
          outcome.contentEncoding,
          outcome.truncated,
          combined.signal,
          failureReason,
        );
        const durationMs = Math.max(
          0,
          Math.round(performance.now() - startedAt),
        );
        return {
          status: outcome.status,
          statusText: outcome.statusText,
          headers: outcome.headers,
          redirects,
          durationMs,
          body: decoded.body,
          truncated: outcome.truncated || decoded.truncated,
        };
      }

      if (hop >= maxRedirectHops) {
        throw new SendFailure('tooManyRedirects', 'Too many redirects');
      }

      let nextTarget: URL;
      try {
        nextTarget = new URL(outcome.location, target);
      } catch {
        throw new SendFailure('invalidUrl', outcome.location);
      }
      if (nextTarget.protocol !== 'http:' && nextTarget.protocol !== 'https:') {
        throw new SendFailure('invalidUrl', outcome.location);
      }

      redirects.push({
        status: outcome.status,
        method: currentMethod,
        url: nextTarget.href,
      });

      if (nextTarget.origin !== target.origin) {
        const extraSensitive = new Set(
          (request.sensitiveHeaders ?? []).map((name) => name.toLowerCase()),
        );
        currentHeaders = currentHeaders.filter((h) => {
          const lower = h.name.toLowerCase();
          return (
            lower !== 'authorization' &&
            lower !== 'proxy-authorization' &&
            lower !== 'cookie' &&
            !extraSensitive.has(lower)
          );
        });
      }
      if (nextTarget.host !== target.host) {
        currentHeaders = currentHeaders.filter(
          (h) => h.name.toLowerCase() !== 'host',
        );
      }

      const downgradeToGet =
        (outcome.status === 303 &&
          currentMethod !== 'GET' &&
          currentMethod !== 'HEAD') ||
        ((outcome.status === 301 || outcome.status === 302) &&
          currentMethod === 'POST');
      if (downgradeToGet) {
        currentMethod = 'GET';
        currentPayload = undefined;
        currentHeaders = currentHeaders.filter((h) => {
          const lower = h.name.toLowerCase();
          return (
            lower !== 'content-type' &&
            lower !== 'content-length' &&
            lower !== 'transfer-encoding' &&
            lower !== 'content-encoding'
          );
        });
      }
      target = nextTarget;
    }
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    signal.removeEventListener('abort', onUserAbort);
  }
}
