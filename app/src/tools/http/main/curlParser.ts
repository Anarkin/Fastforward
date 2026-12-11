import * as path from 'node:path';
import {
  emptyRequestDraft,
  isMethod,
  maxTimeoutMs,
  rawFormatFromContentType,
  type AuthConfig,
  type BodyConfig,
  type KeyValueRow,
  type Method,
  type MultipartRow,
  type RequestDraft,
} from '../shared/model';
import {
  encodeQueryToken,
  firstOutsideTemplates,
  nextRowId,
  paramsFromUrl,
  parsePairString,
  splitOutsideTemplates,
  splitUrlParts,
  templateEndAt,
} from '../shared/querySync';

function firstSpaceOutsideTemplates(input: string): number {
  for (let i = 0; i < input.length; i += 1) {
    const end = templateEndAt(input, i);
    if (end !== -1) {
      i = end;
      continue;
    }
    if (/\s/.test(input[i] ?? '')) {
      return i;
    }
  }
  return -1;
}

export function parseAuthorizationHeader(
  value: string,
): AuthConfig | undefined {
  const bearer = /^bearer\s+(.+)$/i.exec(value);
  if (bearer !== null && bearer[1] !== undefined) {
    return { kind: 'bearer', token: bearer[1].trim() };
  }
  const basic = /^basic\s+(.+)$/i.exec(value);
  if (basic !== null && basic[1] !== undefined) {
    const rest = basic[1].trim();
    const colon = firstOutsideTemplates(rest, ':');
    if (colon !== -1) {
      return {
        kind: 'basic',
        username: rest.slice(0, colon),
        password: rest.slice(colon + 1),
      };
    }
    const space = firstSpaceOutsideTemplates(rest);
    if (space !== -1) {
      return {
        kind: 'basic',
        username: rest.slice(0, space),
        password: rest.slice(space).trimStart(),
      };
    }
    if (!rest.includes('{{') && /^[A-Za-z0-9+/]+=*$/.test(rest)) {
      const decoded = Buffer.from(rest, 'base64').toString('utf8');
      const decodedColon = decoded.indexOf(':');
      if (decodedColon !== -1 && !decoded.includes('\uFFFD')) {
        return {
          kind: 'basic',
          username: decoded.slice(0, decodedColon),
          password: decoded.slice(decodedColon + 1),
        };
      }
    }
  }
  return undefined;
}

function decodeAnsiEscape(
  command: string,
  index: number,
): { readonly char: string; readonly step: number } {
  const esc = command[index] ?? '';
  switch (esc) {
    case 'n':
      return { char: '\n', step: 1 };
    case 'r':
      return { char: '\r', step: 1 };
    case 't':
      return { char: '\t', step: 1 };
    case 'b':
      return { char: '\b', step: 1 };
    case 'f':
      return { char: '\f', step: 1 };
    case 'v':
      return { char: '\v', step: 1 };
    case '\\':
    case "'":
    case '"':
      return { char: esc, step: 1 };
    case 'x': {
      const hex = command.slice(index + 1, index + 3);
      if (/^[0-9A-Fa-f]{1,2}$/.test(hex)) {
        return {
          char: String.fromCodePoint(Number.parseInt(hex, 16)),
          step: 1 + hex.length,
        };
      }
      return { char: '\\x', step: 1 };
    }
    case 'u': {
      const hex = command.slice(index + 1, index + 5);
      if (/^[0-9A-Fa-f]{4}$/.test(hex)) {
        return {
          char: String.fromCodePoint(Number.parseInt(hex, 16)),
          step: 5,
        };
      }
      return { char: '\\u', step: 1 };
    }
    case 'U': {
      const hex = command.slice(index + 1, index + 9);
      if (/^[0-9A-Fa-f]{8}$/.test(hex)) {
        const cp = Number.parseInt(hex, 16);
        if (cp <= 0x10ffff) {
          return { char: String.fromCodePoint(cp), step: 9 };
        }
      }
      return { char: '\\U', step: 1 };
    }
    default:
      return { char: `\\${esc}`, step: 1 };
  }
}

function tokenizeCurl(command: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | "$'" | undefined;
  let inToken = false;
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i] ?? '';
    if (quote === "'") {
      if (ch === "'") {
        quote = undefined;
      } else {
        current += ch;
      }
      inToken = true;
    } else if (quote === "$'") {
      if (ch === '\\' && i + 1 < command.length) {
        const decoded = decodeAnsiEscape(command, i + 1);
        current += decoded.char;
        i += decoded.step;
      } else if (ch === "'") {
        quote = undefined;
      } else {
        current += ch;
      }
      inToken = true;
    } else if (quote === '"') {
      if (ch === '\\' && i + 1 < command.length) {
        const next = command[i + 1] ?? '';
        if (next === '\r' && command[i + 2] === '\n') {
          i += 2;
        } else if (next === '\n') {
          i += 1;
        } else if (
          next === '"' ||
          next === '\\' ||
          next === '$' ||
          next === '`'
        ) {
          current += next;
          i += 1;
        } else {
          current += ch;
        }
      } else if (ch === '"') {
        quote = undefined;
      } else {
        current += ch;
      }
      inToken = true;
    } else if (
      !inToken &&
      (ch === '#' || (ch === '/' && command[i + 1] === '/'))
    ) {
      while (i < command.length && command[i] !== '\n') {
        i += 1;
      }
    } else if (ch === '$' && command[i + 1] === "'") {
      quote = "$'";
      inToken = true;
      i += 1;
    } else if (ch === '\\' && i + 1 < command.length) {
      const next = command[i + 1] ?? '';
      if (next === '\r' && command[i + 2] === '\n') {
        i += 2;
      } else if (next === '\n') {
        i += 1;
      } else {
        current += next;
        i += 1;
        inToken = true;
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      inToken = true;
    } else if (/\s/.test(ch)) {
      if (inToken) {
        tokens.push(current);
        current = '';
        inToken = false;
      }
    } else {
      current += ch;
      inToken = true;
    }
  }
  if (inToken) {
    tokens.push(current);
  }
  return tokens;
}

const curlValueFlags = new Set([
  '-A',
  '--user-agent',
  '-b',
  '--cookie',
  '-c',
  '--cookie-jar',
  '-D',
  '--dump-header',
  '-e',
  '--referer',
  '-E',
  '-F',
  '--form',
  '--form-string',
  '-m',
  '--max-time',
  '-o',
  '--output',
  '-T',
  '--upload-file',
  '-U',
  '--proxy-user',
  '-w',
  '--write-out',
  '-x',
  '--proxy',
  '--connect-timeout',
  '--data-urlencode',
  '--resolve',
  '--cacert',
  '--cert',
  '--key',
]);

const shortValueFlags = new Set([
  '-X',
  '-H',
  '-d',
  '-u',
  '-A',
  '-b',
  '-c',
  '-D',
  '-e',
  '-E',
  '-F',
  '-m',
  '-o',
  '-T',
  '-U',
  '-w',
  '-x',
]);

function expandCombinedBooleanFlags(rawTokens: readonly string[]): string[] {
  const expanded: string[] = [];
  for (const token of rawTokens) {
    if (
      /^-[A-Za-z]{2,}$/.test(token) &&
      !shortValueFlags.has(token.slice(0, 2))
    ) {
      for (const ch of token.slice(1)) {
        expanded.push(`-${ch}`);
      }
    } else {
      expanded.push(token);
    }
  }
  return expanded;
}

function splitFlagToken(token: string): {
  readonly flag: string;
  readonly inline?: string;
} {
  if (token.startsWith('--')) {
    const eq = token.indexOf('=');
    if (eq !== -1) {
      return { flag: token.slice(0, eq), inline: token.slice(eq + 1) };
    }
    return { flag: token };
  }
  if (token.startsWith('-') && token.length > 2) {
    const short = token.slice(0, 2);
    if (shortValueFlags.has(short)) {
      return { flag: short, inline: token.slice(2) };
    }
  }
  return { flag: token };
}

function parseCurlFormPart(
  spec: string,
  literalString: boolean,
  baseFolder?: string,
): MultipartRow | undefined {
  const eq = spec.indexOf('=');
  if (eq === -1) {
    return undefined;
  }
  const name = spec.slice(0, eq).trim();
  const rest = spec.slice(eq + 1);
  if (literalString) {
    return {
      id: nextRowId('part'),
      enabled: true,
      name,
      kind: 'text',
      value: rest,
      contentType: '',
    };
  }
  const fields = rest.split(';');
  const mainValue = fields[0] ?? '';
  let contentType = '';
  let fileName: string | undefined;
  for (const attr of fields.slice(1)) {
    const trimmed = attr.trim();
    const typeMatch = /^type=(.+)$/i.exec(trimmed);
    if (typeMatch !== null && typeMatch[1] !== undefined) {
      contentType = typeMatch[1].trim().replace(/^(['"])(.*)\1$/, '$2');
      continue;
    }
    const fnMatch = /^filename=(.+)$/i.exec(trimmed);
    if (fnMatch !== null && fnMatch[1] !== undefined) {
      fileName = fnMatch[1].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
  if (mainValue.startsWith('@') || mainValue.startsWith('<')) {
    const rawFile = mainValue
      .slice(1)
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2');
    const resolved =
      baseFolder === undefined || rawFile.includes('{{')
        ? rawFile
        : path.resolve(baseFolder, rawFile);
    const isAtFile = mainValue.startsWith('@');
    const effectiveFileName =
      fileName ??
      (isAtFile && !resolved.includes('{{')
        ? path.basename(resolved)
        : undefined);
    const inferFileName =
      fileName === undefined && isAtFile && resolved.includes('{{');
    return {
      id: nextRowId('part'),
      enabled: true,
      name,
      kind: 'file',
      value: resolved,
      contentType,
      ...(effectiveFileName !== undefined && { fileName: effectiveFileName }),
      ...(inferFileName && { inferFileName: true as const }),
    };
  }
  return {
    id: nextRowId('part'),
    enabled: true,
    name,
    kind: 'text',
    value: mainValue.replace(/^(['"])(.*)\1$/, '$2'),
    contentType,
    ...(fileName !== undefined && { fileName }),
  };
}

function encodeCurlDataUrlencode(raw: string): string {
  if (raw.startsWith('=')) {
    return encodeQueryToken(raw.slice(1));
  }
  const eq = firstOutsideTemplates(raw, '=');
  if (eq > 0) {
    return `${raw.slice(0, eq)}=${encodeQueryToken(raw.slice(eq + 1))}`;
  }
  return encodeQueryToken(raw);
}

export function parseCurlBlock(
  title: string,
  commandText: string,
  variables: readonly KeyValueRow[],
  options: RequestDraft['options'],
  baseFolder?: string,
): RequestDraft | undefined {
  const tokens = expandCombinedBooleanFlags(tokenizeCurl(commandText));
  if (tokens[0]?.toLowerCase() !== 'curl') {
    return undefined;
  }
  let method: Method | undefined;
  let url = '';
  const rawHeaders: { name: string; value: string }[] = [];
  const dataParts: string[] = [];
  let hasUrlencodedData = false;
  const formParts: MultipartRow[] = [];
  let auth: AuthConfig = { kind: 'none' };
  let followRedirects = options.followRedirects;
  let verifyTls = options.verifyTls;
  let timeoutMs = options.timeoutMs;
  let useGet = false;

  for (let i = 1; i < tokens.length; i += 1) {
    const rawToken = tokens[i] ?? '';
    const { flag, inline } = splitFlagToken(rawToken);
    const next = () => {
      if (inline !== undefined) {
        return inline;
      }
      i += 1;
      return tokens[i] ?? '';
    };
    if (flag === '-X' || flag === '--request') {
      const candidate = next().toUpperCase();
      if (isMethod(candidate)) {
        method = candidate;
      }
    } else if (flag === '-H' || flag === '--header') {
      const h = next();
      const colon = h.indexOf(':');
      if (colon !== -1) {
        rawHeaders.push({
          name: h.slice(0, colon).trim(),
          value: h.slice(colon + 1).trim(),
        });
      }
    } else if (
      flag === '-d' ||
      flag === '--data' ||
      flag === '--data-raw' ||
      flag === '--data-binary'
    ) {
      dataParts.push(next());
    } else if (flag === '--data-urlencode') {
      hasUrlencodedData = true;
      dataParts.push(encodeCurlDataUrlencode(next()));
    } else if (flag === '-F' || flag === '--form' || flag === '--form-string') {
      const parsedPart = parseCurlFormPart(
        next(),
        flag === '--form-string',
        baseFolder,
      );
      if (parsedPart !== undefined) {
        formParts.push(parsedPart);
      }
    } else if (flag === '-u' || flag === '--user') {
      const creds = next();
      const colon = creds.indexOf(':');
      auth = {
        kind: 'basic',
        username: colon === -1 ? creds : creds.slice(0, colon),
        password: colon === -1 ? '' : creds.slice(colon + 1),
      };
    } else if (flag === '-A' || flag === '--user-agent') {
      rawHeaders.push({ name: 'User-Agent', value: next() });
    } else if (flag === '-b' || flag === '--cookie') {
      rawHeaders.push({ name: 'Cookie', value: next() });
    } else if (flag === '-e' || flag === '--referer') {
      rawHeaders.push({ name: 'Referer', value: next() });
    } else if (flag === '-m' || flag === '--max-time') {
      const seconds = Number(next());
      if (Number.isFinite(seconds) && seconds >= 0) {
        timeoutMs = Math.max(
          0,
          Math.min(maxTimeoutMs, Math.round(seconds * 1000)),
        );
      }
    } else if (flag === '--url') {
      url = next();
    } else if (flag === '-G' || flag === '--get') {
      useGet = true;
    } else if (flag === '-I' || flag === '--head') {
      method = 'HEAD';
    } else if (flag === '-L' || flag === '--location') {
      followRedirects = true;
    } else if (flag === '-k' || flag === '--insecure') {
      verifyTls = false;
    } else if (curlValueFlags.has(flag)) {
      next();
    } else if (!rawToken.startsWith('-') && url === '') {
      url = rawToken;
    }
  }

  if (url === '') {
    return undefined;
  }
  if (useGet && dataParts.length > 0) {
    const parts = splitUrlParts(url);
    const joined = [parts.query, dataParts.join('&')]
      .filter((piece) => piece !== undefined && piece !== '')
      .join('&');
    url = `${parts.base}?${joined}${parts.hash}`;
    dataParts.length = 0;
  }
  const finalMethod: Method =
    method ??
    (useGet
      ? 'GET'
      : formParts.length > 0 || dataParts.length > 0
        ? 'POST'
        : 'GET');
  const headers: KeyValueRow[] = [];
  for (const h of rawHeaders) {
    if (h.name.toLowerCase() === 'authorization' && auth.kind === 'none') {
      const parsedAuth = parseAuthorizationHeader(h.value);
      if (parsedAuth !== undefined) {
        auth = parsedAuth;
        continue;
      }
    }
    headers.push({
      id: nextRowId('header'),
      enabled: true,
      name: h.name,
      value: h.value,
    });
  }
  const contentType = headers.find(
    (h) => h.name.toLowerCase() === 'content-type',
  )?.value;
  const rawText = dataParts.join('&');
  const guessedFormat = rawFormatFromContentType(contentType, rawText);
  const isExplicitUrlencoded =
    contentType !== undefined &&
    /^application\/x-www-form-urlencoded\b/i.test(contentType.trim());
  const allKeyValuePairs = splitOutsideTemplates(rawText, '&').every(
    (segment) => segment !== '' && firstOutsideTemplates(segment, '=') !== -1,
  );
  const looksUrlencoded =
    dataParts.length > 0 &&
    ((isExplicitUrlencoded && (!hasUrlencodedData || allKeyValuePairs)) ||
      (contentType === undefined &&
        ((hasUrlencodedData && allKeyValuePairs) ||
          (!hasUrlencodedData &&
            guessedFormat === 'text' &&
            rawText.includes('=')))));
  if (
    formParts.length === 0 &&
    dataParts.length > 0 &&
    !looksUrlencoded &&
    hasUrlencodedData &&
    contentType === undefined
  ) {
    headers.push({
      id: nextRowId('header'),
      enabled: true,
      name: 'Content-Type',
      value: 'application/x-www-form-urlencoded',
    });
  }
  const body: BodyConfig =
    formParts.length > 0
      ? {
          kind: 'multipart',
          rawFormat: 'text',
          urlencoded: [],
          multipart: formParts,
        }
      : dataParts.length === 0
        ? { kind: 'none', rawFormat: 'json', urlencoded: [], multipart: [] }
        : looksUrlencoded
          ? {
              kind: 'urlencoded',
              rawFormat: 'text',
              urlencoded: parsePairString(rawText, () => nextRowId('form')),
              multipart: [],
            }
          : {
              kind: 'raw',
              rawFormat: guessedFormat,
              urlencoded: [],
              multipart: [],
            };

  return {
    ...emptyRequestDraft(),
    title,
    method: finalMethod,
    url,
    params: paramsFromUrl(url),
    headers,
    auth,
    body,
    rawText,
    variables,
    options: {
      followRedirects,
      verifyTls,
      timeoutMs,
    },
    ...(baseFolder !== undefined && { baseFolder }),
  };
}
