import { byteOrderMarkOf } from '../../../components/encodings/shared/byteOrderMarks';
import { utf16Order } from '../../../components/encodings/main/encodingDetection';
import { fs } from '../../../lib/main/files';
import { strings } from '../../../lib/shared/strings';
import {
  reachedOnTheWeb,
  waitMilliseconds,
  type Reach,
} from '../../../lib/main/webReach';
import { maxPreviewBytes } from '../shared/protocol';
import { webImageOf } from '../shared/webImages';

export const mostWebImageBytes = 16 * 1024 * 1024;

const allowedImageTypes: ReadonlySet<string> = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
]);

export const markdownFile = /\.(?:md|markdown)$/i;

const maxCachedDocuments = 16;

const urlBoundaryBefore = /[^\w+.-]/;

const httpsStart = /https:\/\//gi;

const lonePercent = /%(?![0-9a-f]{2})/gi;

const percentHex = /%[0-9a-f]{2}/gi;

const asciiPunctuation = /^[!-/:-@[-`{-~]$/;

const markdownEscape = /\\([!-/:-@[-`{-~])/g;

const notServed = () => new Response(strings.errors.notFound, { status: 404 });

function mediaTypeOf(header: string | null): string | undefined {
  const base = (header ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return allowedImageTypes.has(base) ? base : undefined;
}

function decodedText(bytes: Buffer): string {
  const encoding = byteOrderMarkOf(bytes) ?? utf16Order(bytes) ?? 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

const unencodedPathChars = /[|^[\]{}`]/g;

function normalizeWebUrl(raw: string): string | undefined {
  const parsed = URL.parse(raw.replace(lonePercent, '%25'));
  if (parsed === null || parsed.protocol !== 'https:') {
    return undefined;
  }
  const tail = `${parsed.pathname}${parsed.search}${parsed.hash}`
    .replace(
      unencodedPathChars,
      (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
    )
    .replace(percentHex, (hex) => hex.toUpperCase());
  return `${parsed.origin}${tail}`;
}

function scanDelimited(
  text: string,
  start: number,
  closing: string,
  forbidden: string,
): { readonly value: string; readonly end: number } | undefined {
  for (let end = start; end < text.length; end += 1) {
    const char = text[end] ?? '';
    if (char === closing) {
      return { value: text.slice(start, end), end: end + 1 };
    }
    if (char === '\r' || char === '\n' || forbidden.includes(char)) {
      return undefined;
    }
  }
  return undefined;
}

function isUrlStop(char: string, stopAtAngle: boolean): boolean {
  const code = char.charCodeAt(0);
  return code <= 0x20 || code === 0x7f || (stopAtAngle && char === '>');
}

function scanUnquoted(
  text: string,
  start: number,
  stopAtAngle: boolean,
): { readonly value: string; readonly end: number } {
  let parens = 0;
  let end = start;
  while (end < text.length) {
    const char = text[end] ?? '';
    if (char === '\\' && asciiPunctuation.test(text[end + 1] ?? '')) {
      end += 2;
      continue;
    }
    if (char === '(') {
      parens += 1;
      end += 1;
      continue;
    }
    if (char === ')') {
      if (parens === 0) {
        break;
      }
      parens -= 1;
      end += 1;
      continue;
    }
    if (isUrlStop(char, stopAtAngle)) {
      break;
    }
    end += 1;
  }
  return { value: text.slice(start, end), end };
}

function extractedUrls(text: string): ReadonlySet<string> {
  const urls = new Set<string>();
  const add = (candidate: string) => {
    const normalized = normalizeWebUrl(candidate);
    if (normalized !== undefined) {
      urls.add(normalized);
    }
  };
  let cursor = 0;
  for (const match of text.matchAll(httpsStart)) {
    const start = match.index;
    if (start < cursor) {
      continue;
    }
    const before = start === 0 ? undefined : text[start - 1];
    if (before !== undefined && !urlBoundaryBefore.test(before)) {
      continue;
    }
    const delimited =
      before === '<'
        ? scanDelimited(text, start, '>', '<')
        : before === '"' || before === "'"
          ? scanDelimited(text, start, before, '')
          : undefined;
    const scanned = delimited ?? scanUnquoted(text, start, before === '=');
    cursor = scanned.end;
    add(scanned.value);
    if (scanned.value.includes('\\')) {
      add(scanned.value.replace(markdownEscape, '$1'));
    }
  }
  return urls;
}

export class MarkdownWebImages {
  private readonly cache = new Map<
    string,
    { readonly stamp: string; readonly urls: ReadonlySet<string> }
  >();

  async references(
    root: string,
    source: string,
    address: string,
  ): Promise<boolean> {
    if (!markdownFile.test(root)) {
      return false;
    }
    const normalized = normalizeWebUrl(address);
    if (normalized === undefined) {
      return false;
    }
    const urls = await this.urlsOf(source);
    return urls !== undefined && urls.has(normalized);
  }

  private async urlsOf(
    source: string,
  ): Promise<ReadonlySet<string> | undefined> {
    try {
      const stats = await fs.promises.stat(source);
      if (!stats.isFile() || stats.size > maxPreviewBytes) {
        return undefined;
      }
      const stamp = `${stats.size}:${stats.mtimeMs}`;
      const kept = this.cache.get(source);
      if (kept?.stamp === stamp) {
        this.cache.delete(source);
        this.cache.set(source, kept);
        return kept.urls;
      }
      const bytes = await fs.promises.readFile(source);
      const text = decodedText(bytes).replace(/&(?:amp|#0*38|#x0*26);/gi, '&');
      const urls = extractedUrls(text);
      this.cache.delete(source);
      this.cache.set(source, { stamp, urls });
      if (this.cache.size > maxCachedDocuments) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) {
          this.cache.delete(oldest);
        }
      }
      return urls;
    } catch {
      return undefined;
    }
  }
}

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

export async function webImage(
  url: URL,
  reach: Reach,
  allowed: (tab: string, address: string) => Promise<boolean>,
): Promise<Response> {
  const asked = webImageOf(url);
  if (asked === undefined || !(await allowed(asked.tab, asked.address))) {
    return notServed();
  }
  const signal = AbortSignal.timeout(reach.wait ?? waitMilliseconds);
  try {
    const response = await reachedOnTheWeb(asked.address, reach, signal);
    const type =
      response === undefined
        ? undefined
        : mediaTypeOf(response.headers.get('content-type'));
    if (
      response === undefined ||
      !response.ok ||
      response.body === null ||
      type === undefined
    ) {
      await response?.body?.cancel();
      return notServed();
    }
    const bytes = await bytesUpTo(response.body, signal);
    return bytes === undefined
      ? notServed()
      : new Response(bytes, { headers: { 'content-type': type } });
  } catch {
    return notServed();
  }
}
