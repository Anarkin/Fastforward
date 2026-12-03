import { lookup } from 'node:dns/promises';
import { net } from 'electron';
import {
  answered,
  pageRequest,
  type Fetched,
  type Reach,
} from '../lib/main/webReach';

function fetchedOnce(url: string, signal: AbortSignal): Promise<Fetched> {
  return new Promise((resolve, reject) => {
    const request = net.request(pageRequest(url));
    const abort = () => {
      request.abort();
      reject(new Error('aborted'));
    };
    signal.addEventListener('abort', abort, { once: true });
    let moved: string | undefined;
    request.on('redirect', (_status, _method, location) => {
      moved = location;
    });
    request.on('response', (response) => {
      signal.removeEventListener('abort', abort);
      const headers = new Headers();
      for (const [name, value] of Object.entries(response.headers)) {
        for (const each of [value].flat()) {
          headers.append(name, each);
        }
      }
      if (!answered(response.statusCode)) {
        request.abort();
        resolve(new Response(null, { status: 502, headers }));
        return;
      }
      const body = new ReadableStream<Uint8Array>({
        start: (controller) => {
          response.on('data', (chunk) => {
            controller.enqueue(new Uint8Array(chunk));
          });
          response.on('end', () => {
            controller.close();
          });
          response.on('error', (error) => {
            controller.error(error);
          });
        },
        cancel: () => {
          request.abort();
        },
      });
      try {
        resolve(new Response(body, { status: response.statusCode, headers }));
      } catch (error) {
        request.abort();
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
    request.on('error', (error) => {
      signal.removeEventListener('abort', abort);
      if (moved === undefined) {
        reject(error);
      } else {
        resolve({ moved });
      }
    });
    request.end();
  });
}

export const webReach: Reach = {
  fetchPage: fetchedOnce,
  lookup: async (host) =>
    (await lookup(host, { all: true })).map(({ address }) => address),
};
