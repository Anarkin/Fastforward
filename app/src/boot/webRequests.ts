import type * as https from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import { brand } from '../lib/shared/brand';
import { answered, type Fetched, type Reach } from '../lib/main/webReach';

const redirectStatuses = new Set([301, 302, 303, 307, 308]);

export function pinnedLookup(addresses: readonly string[]): LookupFunction {
  const entries = addresses
    .map((address) => ({ address, family: isIP(address) }))
    .filter(
      (entry): entry is { readonly address: string; readonly family: 4 | 6 } =>
        entry.family === 4 || entry.family === 6,
    );
  return (_hostname, options, callback) => {
    const family =
      typeof options === 'number'
        ? options
        : typeof options === 'object' && options !== null
          ? options.family
          : undefined;
    const wanted =
      family === 4 || family === 'IPv4'
        ? 4
        : family === 6 || family === 'IPv6'
          ? 6
          : undefined;
    const matched =
      wanted === undefined
        ? entries
        : entries.filter((entry) => entry.family === wanted);
    if (matched.length === 0) {
      callback(
        Object.assign(new Error('ENOTFOUND: no pinned address'), {
          code: 'ENOTFOUND',
        }),
        '',
        4,
      );
      return;
    }
    if (
      typeof options === 'object' &&
      options !== null &&
      options.all === true
    ) {
      callback(
        null,
        matched.map((entry) => ({ ...entry })),
      );
      return;
    }
    callback(null, matched[0].address, matched[0].family);
  };
}

interface WebResponse {
  readonly statusCode?: number;
  readonly headers: Readonly<Record<string, string | string[] | undefined>>;
  readonly complete: boolean;
  on(event: 'data', listener: (chunk: Buffer) => void): unknown;
  on(event: 'end' | 'close', listener: () => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  pause(): unknown;
  resume(): unknown;
  destroy(): unknown;
}

interface WebClientRequest {
  on(event: 'response', listener: (response: WebResponse) => void): unknown;
  on(event: 'error', listener: (error: Error) => void): unknown;
  end(): unknown;
  destroy(): unknown;
}

type StartRequest = (
  url: URL,
  options: https.RequestOptions,
) => WebClientRequest;

export async function fetchedOnce(
  url: string,
  signal: AbortSignal,
  addresses: readonly string[],
  startRequest?: StartRequest,
): Promise<Fetched> {
  if (signal.aborted) {
    throw new Error('aborted');
  }
  const parsed = URL.parse(url);
  if (
    parsed === null ||
    parsed.protocol !== 'https:' ||
    parsed.username !== '' ||
    parsed.password !== ''
  ) {
    throw new Error('only https allowed');
  }
  const start: StartRequest =
    startRequest ??
    (
      (https) => (target, options) =>
        https.request(target, options)
    )(await import('node:https'));
  if (signal.aborted) {
    throw new Error('aborted');
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let onAbort: (() => void) | undefined;
    const request = start(parsed, {
      method: 'GET',
      agent: false,
      lookup: pinnedLookup(addresses),
      headers: {
        'accept-encoding': 'identity',
        connection: 'close',
        'user-agent': brand.name,
      },
    });
    const abort = () => {
      if (onAbort !== undefined) {
        onAbort();
        return;
      }
      request.destroy();
      if (!settled) {
        settled = true;
        reject(new Error('aborted'));
      }
    };
    signal.addEventListener('abort', abort, { once: true });
    request.on('response', (response) => {
      if (settled || signal.aborted) {
        response.destroy();
        request.destroy();
        if (!settled) {
          settled = true;
          signal.removeEventListener('abort', abort);
          reject(new Error('aborted'));
        }
        return;
      }
      const status = response.statusCode ?? 502;
      const location = response.headers.location;
      if (
        redirectStatuses.has(status) &&
        typeof location === 'string' &&
        location !== ''
      ) {
        settled = true;
        signal.removeEventListener('abort', abort);
        response.resume();
        request.destroy();
        resolve({ moved: location });
        return;
      }
      const headers = new Headers();
      try {
        for (const [name, value] of Object.entries(response.headers)) {
          if (value === undefined) {
            continue;
          }
          for (const each of [value].flat()) {
            headers.append(name, each);
          }
        }
        if (!answered(status)) {
          settled = true;
          signal.removeEventListener('abort', abort);
          response.resume();
          request.destroy();
          resolve(new Response(null, { status: 502, headers }));
          return;
        }
      } catch (error) {
        settled = true;
        signal.removeEventListener('abort', abort);
        response.destroy();
        request.destroy();
        reject(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      let finished = false;
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          const stop = (error?: unknown) => {
            if (finished) {
              return;
            }
            finished = true;
            signal.removeEventListener('abort', abort);
            response.destroy();
            request.destroy();
            if (error !== undefined) {
              controller.error(error);
            } else {
              controller.close();
            }
          };
          onAbort = () => stop(new Error('aborted'));
          response.on('data', (chunk: Buffer) => {
            if (finished) {
              return;
            }
            controller.enqueue(new Uint8Array(chunk));
            if (
              controller.desiredSize !== null &&
              controller.desiredSize <= 0
            ) {
              response.pause();
            }
          });
          response.on('end', () => stop());
          response.on('error', (error) => stop(error));
          response.on('close', () => {
            if (!finished && !response.complete) {
              stop(new Error('closed'));
            }
          });
        },
        pull: () => {
          if (!finished) {
            response.resume();
          }
        },
        cancel: () => {
          finished = true;
          signal.removeEventListener('abort', abort);
          response.destroy();
          request.destroy();
        },
      });
      settled = true;
      try {
        resolve(new Response(body, { status, headers }));
      } catch (error) {
        finished = true;
        signal.removeEventListener('abort', abort);
        response.destroy();
        request.destroy();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    request.on('error', (error) => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener('abort', abort);
      reject(error);
    });
    request.end();
  });
}

export const webReach: Reach = {
  fetchPage: (url, signal, addresses) => fetchedOnce(url, signal, addresses),
  lookup: async (host) => {
    const { lookup } = await import('node:dns/promises');
    return (await lookup(host, { all: true })).map(({ address }) => address);
  },
};
