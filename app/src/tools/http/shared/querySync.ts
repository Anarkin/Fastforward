import type { KeyValueRow } from './model';

const idsOfThisLoad = Math.random().toString(36).slice(2, 10);

let generatedIds = 0;

export function nextRowId(prefix = 'row'): string {
  generatedIds += 1;
  return `${prefix}-${idsOfThisLoad}-${generatedIds}`;
}

export function templateEndAt(input: string, index: number): number {
  if (input[index] !== '{' || input[index + 1] !== '{') {
    return -1;
  }
  for (let j = index + 2; j + 1 < input.length; j += 1) {
    const ch = input[j];
    if (ch === '\r' || ch === '\n' || (ch === '{' && input[j + 1] === '{')) {
      return -1;
    }
    if (ch === '}' && input[j + 1] === '}') {
      return j + 1;
    }
  }
  return -1;
}

export function splitUrlParts(url: string): {
  readonly base: string;
  readonly query: string | undefined;
  readonly hash: string;
} {
  let queryAt = -1;
  let hashAt = -1;
  for (let i = 0; i < url.length; i += 1) {
    const end = templateEndAt(url, i);
    if (end !== -1) {
      i = end;
      continue;
    }
    if (url[i] === '#') {
      hashAt = i;
      break;
    }
    if (url[i] === '?' && queryAt === -1) {
      queryAt = i;
    }
  }
  const queryEnd = hashAt === -1 ? url.length : hashAt;
  return {
    base: url.slice(0, queryAt === -1 ? queryEnd : queryAt),
    query: queryAt === -1 ? undefined : url.slice(queryAt + 1, queryEnd),
    hash: hashAt === -1 ? '' : url.slice(hashAt),
  };
}

export function splitOutsideTemplates(
  input: string,
  delimiter: string,
): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let i = 0; i < input.length; i += 1) {
    const end = templateEndAt(input, i);
    if (end !== -1) {
      i = end;
      continue;
    }
    if (input[i] === delimiter) {
      parts.push(input.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(input.slice(start));
  return parts;
}

export function firstOutsideTemplates(input: string, target: string): number {
  for (let i = 0; i < input.length; i += 1) {
    const end = templateEndAt(input, i);
    if (end !== -1) {
      i = end;
      continue;
    }
    if (input[i] === target) {
      return i;
    }
  }
  return -1;
}

function mapOutsideTemplates(
  input: string,
  transform: (plain: string) => string,
): string {
  let result = '';
  let last = 0;
  const pattern = /\{\{[^{}]*\}\}/g;
  for (const match of input.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) {
      result += transform(input.slice(last, index));
    }
    result += match[0];
    last = index + match[0].length;
  }
  if (last < input.length) {
    result += transform(input.slice(last));
  }
  return result;
}

function safeDecodePlain(plain: string): string {
  const withSpaces = plain.replaceAll('+', ' ');
  try {
    return decodeURIComponent(withSpaces);
  } catch {
    return withSpaces.replaceAll(/%[0-9A-Fa-f]{2}/g, (seq) => {
      try {
        return decodeURIComponent(seq);
      } catch {
        return seq;
      }
    });
  }
}

function decodeQueryToken(raw: string): string {
  return mapOutsideTemplates(raw, safeDecodePlain);
}

export function encodeQueryToken(raw: string): string {
  return mapOutsideTemplates(raw, encodeURIComponent);
}

export function parsePairString(
  query: string,
  makeId: () => string = () => nextRowId('param'),
): KeyValueRow[] {
  if (query === '') {
    return [];
  }
  const rows: KeyValueRow[] = [];
  for (const segment of splitOutsideTemplates(query, '&')) {
    if (segment === '') {
      continue;
    }
    const eq = firstOutsideTemplates(segment, '=');
    const rawName = eq === -1 ? segment : segment.slice(0, eq);
    const rawValue = eq === -1 ? '' : segment.slice(eq + 1);
    rows.push({
      id: makeId(),
      enabled: true,
      name: decodeQueryToken(rawName),
      value: decodeQueryToken(rawValue),
    });
  }
  return rows;
}

export function serializePairs(
  rows: readonly KeyValueRow[],
  preserveTemplates = true,
): string {
  const encode = preserveTemplates ? encodeQueryToken : encodeURIComponent;
  return rows
    .filter((row) => row.enabled && (row.name !== '' || row.value !== ''))
    .map((row) => `${encode(row.name)}=${encode(row.value)}`)
    .join('&');
}

export function paramsFromUrl(
  url: string,
  makeId: () => string = () => nextRowId('param'),
): KeyValueRow[] {
  const { query } = splitUrlParts(url);
  return query === undefined ? [] : parsePairString(query, makeId);
}

export function urlFromParams(
  url: string,
  params: readonly KeyValueRow[],
): string {
  const { base, hash } = splitUrlParts(url);
  const query = serializePairs(params);
  return query === '' ? `${base}${hash}` : `${base}?${query}${hash}`;
}

export function syncParamsFromUrl(
  url: string,
  previous: readonly KeyValueRow[],
  makeId: () => string = () => nextRowId('param'),
): readonly KeyValueRow[] {
  const parsed = paramsFromUrl(url, makeId);
  let enabledCursor = 0;
  const result: KeyValueRow[] = [];
  for (const row of previous) {
    if (!row.enabled) {
      result.push(row);
      continue;
    }
    const next = parsed[enabledCursor];
    enabledCursor += 1;
    if (next !== undefined) {
      result.push({
        id: row.id,
        enabled: true,
        name: next.name,
        value: next.value,
      });
    }
  }
  for (let i = enabledCursor; i < parsed.length; i += 1) {
    const extra = parsed[i];
    if (extra !== undefined) {
      result.push(extra);
    }
  }
  if (
    result.length === previous.length &&
    result.every((row, idx) => {
      const prev = previous[idx];
      return (
        prev !== undefined &&
        prev.id === row.id &&
        prev.enabled === row.enabled &&
        prev.name === row.name &&
        prev.value === row.value
      );
    })
  ) {
    return previous;
  }
  return result;
}
