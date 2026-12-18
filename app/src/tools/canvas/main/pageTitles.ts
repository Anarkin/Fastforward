import { decodeHTML } from 'entities';
import {
  reachedOnTheWeb,
  waitMilliseconds,
  type Reach,
} from '../../../lib/main/webReach';

const mostBytes = 256 * 1024;

const mostChunks = 1024;

const longestTitle = 1000;

const longestTag = 1024;

const skipOrTitle =
  /<!--[\s\S]*?(?:-->|$)|<(script|style|svg)(?=[\s/>])[\s\S]*?(?:<\/\1\s*>|$)|<title(?=[\s/>])/gi;

const titleClose = /<\/title\s*>/i;

const titleEndLength = '</title >'.length;

const metaOpen = /<meta(?=[\s/>])/gi;

const charsetNamed = /charset\s*=\s*["']?([\w.:-]+)/i;

const htmlTypes = /^\s*(?:text\/html|application\/xhtml\+xml)\b/i;

function tagEndOf(html: string, from: number): number {
  let quote: string | undefined;
  for (let i = from; i < html.length; i += 1) {
    const char = html[i];
    if (quote !== undefined) {
      if (char === quote) {
        quote = undefined;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
    } else if (char === '>') {
      return i;
    }
  }
  return -1;
}

export function titleIn(html: string): string | undefined {
  for (const match of html.matchAll(skipOrTitle)) {
    if (!/^<title/i.test(match[0])) {
      continue;
    }
    const start = tagEndOf(html, match.index + match[0].length);
    if (start === -1) {
      return undefined;
    }
    if (html[start - 1] === '/') {
      continue;
    }
    const rest = html.slice(start + 1);
    const close = titleClose.exec(rest);
    if (close === null) {
      return undefined;
    }
    const title = decodeHTML(rest.slice(0, close.index))
      .replaceAll(/\s+/g, ' ')
      .trim();
    const cut = title.slice(0, longestTitle);
    return cut === ''
      ? undefined
      : /[\uD800-\uDBFF]$/.test(cut)
        ? cut.slice(0, -1)
        : cut;
  }
  return undefined;
}

function metaCharset(head: string): string | undefined {
  for (const { index } of head.matchAll(metaOpen)) {
    const near = head.slice(index, index + longestTag);
    const end = near.indexOf('>');
    const found = charsetNamed.exec(end === -1 ? near : near.slice(0, end));
    if (found?.[1] !== undefined) {
      return found[1];
    }
  }
  return undefined;
}

function charsetOf(type: string, head: Buffer): string {
  return (
    charsetNamed.exec(type)?.[1] ??
    metaCharset(head.toString('latin1')) ??
    'utf-8'
  );
}

function decoded(bytes: Buffer, charset: string): string {
  try {
    return new TextDecoder(charset).decode(bytes);
  } catch {
    return new TextDecoder().decode(bytes);
  }
}

async function headOf(
  body: ReadableStream<Uint8Array>,
  type: string,
  signal: AbortSignal,
): Promise<Buffer> {
  const reader = body.getReader();
  const chunks: Buffer[] = [];
  let size = 0;
  let count = 0;
  let tail = '';
  const ended = () => void reader.cancel().catch(() => undefined);
  signal.addEventListener('abort', ended, { once: true });
  try {
    while (size < mostBytes && count < mostChunks) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      count += 1;
      const take = Math.min(value.byteLength, mostBytes - size);
      const chunk = Buffer.from(value.buffer, value.byteOffset, take);
      chunks.push(chunk);
      size += chunk.length;
      const seen = tail + chunk.toString('latin1');
      if (titleClose.test(seen)) {
        const partial = Buffer.concat(chunks, size);
        if (titleIn(decoded(partial, charsetOf(type, partial))) !== undefined) {
          break;
        }
      }
      tail = seen.slice(-titleEndLength);
    }
  } finally {
    signal.removeEventListener('abort', ended);
    await reader.cancel().catch(() => undefined);
  }
  signal.throwIfAborted();
  return Buffer.concat(chunks, size);
}

async function titleOfPage(
  response: Response,
  signal: AbortSignal,
): Promise<string | undefined> {
  const type = response.headers.get('content-type') ?? '';
  if (!response.ok || response.body === null || !htmlTypes.test(type)) {
    await response.body?.cancel();
    return undefined;
  }
  const head = await headOf(response.body, type, signal);
  return titleIn(decoded(head, charsetOf(type, head)));
}

export async function readTitle(
  url: string,
  reach: Reach,
): Promise<string | undefined> {
  const signal = AbortSignal.timeout(reach.wait ?? waitMilliseconds);
  try {
    const response = await reachedOnTheWeb(url, reach, signal);
    return response === undefined
      ? undefined
      : await titleOfPage(response, signal);
  } catch {
    return undefined;
  }
}
