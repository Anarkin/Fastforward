import { domainToUnicode } from 'node:url';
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

const urlBoundaryAfter = /[\s"'`<>)\]]/;

const notServed = () => new Response(strings.errors.notFound, { status: 404 });

function mediaTypeOf(header: string | null): string | undefined {
  const base = (header ?? '').split(';', 1)[0]?.trim().toLowerCase() ?? '';
  return allowedImageTypes.has(base) ? base : undefined;
}

function decodedText(bytes: Buffer): string {
  const encoding = byteOrderMarkOf(bytes) ?? utf16Order(bytes) ?? 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

const encodedBytes = /(?:%[0-9a-f]{2})+/gi;

const markdownEscape = /\\([!-/:-@[-`{-~])/g;

function withUnicodeHost(address: string): string {
  const host = URL.parse(address)?.hostname ?? '';
  return host === '' ? address : address.replace(host, domainToUnicode(host));
}

function plainlyWritten(text: string): string {
  return text.replace(encodedBytes, (encoded) => {
    try {
      return decodeURIComponent(encoded);
    } catch {
      return encoded;
    }
  });
}

function containsUrl(text: string, target: string): boolean {
  for (
    let at = text.indexOf(target);
    at !== -1;
    at = text.indexOf(target, at + 1)
  ) {
    const before = at === 0 ? undefined : text[at - 1];
    const after =
      at + target.length >= text.length ? undefined : text[at + target.length];
    if (
      (before === undefined || urlBoundaryBefore.test(before)) &&
      (after === undefined || urlBoundaryAfter.test(after))
    ) {
      return true;
    }
  }
  return false;
}

export class MarkdownWebImages {
  private readonly cache = new Map<
    string,
    { readonly stamp: string; readonly text: string }
  >();

  async references(
    root: string,
    source: string,
    address: string,
  ): Promise<boolean> {
    if (!markdownFile.test(root)) {
      return false;
    }
    const text = await this.textOf(source);
    if (text === undefined) {
      return false;
    }
    if (containsUrl(text, address)) {
      return true;
    }
    const plain = [address, withUnicodeHost(address)].map(plainlyWritten);
    return [text, text.replace(markdownEscape, '$1')]
      .map(plainlyWritten)
      .some((written) => plain.some((each) => containsUrl(written, each)));
  }

  private async textOf(source: string): Promise<string | undefined> {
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
        return kept.text;
      }
      const bytes = await fs.promises.readFile(source);
      const text = decodedText(bytes).replace(/&(?:amp|#0*38|#x0*26);/gi, '&');
      this.cache.delete(source);
      this.cache.set(source, { stamp, text });
      if (this.cache.size > maxCachedDocuments) {
        const oldest = this.cache.keys().next().value;
        if (oldest !== undefined) {
          this.cache.delete(oldest);
        }
      }
      return text;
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
