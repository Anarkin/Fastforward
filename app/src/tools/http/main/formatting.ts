import { looksBinary } from '../../../components/encodings/main/encodingDetection';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { formatJsonLossless } from '../shared/jsonFormat';

const maxPrettyBytes = 5 * 1024 * 1024;
const maxXmlIndent = 32;

function findTagEnd(text: string, from: number): number {
  let quote: string | undefined;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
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

function tokenizeXml(trimmed: string): string[] | undefined {
  const tokens: string[] = [];
  let i = 0;
  while (i < trimmed.length) {
    while (i < trimmed.length && /\s/.test(trimmed[i] ?? '')) {
      i += 1;
    }
    if (i >= trimmed.length) {
      break;
    }
    if (trimmed[i] !== '<') {
      const nextTag = trimmed.indexOf('<', i);
      const rawText = (
        nextTag === -1 ? trimmed.slice(i) : trimmed.slice(i, nextTag)
      ).trim();
      if (rawText !== '') {
        tokens.push(rawText);
      }
      i = nextTag === -1 ? trimmed.length : nextTag;
      continue;
    }
    if (trimmed.startsWith('<!--', i)) {
      const end = trimmed.indexOf('-->', i + 4);
      if (end === -1) {
        return undefined;
      }
      tokens.push(trimmed.slice(i, end + 3));
      i = end + 3;
      continue;
    }
    if (trimmed.startsWith('<![CDATA[', i)) {
      const end = trimmed.indexOf(']]>', i + 9);
      if (end === -1) {
        return undefined;
      }
      tokens.push(trimmed.slice(i, end + 3));
      i = end + 3;
      continue;
    }
    const closeAngle = findTagEnd(trimmed, i + 1);
    if (closeAngle === -1) {
      return undefined;
    }
    const tag = trimmed.slice(i, closeAngle + 1);
    const isOpening =
      !tag.startsWith('</') &&
      !tag.startsWith('<?') &&
      !tag.startsWith('<!') &&
      !tag.endsWith('/>');
    if (isOpening) {
      const nextAngle = trimmed.indexOf('<', closeAngle + 1);
      if (nextAngle !== -1 && trimmed.startsWith('</', nextAngle)) {
        const endClose = findTagEnd(trimmed, nextAngle + 2);
        if (endClose !== -1) {
          tokens.push(trimmed.slice(i, endClose + 1));
          i = endClose + 1;
          continue;
        }
      }
    }
    tokens.push(tag);
    i = closeAngle + 1;
  }
  return tokens;
}

function isStandaloneOpeningTag(token: string): boolean {
  if (!/^<[A-Za-z_][\w:.-]*(?:[\s>]|$)/.test(token) || token.endsWith('/>')) {
    return false;
  }
  const end = findTagEnd(token, 1);
  return end === token.length - 1;
}

function formatXml(xml: string): string | undefined {
  const trimmed = xml.trim();
  if (!trimmed.startsWith('<') || !trimmed.endsWith('>')) {
    return undefined;
  }
  const tokens = tokenizeXml(trimmed);
  if (tokens === undefined || tokens.length <= 1) {
    return undefined;
  }
  let indent = 0;
  let totalChars = 0;
  const out: string[] = [];
  for (const token of tokens) {
    const isClosing = token.startsWith('</');
    const isOpeningTag = isStandaloneOpeningTag(token);

    if (isClosing) {
      indent = Math.max(0, indent - 1);
    }
    const line = `${'  '.repeat(Math.min(indent, maxXmlIndent))}${token}`;
    totalChars += line.length + 1;
    if (totalChars > maxPrettyBytes) {
      return undefined;
    }
    out.push(line);
    if (isOpeningTag) {
      indent += 1;
    }
  }
  return out.join('\n');
}

function utf16BomEncoding(raw: Buffer): TextEncoding | undefined {
  if (raw.length >= 2 && raw[0] === 0xff && raw[1] === 0xfe) {
    return 'utf-16le';
  }
  if (raw.length >= 2 && raw[0] === 0xfe && raw[1] === 0xff) {
    return 'utf-16be';
  }
  return undefined;
}

export function formatPrettyBytes(
  raw: Buffer,
  contentType: string,
  charset?: TextEncoding,
): Buffer | undefined {
  if (raw.length === 0 || raw.length > maxPrettyBytes) {
    return undefined;
  }
  const decodeAs = charset ?? utf16BomEncoding(raw) ?? 'utf-8';
  const isUtf16 = decodeAs === 'utf-16le' || decodeAs === 'utf-16be';
  if (!isUtf16 && looksBinary(raw.subarray(0, Math.min(8192, raw.length)))) {
    return undefined;
  }
  const mime = (contentType.split(';')[0] ?? '').trim();
  let text: string;
  try {
    text = new TextDecoder(decodeAs, {
      fatal: decodeAs === 'utf-8' || isUtf16,
      ignoreBOM: false,
    }).decode(raw);
  } catch {
    return undefined;
  }
  const trimmed = text.trim();
  if (trimmed === '') {
    return undefined;
  }

  const looksJson =
    /json/i.test(mime) ||
    ((mime === '' || /^text\/plain$/i.test(mime)) &&
      (trimmed.startsWith('{') || trimmed.startsWith('[')));

  if (looksJson) {
    const formatted = formatJsonLossless(trimmed, maxPrettyBytes);
    return formatted !== undefined && formatted !== text
      ? Buffer.from(formatted, 'utf8')
      : undefined;
  }

  if (/xml/i.test(mime)) {
    const formatted = formatXml(text);
    return formatted !== undefined && formatted !== text
      ? Buffer.from(formatted, 'utf8')
      : undefined;
  }

  return undefined;
}
