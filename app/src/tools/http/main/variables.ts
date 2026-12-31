import { randomUUID } from 'node:crypto';
import * as path from 'node:path';
import { isRecord } from '../../../lib/shared/objects';
import {
  contentTypeForRawFormat,
  type KeyValueRow,
  type Method,
  type RequestDraft,
  type RequestOptions,
} from '../shared/model';
import {
  firstOutsideTemplates,
  serializePairs,
  splitOutsideTemplates,
  splitUrlParts,
} from '../shared/querySync';

export type VariableEnvironment = {
  readonly now?: Date;
  readonly random?: () => number;
  readonly uuid?: () => string;
};

export type ResolvedHeader = {
  readonly name: string;
  readonly value: string;
};

export type ResolvedMultipartPart = {
  readonly name: string;
  readonly kind: 'text' | 'file';
  readonly value: string;
  readonly contentType: string;
  readonly fileName?: string;
  readonly interpolate?: true;
};

export type ResolvedBody =
  | { readonly kind: 'none' }
  | { readonly kind: 'bytes'; readonly bytes: Buffer }
  | {
      readonly kind: 'file';
      readonly path: string;
      readonly interpolate: boolean;
      readonly graphql?: true;
    }
  | {
      readonly kind: 'multipart';
      readonly parts: readonly ResolvedMultipartPart[];
    };

export type ResolvedRequest = {
  readonly method: Method;
  readonly url: string;
  readonly headers: readonly ResolvedHeader[];
  readonly body: ResolvedBody;
  readonly options: RequestOptions;
  readonly sensitiveHeaders?: readonly string[];
};

const alphabets = {
  alpha: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz',
  alnum: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789',
  lowerAlnum: 'abcdefghijklmnopqrstuvwxyz0123456789',
  hex: '0123456789abcdef',
};

function randomString(
  length: number,
  chars: string,
  rand: () => number,
): string {
  const clamped = Math.max(1, Math.min(4096, Math.trunc(length)));
  let out = '';
  for (let i = 0; i < clamped; i += 1) {
    const idx = Math.min(chars.length - 1, Math.floor(rand() * chars.length));
    out += chars[idx] ?? 'a';
  }
  return out;
}

function randomIntBetween(
  min: number,
  max: number,
  rand: () => number,
): number | undefined {
  if (
    Math.abs(min) > Number.MAX_SAFE_INTEGER ||
    Math.abs(max) > Number.MAX_SAFE_INTEGER
  ) {
    return undefined;
  }
  const low = Math.ceil(Math.min(min, max));
  const high = Math.floor(Math.max(min, max));
  const span = high - low + 1;
  if (low > high || !Number.isFinite(span) || span > Number.MAX_SAFE_INTEGER) {
    return undefined;
  }
  return Math.floor(rand() * span) + low;
}

function shiftDate(base: Date, offset: number, unit: string): Date | undefined {
  const copy = new Date(base.getTime());
  switch (unit) {
    case 'ms':
      copy.setTime(copy.getTime() + offset);
      return copy;
    case 's':
      copy.setTime(copy.getTime() + offset * 1000);
      return copy;
    case 'm':
      copy.setTime(copy.getTime() + offset * 60_000);
      return copy;
    case 'h':
      copy.setTime(copy.getTime() + offset * 3_600_000);
      return copy;
    case 'd':
      copy.setTime(copy.getTime() + offset * 86_400_000);
      return copy;
    case 'w':
      copy.setTime(copy.getTime() + offset * 7 * 86_400_000);
      return copy;
    case 'M':
      copy.setUTCMonth(copy.getUTCMonth() + offset);
      return copy;
    case 'y':
      copy.setUTCFullYear(copy.getUTCFullYear() + offset);
      return copy;
    default:
      return undefined;
  }
}

function padDigits(n: number, digits = 2): string {
  return String(Math.abs(n)).padStart(digits, '0');
}

function formatLocalIso(date: Date): string {
  const offsetMinutes = -date.getTimezoneOffset();
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const hours = padDigits(Math.trunc(Math.abs(offsetMinutes) / 60));
  const minutes = padDigits(Math.abs(offsetMinutes) % 60);
  return `${date.getFullYear()}-${padDigits(date.getMonth() + 1)}-${padDigits(date.getDate())}T${padDigits(date.getHours())}:${padDigits(date.getMinutes())}:${padDigits(date.getSeconds())}.${padDigits(date.getMilliseconds(), 3)}${offsetMinutes === 0 ? 'Z' : `${sign}${hours}:${minutes}`}`;
}

function formatDatetime(
  base: Date,
  args: readonly string[],
  local: boolean,
): string | undefined {
  if (args.length > 3) {
    return undefined;
  }
  const format = (args[0] ?? 'iso8601').toLowerCase();
  if (format !== 'iso8601' && format !== 'rfc1123') {
    return undefined;
  }
  const offset = args[1] !== undefined ? Number(args[1]) : 0;
  if (!Number.isFinite(offset)) {
    return undefined;
  }
  const unit = args[2] ?? 'd';
  const target = shiftDate(base, offset, unit);
  if (target === undefined || Number.isNaN(target.getTime())) {
    return undefined;
  }
  if (format === 'rfc1123') {
    return target.toUTCString();
  }
  return local ? formatLocalIso(target) : target.toISOString();
}

function evaluateDynamic(
  token: string,
  env: VariableEnvironment,
): string | undefined {
  const now = env.now ?? new Date();
  const rand = env.random ?? Math.random;
  const makeUuid = env.uuid ?? randomUUID;

  if (token === '$guid' || token === '$uuid') {
    return makeUuid();
  }
  if (token === '$isoTimestamp') {
    return now.toISOString();
  }
  if (token === '$random.email') {
    return `${randomString(8, alphabets.lowerAlnum, rand)}@example.com`;
  }

  const randomMethod =
    /^\$random\.(integer|alphabetic|alphanumeric|hexadecimal)(?:\(([^)]*)\))?$/.exec(
      token,
    );
  if (randomMethod !== null) {
    const kind = randomMethod[1];
    const rawArgs = (randomMethod[2] ?? '')
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '');
    if (kind === 'integer') {
      if (rawArgs.length > 2) {
        return undefined;
      }
      const min = rawArgs[0] !== undefined ? Number(rawArgs[0]) : 0;
      const max = rawArgs[1] !== undefined ? Number(rawArgs[1]) : 1000;
      if (!Number.isFinite(min) || !Number.isFinite(max)) {
        return undefined;
      }
      const chosen = randomIntBetween(min, max, rand);
      return chosen === undefined ? undefined : String(chosen);
    }
    if (rawArgs.length > 1) {
      return undefined;
    }
    const len = rawArgs[0] !== undefined ? Number(rawArgs[0]) : 10;
    if (!Number.isFinite(len) || len < 1) {
      return undefined;
    }
    if (kind === 'alphabetic') {
      return randomString(len, alphabets.alpha, rand);
    }
    if (kind === 'alphanumeric') {
      return randomString(len, alphabets.alnum, rand);
    }
    return randomString(len, alphabets.hex, rand);
  }

  const parts = token.split(/\s+/);
  const head = parts[0];
  if (head === '$timestamp') {
    if (parts.length > 3) {
      return undefined;
    }
    const offset = parts[1] !== undefined ? Number(parts[1]) : 0;
    if (!Number.isFinite(offset)) {
      return undefined;
    }
    const unit = parts[2] ?? 's';
    const shifted = shiftDate(now, offset, unit);
    return shifted === undefined || Number.isNaN(shifted.getTime())
      ? undefined
      : String(Math.floor(shifted.getTime() / 1000));
  }
  if (head === '$datetime') {
    return formatDatetime(now, parts.slice(1), false);
  }
  if (head === '$localDatetime') {
    return formatDatetime(now, parts.slice(1), true);
  }
  if (head === '$randomInt') {
    if (parts.length > 3) {
      return undefined;
    }
    const min = parts[1] !== undefined ? Number(parts[1]) : 0;
    const max = parts[2] !== undefined ? Number(parts[2]) : 1000;
    if (!Number.isFinite(min) || !Number.isFinite(max)) {
      return undefined;
    }
    const chosen = randomIntBetween(min, max, rand);
    return chosen === undefined ? undefined : String(chosen);
  }
  return undefined;
}

function buildVariableMap(
  variables: readonly KeyValueRow[],
): ReadonlyMap<string, string> {
  const map = new Map<string, string>();
  for (const row of variables) {
    const name = row.name.trim();
    if (row.enabled && name !== '') {
      map.set(name, row.value);
    }
  }
  return map;
}

const maxExpansionSteps = 10_000;
const maxExpandedChars = 1_000_000;

interface ExpansionBudget {
  steps: number;
  chars: number;
}

function expandString(
  input: string,
  variables: ReadonlyMap<string, string>,
  seen: ReadonlySet<string>,
  env: VariableEnvironment,
  budget: ExpansionBudget,
): string {
  if (budget.steps >= maxExpansionSteps || budget.chars >= maxExpandedChars) {
    return input;
  }
  return input.replaceAll(/\{\{([^{}]+)\}\}/g, (whole, inner: string) => {
    if (budget.steps >= maxExpansionSteps || budget.chars >= maxExpandedChars) {
      return whole;
    }
    const name = inner.trim();
    if (name === '') {
      return whole;
    }
    if (name.startsWith('$')) {
      budget.steps += 1;
      const evaluated = evaluateDynamic(name, env);
      if (evaluated === undefined) {
        return whole;
      }
      if (budget.chars + evaluated.length > maxExpandedChars) {
        budget.chars = maxExpandedChars;
        return whole;
      }
      budget.chars += evaluated.length;
      return evaluated;
    }
    if (seen.has(name)) {
      return whole;
    }
    const value = variables.get(name);
    if (value === undefined) {
      return whole;
    }
    if (budget.chars + value.length > maxExpandedChars) {
      budget.chars = maxExpandedChars;
      return whole;
    }
    budget.steps += 1;
    budget.chars += value.length;
    const nextSeen = new Set(seen);
    nextSeen.add(name);
    return expandString(value, variables, nextSeen, env, budget);
  });
}

export function resolveText(
  input: string,
  variables: readonly KeyValueRow[],
  env: VariableEnvironment = {},
): string {
  if (!input.includes('{{')) {
    return input;
  }
  return expandString(input, buildVariableMap(variables), new Set(), env, {
    steps: 0,
    chars: 0,
  });
}

export function encodeGraphqlPayload(raw: string): Buffer {
  const trimmed = raw.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (isRecord(parsed) && typeof parsed.query === 'string') {
        return Buffer.from(trimmed, 'utf8');
      }
    } catch {
      void 0;
    }
  }
  const blankMatches = [...trimmed.matchAll(/\r?\n[ \t]*\r?\n/g)];
  for (let i = blankMatches.length - 1; i >= 0; i -= 1) {
    const match = blankMatches[i];
    if (match === undefined || match.index === undefined) {
      continue;
    }
    const after = trimmed.slice(match.index + match[0].length).trim();
    if (!after.startsWith('{')) {
      continue;
    }
    try {
      const parsedVars: unknown = JSON.parse(after);
      if (isRecord(parsedVars)) {
        const queryPart = trimmed.slice(0, match.index).trim();
        if (queryPart !== '') {
          return Buffer.from(
            JSON.stringify({ query: queryPart, variables: parsedVars }),
            'utf8',
          );
        }
      }
    } catch {
      void 0;
    }
  }
  return Buffer.from(JSON.stringify({ query: trimmed }), 'utf8');
}

function encodeResolvedTemplates(
  rawSegment: string,
  resolve: (text: string) => string,
  encodePlain: boolean,
): string {
  let out = '';
  let last = 0;
  for (const match of rawSegment.matchAll(/\{\{[^{}]+\}\}/g)) {
    const idx = match.index ?? 0;
    if (idx > last) {
      const plain = rawSegment.slice(last, idx);
      out += encodePlain ? encodeURIComponent(plain) : plain;
    }
    const token = match[0];
    const expanded = resolve(token);
    out += expanded === token ? token : encodeURIComponent(expanded);
    last = idx + token.length;
  }
  if (last < rawSegment.length) {
    const tail = rawSegment.slice(last);
    out += encodePlain ? encodeURIComponent(tail) : tail;
  }
  return out;
}

function resolveUrlTemplate(
  rawUrl: string,
  resolve: (text: string) => string,
): string {
  const { base, query, hash } = splitUrlParts(rawUrl);
  const resolvedBase = resolve(base);
  const resolvedHash = resolve(hash);
  const baseParts = splitUrlParts(resolvedBase);
  const effectiveHash = resolvedHash !== '' ? resolvedHash : baseParts.hash;
  if (query === undefined) {
    return baseParts.query === undefined
      ? `${baseParts.base}${effectiveHash}`
      : `${baseParts.base}?${baseParts.query}${effectiveHash}`;
  }
  const resolvedSegments = splitOutsideTemplates(query, '&').map((segment) => {
    const eq = firstOutsideTemplates(segment, '=');
    if (eq === -1) {
      return encodeResolvedTemplates(segment, resolve, false);
    }
    const rawName = segment.slice(0, eq);
    const rawValue = segment.slice(eq + 1);
    return `${encodeResolvedTemplates(rawName, resolve, false)}=${encodeResolvedTemplates(rawValue, resolve, false)}`;
  });
  const joinedQuery = [baseParts.query, resolvedSegments.join('&')]
    .filter((piece) => piece !== undefined && piece !== '')
    .join('&');
  return joinedQuery === ''
    ? `${baseParts.base}${effectiveHash}`
    : `${baseParts.base}?${joinedQuery}${effectiveHash}`;
}

function hasHeader(
  headers: readonly ResolvedHeader[],
  lowerName: string,
): boolean {
  return headers.some((header) => header.name.toLowerCase() === lowerName);
}

function stripHeader(headers: ResolvedHeader[], lowerName: string): void {
  for (let i = headers.length - 1; i >= 0; i -= 1) {
    const header = headers[i];
    if (header !== undefined && header.name.toLowerCase() === lowerName) {
      headers.splice(i, 1);
    }
  }
}

export function resolveRequest(
  draft: RequestDraft,
  env: VariableEnvironment = {},
  literalFiles?: ReadonlySet<string>,
): ResolvedRequest {
  const variables = buildVariableMap(draft.variables);
  const budget: ExpansionBudget = { steps: 0, chars: 0 };
  const resolve = (text: string) =>
    text.includes('{{')
      ? expandString(text, variables, new Set(), env, budget)
      : text;
  let url = resolveUrlTemplate(draft.url.trim(), resolve);

  const headers: ResolvedHeader[] = draft.headers
    .filter((row) => row.enabled)
    .map((row) => ({
      name: resolve(row.name.trim()).trim(),
      value: resolve(row.value),
    }))
    .filter((header) => header.name !== '');
  const sensitiveHeaders: string[] = [];

  if (draft.auth.kind === 'bearer') {
    const token = resolve(draft.auth.token.trim());
    if (token !== '' && !hasHeader(headers, 'authorization')) {
      headers.push({ name: 'Authorization', value: `Bearer ${token}` });
    }
  } else if (draft.auth.kind === 'basic') {
    const username = resolve(draft.auth.username);
    const password = resolve(draft.auth.password);
    if (
      (username !== '' || password !== '') &&
      !hasHeader(headers, 'authorization')
    ) {
      const encoded = Buffer.from(`${username}:${password}`, 'utf8').toString(
        'base64',
      );
      headers.push({ name: 'Authorization', value: `Basic ${encoded}` });
    }
  } else if (draft.auth.kind === 'apiKey') {
    const rawKey = draft.auth.key.trim();
    const key = resolve(rawKey);
    if (key !== '') {
      if (draft.auth.in === 'header') {
        const value = resolve(draft.auth.value);
        sensitiveHeaders.push(key.toLowerCase());
        if (!hasHeader(headers, key.toLowerCase())) {
          headers.push({ name: key, value });
        }
      } else {
        const encodedPair = `${encodeResolvedTemplates(rawKey, resolve, true)}=${encodeResolvedTemplates(draft.auth.value, resolve, true)}`;
        const parts = splitUrlParts(url);
        const joined =
          parts.query === undefined || parts.query === ''
            ? encodedPair
            : `${parts.query}&${encodedPair}`;
        url = `${parts.base}?${joined}${parts.hash}`;
      }
    }
  }

  const resolveFilePath = (rawPath: string): string => {
    if (literalFiles?.has(rawPath) === true) {
      return rawPath;
    }
    const expanded = resolve(rawPath).trim();
    if (
      expanded === '' ||
      draft.baseFolder === undefined ||
      path.isAbsolute(expanded)
    ) {
      return expanded;
    }
    return path.resolve(draft.baseFolder, expanded);
  };

  let body: ResolvedBody = { kind: 'none' };
  if (draft.body.kind === 'urlencoded') {
    const resolvedRows: KeyValueRow[] = draft.body.urlencoded
      .filter((row) => row.enabled)
      .map((row) => ({
        ...row,
        name: resolve(row.name),
        value: resolve(row.value),
      }));
    const serialized = serializePairs(resolvedRows, false);
    body = { kind: 'bytes', bytes: Buffer.from(serialized, 'utf8') };
    if (!hasHeader(headers, 'content-type')) {
      headers.push({
        name: 'Content-Type',
        value: 'application/x-www-form-urlencoded',
      });
    }
  } else if (draft.body.kind === 'multipart') {
    const parts: ResolvedMultipartPart[] = draft.body.multipart
      .filter((row) => row.enabled && row.name.trim() !== '')
      .map((row) => {
        const resolvedValue =
          row.kind === 'file' ? resolveFilePath(row.value) : resolve(row.value);
        const resolvedFileName =
          row.fileName !== undefined
            ? row.kind === 'file' && literalFiles?.has(row.value) === true
              ? row.fileName
              : resolve(row.fileName)
            : row.kind === 'file' &&
                row.inferFileName === true &&
                resolvedValue !== ''
              ? path.basename(resolvedValue)
              : undefined;
        return {
          name: resolve(row.name.trim()),
          kind: row.kind,
          value: resolvedValue,
          contentType: resolve(row.contentType.trim()),
          ...(resolvedFileName !== undefined && { fileName: resolvedFileName }),
          ...(row.fileVariables === true && { interpolate: true as const }),
        };
      });
    stripHeader(headers, 'content-type');
    stripHeader(headers, 'content-length');
    body = { kind: 'multipart', parts };
  } else if (draft.body.kind === 'raw') {
    const existingCt =
      headers.find((h) => h.name.toLowerCase() === 'content-type')?.value ?? '';
    const wantsGraphqlEnvelope =
      draft.body.rawFormat === 'graphql' &&
      !/application\/graphql/i.test(existingCt);
    if (wantsGraphqlEnvelope) {
      stripHeader(headers, 'content-length');
    }
    if (draft.body.rawFile !== undefined && draft.rawText.trim() === '') {
      body = {
        kind: 'file',
        path: resolveFilePath(draft.body.rawFile),
        interpolate: draft.body.rawFileVariables === true,
        ...(wantsGraphqlEnvelope && { graphql: true as const }),
      };
      if (!hasHeader(headers, 'content-type')) {
        headers.push({
          name: 'Content-Type',
          value: wantsGraphqlEnvelope
            ? 'application/json'
            : contentTypeForRawFormat(draft.body.rawFormat),
        });
      }
    } else {
      const text = resolve(draft.rawText);
      if (text.length === 0) {
        body = { kind: 'none' };
      } else if (wantsGraphqlEnvelope) {
        body = { kind: 'bytes', bytes: encodeGraphqlPayload(text) };
        if (!hasHeader(headers, 'content-type')) {
          headers.push({ name: 'Content-Type', value: 'application/json' });
        }
      } else {
        body = { kind: 'bytes', bytes: Buffer.from(text, 'utf8') };
        if (!hasHeader(headers, 'content-type')) {
          headers.push({
            name: 'Content-Type',
            value: contentTypeForRawFormat(draft.body.rawFormat),
          });
        }
      }
    }
  }

  return {
    method: draft.method,
    url,
    headers,
    body,
    options: draft.options,
    ...(sensitiveHeaders.length > 0 && { sensitiveHeaders }),
  };
}
