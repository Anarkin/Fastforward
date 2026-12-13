import { isRecord, isUnknownArray } from '../../../lib/shared/objects';

export const methods = [
  'GET',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
  'HEAD',
  'OPTIONS',
  'TRACE',
] as const;

export type Method = (typeof methods)[number];

export function isMethod(value: unknown): value is Method {
  return (
    typeof value === 'string' && (methods as readonly string[]).includes(value)
  );
}

export const rawFormats = ['json', 'xml', 'graphql', 'html', 'text'] as const;

export type RawFormat = (typeof rawFormats)[number];

function isRawFormat(value: unknown): value is RawFormat {
  return (
    typeof value === 'string' &&
    (rawFormats as readonly string[]).includes(value)
  );
}

export const bodyKinds = ['none', 'raw', 'urlencoded', 'multipart'] as const;

export type BodyKind = (typeof bodyKinds)[number];

function isBodyKind(value: unknown): value is BodyKind {
  return (
    typeof value === 'string' &&
    (bodyKinds as readonly string[]).includes(value)
  );
}

export type KeyValueRow = {
  readonly id: string;
  readonly enabled: boolean;
  readonly name: string;
  readonly value: string;
};

export type MultipartKind = 'text' | 'file';

export type MultipartRow = {
  readonly id: string;
  readonly enabled: boolean;
  readonly name: string;
  readonly kind: MultipartKind;
  readonly value: string;
  readonly contentType: string;
  readonly fileName?: string;
  readonly inferFileName?: true;
  readonly fileVariables?: true;
};

export type AuthConfig =
  | { readonly kind: 'none' }
  | { readonly kind: 'bearer'; readonly token: string }
  | {
      readonly kind: 'basic';
      readonly username: string;
      readonly password: string;
    }
  | {
      readonly kind: 'apiKey';
      readonly in: 'header' | 'query';
      readonly key: string;
      readonly value: string;
    };

export type BodyConfig = {
  readonly kind: BodyKind;
  readonly rawFormat: RawFormat;
  readonly rawFile?: string;
  readonly rawFileVariables?: boolean;
  readonly urlencoded: readonly KeyValueRow[];
  readonly multipart: readonly MultipartRow[];
};

export type RequestOptions = {
  readonly followRedirects: boolean;
  readonly verifyTls: boolean;
  readonly timeoutMs: number;
};

export type RequestDraft = {
  readonly title: string;
  readonly method: Method;
  readonly url: string;
  readonly params: readonly KeyValueRow[];
  readonly headers: readonly KeyValueRow[];
  readonly auth: AuthConfig;
  readonly body: BodyConfig;
  readonly rawText: string;
  readonly variables: readonly KeyValueRow[];
  readonly options: RequestOptions;
  readonly baseFolder?: string;
};

export const defaultTimeoutMs = 30_000;
export const maxTimeoutMs = 3_600_000;
export const maxDraftTextLength = 10 * 1024 * 1024;
export const maxTotalDraftChars = 12 * 1024 * 1024;
const maxFieldLength = 64 * 1024;
const maxTableRows = 1000;

interface DraftCharBudget {
  chars: number;
}

export function withoutFile({
  fileName: _name,
  inferFileName: _infers,
  fileVariables: _variables,
  ...row
}: MultipartRow): Omit<
  MultipartRow,
  'fileName' | 'inferFileName' | 'fileVariables'
> {
  return row;
}

export function emptyRequestDraft(): RequestDraft {
  return {
    title: '',
    method: 'GET',
    url: '',
    params: [],
    headers: [],
    auth: { kind: 'none' },
    body: {
      kind: 'none',
      rawFormat: 'json',
      urlencoded: [],
      multipart: [],
    },
    rawText: '',
    variables: [],
    options: {
      followRedirects: true,
      verifyTls: true,
      timeoutMs: defaultTimeoutMs,
    },
  };
}

export function contentTypeForRawFormat(format: RawFormat): string {
  switch (format) {
    case 'json':
    case 'graphql':
      return 'application/json';
    case 'xml':
      return 'application/xml';
    case 'html':
      return 'text/html';
    case 'text':
      return 'text/plain';
    default:
      return format satisfies never;
  }
}

export function rawFormatFromContentType(
  contentType: string | undefined,
  bodyText = '',
): RawFormat {
  const mime = (contentType ?? '').split(';')[0]?.trim() ?? '';
  if (/graphql/i.test(mime)) {
    return 'graphql';
  }
  if (/json/i.test(mime)) {
    return 'json';
  }
  if (/html/i.test(mime)) {
    return 'html';
  }
  if (/xml/i.test(mime)) {
    return 'xml';
  }
  if (mime === '') {
    const trimmed = bodyText.trimStart();
    if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
      return 'json';
    }
    if (/^<!doctype\s+html|^<html\b/i.test(trimmed)) {
      return 'html';
    }
    if (trimmed.startsWith('<')) {
      return 'xml';
    }
  }
  return 'text';
}

export function languageForContentType(
  contentType: string | undefined,
  bodyText = '',
): string {
  const mime = (contentType ?? '').split(';')[0]?.trim() ?? '';
  if (/graphql/i.test(mime)) {
    return 'graphql';
  }
  if (/json/i.test(mime)) {
    return 'json';
  }
  if (/html/i.test(mime)) {
    return 'html';
  }
  if (/xml|svg/i.test(mime)) {
    return 'xml';
  }
  if (/javascript|ecmascript/i.test(mime)) {
    return 'javascript';
  }
  if (/^text\/css$/i.test(mime)) {
    return 'css';
  }
  if (/yaml|yml/i.test(mime)) {
    return 'yaml';
  }
  if (/markdown/i.test(mime)) {
    return 'markdown';
  }
  const guessed = rawFormatFromContentType(undefined, bodyText);
  return guessed === 'text' ? 'plaintext' : guessed;
}

export function tabTitleOf(
  draft: Pick<RequestDraft, 'title' | 'method' | 'url'>,
  fallback: string,
): string {
  const title = draft.title.trim();
  if (title !== '') {
    return `${draft.method} ${title}`;
  }
  const rawUrl = draft.url.trim();
  if (rawUrl === '') {
    return fallback;
  }
  const stripped = rawUrl.replace(/^https?:\/\//i, '');
  return `${draft.method} ${stripped || rawUrl}`;
}

function boundedString(
  value: unknown,
  max: number,
  budget?: DraftCharBudget,
): string | undefined {
  if (typeof value !== 'string' || value.length > max) {
    return undefined;
  }
  if (budget !== undefined) {
    budget.chars += value.length;
    if (budget.chars > maxTotalDraftChars) {
      return undefined;
    }
  }
  return value;
}

function decodeKeyValueRow(
  value: unknown,
  budget: DraftCharBudget,
  maxValueLength = maxFieldLength,
): KeyValueRow | undefined {
  if (!isRecord(value) || typeof value.enabled !== 'boolean') {
    return undefined;
  }
  const id = boundedString(value.id, 256, budget);
  const name = boundedString(value.name, maxFieldLength, budget);
  const val = boundedString(value.value, maxValueLength, budget);
  if (id === undefined || name === undefined || val === undefined) {
    return undefined;
  }
  return { id, enabled: value.enabled, name, value: val };
}

function decodeMultipartRow(
  value: unknown,
  budget: DraftCharBudget,
): MultipartRow | undefined {
  if (
    !isRecord(value) ||
    typeof value.enabled !== 'boolean' ||
    (value.kind !== 'text' && value.kind !== 'file')
  ) {
    return undefined;
  }
  const id = boundedString(value.id, 256, budget);
  const name = boundedString(value.name, maxFieldLength, budget);
  const val = boundedString(value.value, maxDraftTextLength, budget);
  const contentType = boundedString(value.contentType, 1024, budget);
  const fileName =
    value.fileName === undefined
      ? undefined
      : boundedString(value.fileName, 1024, budget);
  if (
    id === undefined ||
    name === undefined ||
    val === undefined ||
    contentType === undefined ||
    (value.fileName !== undefined && fileName === undefined) ||
    (value.inferFileName !== undefined && value.inferFileName !== true) ||
    (value.fileVariables !== undefined && value.fileVariables !== true)
  ) {
    return undefined;
  }
  return {
    id,
    enabled: value.enabled,
    name,
    kind: value.kind,
    value: val,
    contentType,
    ...(fileName !== undefined && { fileName }),
    ...(value.inferFileName === true && { inferFileName: true as const }),
    ...(value.fileVariables === true && { fileVariables: true as const }),
  };
}

function decodeAuthConfig(
  value: unknown,
  budget: DraftCharBudget,
): AuthConfig | undefined {
  if (!isRecord(value) || typeof value.kind !== 'string') {
    return undefined;
  }
  switch (value.kind) {
    case 'none':
      return { kind: 'none' };
    case 'bearer': {
      const token = boundedString(value.token, maxFieldLength, budget);
      return token === undefined ? undefined : { kind: 'bearer', token };
    }
    case 'basic': {
      const username = boundedString(value.username, maxFieldLength, budget);
      const password = boundedString(value.password, maxFieldLength, budget);
      return username === undefined || password === undefined
        ? undefined
        : { kind: 'basic', username, password };
    }
    case 'apiKey': {
      if (value.in !== 'header' && value.in !== 'query') {
        return undefined;
      }
      const key = boundedString(value.key, maxFieldLength, budget);
      const val = boundedString(value.value, maxFieldLength, budget);
      return key === undefined || val === undefined
        ? undefined
        : { kind: 'apiKey', in: value.in, key, value: val };
    }
    default:
      return undefined;
  }
}

function decodeBodyConfig(
  value: unknown,
  budget: DraftCharBudget,
): BodyConfig | undefined {
  if (
    !isRecord(value) ||
    !isBodyKind(value.kind) ||
    !isRawFormat(value.rawFormat) ||
    !isUnknownArray(value.urlencoded) ||
    value.urlencoded.length > maxTableRows ||
    !isUnknownArray(value.multipart) ||
    value.multipart.length > maxTableRows
  ) {
    return undefined;
  }
  const rawFile =
    value.rawFile === undefined
      ? undefined
      : boundedString(value.rawFile, maxFieldLength, budget);
  if (value.rawFile !== undefined && rawFile === undefined) {
    return undefined;
  }
  if (
    value.rawFileVariables !== undefined &&
    typeof value.rawFileVariables !== 'boolean'
  ) {
    return undefined;
  }
  const urlencoded: KeyValueRow[] = [];
  for (const row of value.urlencoded) {
    const decoded = decodeKeyValueRow(row, budget, maxDraftTextLength);
    if (decoded === undefined) {
      return undefined;
    }
    urlencoded.push(decoded);
  }
  const multipart: MultipartRow[] = [];
  for (const row of value.multipart) {
    const decoded = decodeMultipartRow(row, budget);
    if (decoded === undefined) {
      return undefined;
    }
    multipart.push(decoded);
  }
  return {
    kind: value.kind,
    rawFormat: value.rawFormat,
    ...(rawFile !== undefined && { rawFile }),
    ...(value.rawFileVariables !== undefined && {
      rawFileVariables: value.rawFileVariables,
    }),
    urlencoded,
    multipart,
  };
}

function decodeRequestOptions(value: unknown): RequestOptions | undefined {
  if (
    !isRecord(value) ||
    typeof value.followRedirects !== 'boolean' ||
    typeof value.verifyTls !== 'boolean' ||
    typeof value.timeoutMs !== 'number' ||
    !Number.isFinite(value.timeoutMs) ||
    value.timeoutMs < 0 ||
    value.timeoutMs > maxTimeoutMs
  ) {
    return undefined;
  }
  return {
    followRedirects: value.followRedirects,
    verifyTls: value.verifyTls,
    timeoutMs: Math.trunc(value.timeoutMs),
  };
}

export function decodeRequestDraft(value: unknown): RequestDraft | undefined {
  if (
    !isRecord(value) ||
    !isMethod(value.method) ||
    !isUnknownArray(value.params) ||
    value.params.length > maxTableRows ||
    !isUnknownArray(value.headers) ||
    value.headers.length > maxTableRows ||
    !isUnknownArray(value.variables) ||
    value.variables.length > maxTableRows
  ) {
    return undefined;
  }
  const budget: DraftCharBudget = { chars: 0 };
  const title = boundedString(value.title, 2048, budget);
  const url = boundedString(value.url, maxFieldLength, budget);
  const rawText = boundedString(value.rawText, maxDraftTextLength, budget);
  const auth = decodeAuthConfig(value.auth, budget);
  const body = decodeBodyConfig(value.body, budget);
  const options = decodeRequestOptions(value.options);
  const baseFolder =
    value.baseFolder === undefined
      ? undefined
      : boundedString(value.baseFolder, maxFieldLength, budget);
  if (
    title === undefined ||
    url === undefined ||
    rawText === undefined ||
    auth === undefined ||
    body === undefined ||
    options === undefined ||
    (value.baseFolder !== undefined && baseFolder === undefined)
  ) {
    return undefined;
  }
  const params: KeyValueRow[] = [];
  for (const row of value.params) {
    const decoded = decodeKeyValueRow(row, budget);
    if (decoded === undefined) {
      return undefined;
    }
    params.push(decoded);
  }
  const headers: KeyValueRow[] = [];
  for (const row of value.headers) {
    const decoded = decodeKeyValueRow(row, budget);
    if (decoded === undefined) {
      return undefined;
    }
    headers.push(decoded);
  }
  const variables: KeyValueRow[] = [];
  for (const row of value.variables) {
    const decoded = decodeKeyValueRow(row, budget);
    if (decoded === undefined) {
      return undefined;
    }
    variables.push(decoded);
  }
  return {
    title,
    method: value.method,
    url,
    params,
    headers,
    auth,
    body,
    rawText,
    variables,
    options,
    ...(baseFolder !== undefined && { baseFolder }),
  };
}
