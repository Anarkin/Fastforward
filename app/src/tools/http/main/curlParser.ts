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

const ignoredWithValue = new Set(
  `abstract-unix-socket alt-svc aws-sigv4 cacert capath cert cert-type ciphers
  config connect-timeout connect-to continue-at cookie-jar create-file-mode
  crlfile curves delegation dns-interface dns-ipv4-addr dns-ipv6-addr
  dns-servers doh-url dump-header ech egd-file engine etag-compare etag-save
  expect100-timeout ftp-account ftp-alternative-to-user ftp-method ftp-port
  ftp-ssl-ccc-mode happy-eyeballs-timeout-ms haproxy-clientip hostpubmd5
  hostpubsha256 hsts interface ip-tos ipfs-gateway keepalive-cnt
  keepalive-time key key-type krb libcurl limit-rate local-port login-options
  mail-auth mail-from mail-rcpt max-filesize max-redirs netrc-file noproxy
  output output-dir parallel-max pass pinnedpubkey preproxy proto
  proto-default proto-redir proxy proxy-cacert proxy-capath proxy-cert
  proxy-cert-type proxy-ciphers proxy-crlfile proxy-header proxy-key
  proxy-key-type proxy-pass proxy-pinnedpubkey proxy-service-name
  proxy-tls13-ciphers proxy-tlsauthtype proxy-tlspassword proxy-tlsuser
  proxy-user proxy1.0 pubkey quote random-file rate request-target resolve
  retry retry-delay retry-max-time sasl-authzid service-name socks4 socks4a
  socks5 socks5-gssapi-service socks5-hostname speed-limit speed-time stderr
  telnet-option tftp-blksize time-cond tls-max tls13-ciphers tlsauthtype
  tlspassword tlsuser trace trace-ascii trace-config unix-socket upload-file
  url-query variable vlan-priority write-out`
    .split(/\s+/)
    .map((name) => `--${name}`),
);

const shortWithValue = new Set(
  Array.from('AbcCdDeEFHKmoPQrtTuUwxXyYz', (letter) => `-${letter}`),
);

function splitShortFlags(token: string): readonly [string, string] | undefined {
  return /^-[A-Za-z0-9#:]./.test(token) &&
    !shortWithValue.has(token.slice(0, 2))
    ? [token.slice(0, 2), `-${token.slice(2)}`]
    : undefined;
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
    if (shortWithValue.has(short)) {
      return { flag: short, inline: token.slice(2) };
    }
  }
  return { flag: token };
}

function curlFileAt(file: string, baseFolder: string | undefined): string {
  return baseFolder === undefined || file.includes('{{')
    ? file
    : path.resolve(baseFolder, file);
}

const curlFormAttribute = /^(?:type|filename|headers|encoder)=/i;

function startsSingleQuoteToken(partsCount: number, current: string): boolean {
  if (partsCount === 0) {
    return current === '' || current === '@' || current === '<';
  }
  return current.endsWith('=') && curlFormAttribute.test(current.trim());
}

function splitSemicolonsOutsideQuotes(input: string): string[] {
  const parts: string[] = [];
  let current = '';
  let quote: '"' | "'" | undefined;
  let index = 0;
  while (index < input.length) {
    const ch = input[index] ?? '';
    if (quote !== undefined) {
      if (quote === '"' && ch === '\\' && index + 1 < input.length) {
        current += ch + (input[index + 1] ?? '');
        index += 2;
        continue;
      }
      if (ch === quote) {
        quote = undefined;
      }
      current += ch;
      index += 1;
      continue;
    }
    if (
      ch === '"' ||
      (ch === "'" && startsSingleQuoteToken(parts.length, current))
    ) {
      quote = ch;
      current += ch;
      index += 1;
      continue;
    }
    if (ch === ';') {
      parts.push(current);
      current = '';
      index += 1;
      continue;
    }
    current += ch;
    index += 1;
  }
  parts.push(current);
  return parts;
}

function unquoteFormToken(value: string, trimUnquoted = true): string {
  const candidate = trimUnquoted ? value.trim() : value;
  if (
    candidate.length >= 2 &&
    candidate.startsWith('"') &&
    candidate.endsWith('"')
  ) {
    return candidate.slice(1, -1).replaceAll(/\\(["\\])/g, '$1');
  }
  if (
    candidate.length >= 2 &&
    candidate.startsWith("'") &&
    candidate.endsWith("'")
  ) {
    return candidate.slice(1, -1);
  }
  return candidate;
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
  const fields = splitSemicolonsOutsideQuotes(rest);
  let mainValue = fields[0] ?? '';
  let contentType = '';
  let fileName: string | undefined;
  let lastAttribute: 'type' | 'other' | undefined;
  for (const attr of fields.slice(1)) {
    const trimmed = attr.trim();
    if (lastAttribute === undefined && !curlFormAttribute.test(trimmed)) {
      mainValue += `;${attr}`;
      continue;
    }
    const typeMatch = /^type=(.+)$/i.exec(trimmed);
    if (typeMatch !== null && typeMatch[1] !== undefined) {
      contentType = unquoteFormToken(typeMatch[1]);
      lastAttribute = 'type';
      continue;
    }
    const fnMatch = /^filename=(.+)$/i.exec(trimmed);
    if (fnMatch !== null && fnMatch[1] !== undefined) {
      fileName = unquoteFormToken(fnMatch[1]);
      lastAttribute = 'other';
      continue;
    }
    if (curlFormAttribute.test(trimmed)) {
      lastAttribute = 'other';
      continue;
    }
    if (lastAttribute === 'type') {
      contentType += `;${attr}`;
    }
  }
  if (mainValue.startsWith('@') || mainValue.startsWith('<')) {
    const rawFile = unquoteFormToken(mainValue.slice(1));
    const resolved = curlFileAt(rawFile, baseFolder);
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
    value: unquoteFormToken(mainValue, false),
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
  const tokens = tokenizeCurl(commandText);
  if (tokens[0]?.toLowerCase() !== 'curl') {
    return undefined;
  }
  let method: Method | undefined;
  let url = '';
  const rawHeaders: { name: string; value: string }[] = [];
  const dataParts: string[] = [];
  const jsonParts: string[] = [];
  let hasUrlencodedData = false;
  const formParts: MultipartRow[] = [];
  let auth: AuthConfig = { kind: 'none' };
  let followRedirects = options.followRedirects;
  let verifyTls = options.verifyTls;
  let timeoutMs = options.timeoutMs;
  let useGet = false;
  let dataFile: string | undefined;

  for (let i = 1; i < tokens.length; i += 1) {
    const split = splitShortFlags(tokens[i] ?? '');
    if (split !== undefined) {
      tokens.splice(i, 1, ...split);
    }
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
      flag === '--data-ascii' ||
      flag === '--data-binary'
    ) {
      const data = next();
      dataParts.push(data);
      dataFile = data.startsWith('@') && data !== '@-' ? data : undefined;
    } else if (flag === '--data-raw') {
      dataParts.push(next());
    } else if (flag === '--json') {
      const data = next();
      jsonParts.push(data);
      dataFile = data.startsWith('@') && data !== '@-' ? data : undefined;
    } else if (flag === '--oauth2-bearer') {
      auth = { kind: 'bearer', token: next() };
    } else if (flag === '-r' || flag === '--range') {
      rawHeaders.push({ name: 'Range', value: `bytes=${next()}` });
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
    } else if (ignoredWithValue.has(flag) || shortWithValue.has(flag)) {
      next();
    } else if (!rawToken.startsWith('-') && url === '') {
      url = rawToken;
    }
  }

  if (url === '') {
    return undefined;
  }
  if (jsonParts.length > 0) {
    dataParts.push(jsonParts.join(''));
    for (const name of ['Content-Type', 'Accept']) {
      if (
        !rawHeaders.some(
          (each) => each.name.toLowerCase() === name.toLowerCase(),
        )
      ) {
        rawHeaders.push({ name, value: 'application/json' });
      }
    }
  }
  const onlyFile =
    dataParts.length === 1 && dataFile === dataParts[0] && !useGet
      ? dataFile?.slice(1)
      : undefined;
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
    onlyFile === undefined &&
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
    (hasUrlencodedData || onlyFile !== undefined) &&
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
              rawFormat:
                onlyFile === undefined
                  ? guessedFormat
                  : rawFormatFromContentType(contentType),
              ...(onlyFile !== undefined && {
                rawFile: curlFileAt(onlyFile, baseFolder),
                rawFileVariables: false,
              }),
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
    rawText: onlyFile === undefined ? rawText : '',
    variables,
    options: {
      followRedirects,
      verifyTls,
      timeoutMs,
    },
    ...(baseFolder !== undefined && { baseFolder }),
  };
}
