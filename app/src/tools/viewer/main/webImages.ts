import { strings } from '../../../lib/shared/strings';
import {
  reachedOnTheWeb,
  waitMilliseconds,
  type Reach,
} from '../../../lib/main/webReach';
import { webImageOf } from '../shared/webImages';

export const mostWebImageBytes = 16 * 1024 * 1024;

const imageTypes = /^\s*image\/[\w.+-]+/i;

const notServed = () => new Response(strings.errors.notFound, { status: 404 });

async function bytesUpTo(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  const ended = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', ended, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) {
        break;
      }
      size += value.length;
      if (size > mostWebImageBytes) {
        return undefined;
      }
      chunks.push(value);
    }
  } finally {
    signal.removeEventListener('abort', ended);
    await reader.cancel().catch(() => undefined);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  return bytes;
}

export async function webImage(url: URL, reach: Reach): Promise<Response> {
  const address = webImageOf(url);
  if (address === undefined) {
    return notServed();
  }
  const signal = AbortSignal.timeout(reach.wait ?? waitMilliseconds);
  try {
    const response = await reachedOnTheWeb(address, reach, signal);
    const type = imageTypes.exec(response?.headers.get('content-type') ?? '');
    if (
      response === undefined ||
      !response.ok ||
      response.body === null ||
      type === null
    ) {
      await response?.body?.cancel();
      return notServed();
    }
    const bytes = await bytesUpTo(response.body, signal);
    return bytes === undefined
      ? notServed()
      : new Response(bytes, { headers: { 'content-type': type[0].trim() } });
  } catch {
    return notServed();
  }
}
