import * as path from 'node:path';
import {
  defaultTimeoutMs,
  isMethod,
  maxTimeoutMs,
  rawFormatFromContentType,
  type AuthConfig,
  type BodyConfig,
  type KeyValueRow,
  type Method,
  type MultipartRow,
  type RequestDraft,
  type RequestOptions,
} from '../shared/model';
import {
  nextRowId,
  paramsFromUrl,
  parsePairString,
  splitUrlParts,
  templateEndAt,
} from '../shared/querySync';
import { parseAuthorizationHeader, parseCurlBlock } from './curlParser';

type BlockSlice = {
  readonly title: string;
  readonly start: number;
  readonly end: number;
  readonly lines: readonly string[];
  readonly variables: readonly KeyValueRow[];
};

const variableLinePattern = /^\s*@([A-Za-z0-9_.-]+)\s*=\s*(.*?)\s*$/;
const separatorPattern = /^\s*#{3,}(?:\s+(.*?))?\s*$/;

function splitLinesWithOffsets(text: string): {
  readonly raw: string;
  readonly start: number;
  readonly end: number;
}[] {
  const result: {
    readonly raw: string;
    readonly start: number;
    readonly end: number;
  }[] = [];
  let lineStart = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '\n') {
      const rawEnd = i > lineStart && text[i - 1] === '\r' ? i - 1 : i;
      result.push({
        raw: text.slice(lineStart, rawEnd),
        start: lineStart,
        end: i + 1,
      });
      lineStart = i + 1;
    }
  }
  if (lineStart <= text.length) {
    const rawEnd =
      text.length > lineStart && text[text.length - 1] === '\r'
        ? text.length - 1
        : text.length;
    result.push({
      raw: text.slice(lineStart, rawEnd),
      start: lineStart,
      end: text.length,
    });
  }
  return result;
}

function snapshotVariables(
  varEntries: ReadonlyMap<string, string>,
): KeyValueRow[] {
  return [...varEntries.entries()].map(([name, value]) => ({
    id: nextRowId('var'),
    enabled: true,
    name,
    value,
  }));
}

function collectBlocks(text: string): readonly BlockSlice[] {
  const lines = splitLinesWithOffsets(text);
  const blocks: BlockSlice[] = [];
  const varEntries = new Map<string, string>();

  let currentTitle = '';
  let currentStart = 0;
  let currentLines: string[] = [];
  let inScript = false;
  let pastHeaders = false;
  let sawRequestLine = false;
  let sawBodyContent = false;
  let afterBlank = true;
  let markdown = false;
  let trailingVars: {
    readonly lineIndex: number;
    readonly name: string;
    readonly value: string;
  }[] = [];

  const flushBlock = (endOffset: number) => {
    const snapshot = snapshotVariables(varEntries);
    let blockLines = currentLines;
    if (pastHeaders && !sawBodyContent && trailingVars.length > 0) {
      const stripIndices = new Set(trailingVars.map((item) => item.lineIndex));
      blockLines = currentLines.filter((_, idx) => !stripIndices.has(idx));
      for (const item of trailingVars) {
        varEntries.set(item.name, item.value);
      }
    }
    blocks.push({
      title: currentTitle,
      start: currentStart,
      end: endOffset,
      lines: blockLines,
      variables: snapshot,
    });
  };

  for (const line of lines) {
    const sep = separatorPattern.exec(line.raw);
    if (sep !== null && !inScript) {
      if (currentLines.length > 0 || blocks.length > 0) {
        flushBlock(line.start);
      }
      currentTitle = (sep[1] ?? '').trim();
      currentStart = line.start;
      currentLines = [];
      pastHeaders = false;
      sawRequestLine = false;
      sawBodyContent = false;
      afterBlank = true;
      markdown = false;
      trailingVars = [];
      continue;
    }

    const trimmed = line.raw.trim();
    const isAfterBlank: boolean = afterBlank;
    afterBlank = trimmed === '';
    if (!inScript && /^[<>]\s*\{%/.test(trimmed)) {
      afterBlank = isAfterBlank;
      if (!trimmed.includes('%}')) {
        inScript = true;
      }
    } else if (inScript) {
      afterBlank = isAfterBlank;
      if (trimmed.includes('%}')) {
        inScript = false;
      }
    } else if (
      refersToScript(trimmed, {
        beforeRequest: !sawRequestLine,
        afterBlank: isAfterBlank,
        markdown,
      })
    ) {
      afterBlank = isAfterBlank;
      currentLines.push(line.raw);
      continue;
    } else if (!pastHeaders) {
      markdown ||= markdownHeader.test(trimmed);
      const varMatch = variableLinePattern.exec(line.raw);
      if (varMatch !== null && varMatch[1] !== undefined) {
        varEntries.set(varMatch[1], varMatch[2] ?? '');
      } else if (sawRequestLine && trimmed === '') {
        pastHeaders = true;
      } else if (
        !sawRequestLine &&
        trimmed !== '' &&
        !trimmed.startsWith('#') &&
        !trimmed.startsWith('//')
      ) {
        sawRequestLine = true;
      }
    } else if (
      trimmed !== '' &&
      !trimmed.startsWith('#') &&
      !trimmed.startsWith('//')
    ) {
      const varMatch = variableLinePattern.exec(line.raw);
      if (varMatch !== null && varMatch[1] !== undefined && !sawBodyContent) {
        trailingVars.push({
          lineIndex: currentLines.length,
          name: varMatch[1],
          value: varMatch[2] ?? '',
        });
      } else {
        sawBodyContent = true;
        trailingVars = [];
      }
    }

    currentLines.push(line.raw);
  }

  flushBlock(text.length);

  return blocks;
}

const scriptHandling = /^>\s+[^\s"'`]+\.(?:js|mjs|cjs|ts)$/i;
const scriptBefore = /^<\s+\S.*\.(?:js|mjs|cjs|ts)$/i;
const responseKept = /^<>\s+[^\s"'`]+\.\w+$/;
const responseRedirect =
  /^>>!?\s+(?:[^\s"'`]+|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')$/;
const markdownHeader = /^content-type\s*:\s*text\/markdown\b/i;

interface LinePlace {
  readonly beforeRequest: boolean;
  readonly afterBlank: boolean;
  readonly markdown: boolean;
}

function refersToScript(
  trimmed: string,
  { beforeRequest, afterBlank, markdown }: LinePlace,
): boolean {
  const refers =
    scriptHandling.test(trimmed) ||
    responseKept.test(trimmed) ||
    responseRedirect.test(trimmed);
  return beforeRequest
    ? refers || scriptBefore.test(trimmed)
    : refers && afterBlank && !markdown;
}

const isRequestContent = (trimmed: string): boolean =>
  trimmed !== '' &&
  !trimmed.startsWith('#') &&
  !trimmed.startsWith('//') &&
  !variableLinePattern.test(trimmed);

function stripScriptsAndRedirects(lines: readonly string[]): string[] {
  const cleaned: string[] = [];
  const markdown = lines.some((line) => markdownHeader.test(line.trim()));
  let inScript = false;
  let beforeRequest = true;
  let afterBlank = true;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!inScript && /^[<>]\s*\{%/.test(trimmed)) {
      if (!trimmed.includes('%}')) {
        inScript = true;
      }
      continue;
    }
    if (inScript) {
      if (trimmed.includes('%}')) {
        inScript = false;
      }
      continue;
    }
    if (refersToScript(trimmed, { beforeRequest, afterBlank, markdown })) {
      continue;
    }
    afterBlank = trimmed === '';
    if (isRequestContent(trimmed)) {
      beforeRequest = false;
    }
    cleaned.push(line);
  }
  return cleaned;
}

function resolveFileInclude(rawPath: string, baseFolder?: string): string {
  const cleaned = rawPath.trim().replace(/^(['"])(.*)\1$/, '$2');
  if (baseFolder === undefined || cleaned.includes('{{')) {
    return cleaned;
  }
  return path.resolve(baseFolder, cleaned);
}

function escapeRegExp(value: string): string {
  return value.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseMultipartBody(
  bodyText: string,
  boundary: string,
  baseFolder?: string,
): MultipartRow[] {
  const delimiterPattern = new RegExp(
    `(?:^|\\r?\\n)--${escapeRegExp(boundary)}(?=(?:--)?[ \\t]*(?:\\r?\\n|$))`,
    'g',
  );
  const rawSegments = bodyText.split(delimiterPattern);
  const rows: MultipartRow[] = [];
  for (const segment of rawSegments.slice(1)) {
    if (segment.startsWith('--')) {
      break;
    }
    const cleanedSegment = segment.replace(/^[ \t]*\r?\n/, '');
    if (cleanedSegment.trim() === '') {
      continue;
    }
    const partLines = cleanedSegment.split(/\r?\n/);
    let blankAt = partLines.findIndex((line) => line.trim() === '');
    if (blankAt === -1) {
      blankAt = partLines.length;
    }
    const headerLines = partLines.slice(0, blankAt);
    const contentText = partLines.slice(blankAt + 1).join('\n');

    let name = '';
    let fileName: string | undefined;
    let contentType = '';
    for (const hLine of headerLines) {
      const colon = hLine.indexOf(':');
      if (colon === -1) {
        continue;
      }
      const hName = hLine.slice(0, colon).trim().toLowerCase();
      const hValue = hLine.slice(colon + 1).trim();
      if (hName === 'content-disposition') {
        const nameMatch = /\bname="([^"]*)"|\bname=([^;\s]+)/i.exec(hValue);
        if (nameMatch !== null) {
          name = nameMatch[1] ?? nameMatch[2] ?? '';
        }
        const fileMatch = /\bfilename="([^"]*)"|\bfilename=([^;\s]+)/i.exec(
          hValue,
        );
        if (fileMatch !== null) {
          fileName = fileMatch[1] ?? fileMatch[2];
        }
      } else if (hName === 'content-type') {
        contentType = hValue;
      }
    }

    const fileInclude = /^<(@[A-Za-z0-9_-]*)?\s+(.+)$/.exec(contentText.trim());
    if (fileInclude !== null && fileInclude[2] !== undefined) {
      const resolved = resolveFileInclude(fileInclude[2], baseFolder);
      rows.push({
        id: nextRowId('part'),
        enabled: true,
        name,
        kind: 'file',
        value: resolved,
        contentType,
        ...(fileName !== undefined && { fileName }),
        ...(fileInclude[1] !== undefined && { fileVariables: true as const }),
      });
    } else {
      rows.push({
        id: nextRowId('part'),
        enabled: true,
        name,
        kind: 'text',
        value: contentText,
        contentType,
        ...(fileName !== undefined && { fileName }),
      });
    }
  }
  return rows;
}

function parseDirectiveTimeout(value: string): number | undefined {
  const match = /^(\d+(?:\.\d+)?)(?:\s*(ms|s|m))?$/i.exec(value.trim());
  if (match === null || match[1] === undefined) {
    return undefined;
  }
  const amount = Number(match[1]);
  if (!Number.isFinite(amount)) {
    return undefined;
  }
  const unit = (match[2] ?? 'ms').toLowerCase();
  const rawMs =
    unit === 's'
      ? Math.round(amount * 1000)
      : unit === 'm'
        ? Math.round(amount * 60_000)
        : Math.round(amount);
  return Math.max(0, Math.min(maxTimeoutMs, rawMs));
}

function hasSpaceOutsideTemplates(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const end = templateEndAt(value, i);
    if (end !== -1) {
      i = end;
      continue;
    }
    if (/\s/.test(value[i] ?? '')) {
      return true;
    }
  }
  return false;
}

function parseRequestLine(
  trimmed: string,
): { readonly method: Method; readonly url: string } | undefined {
  const withoutVersion = trimmed.replace(/\s+HTTP\/[\d.]+$/i, '');
  const explicit =
    /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS|TRACE)\s+(.+)$/i.exec(
      withoutVersion,
    );
  if (
    explicit !== null &&
    explicit[1] !== undefined &&
    explicit[2] !== undefined
  ) {
    const upper = explicit[1].toUpperCase();
    const urlPart = explicit[2].trim();
    if (
      isMethod(upper) &&
      urlPart !== '' &&
      !hasSpaceOutsideTemplates(urlPart)
    ) {
      return { method: upper, url: urlPart };
    }
  }
  if (
    /^(?:https?:\/\/|\{\{|\/)/i.test(withoutVersion) &&
    !hasSpaceOutsideTemplates(withoutVersion)
  ) {
    return { method: 'GET', url: withoutVersion };
  }
  return undefined;
}

function isBodyCommentLine(line: string): boolean {
  const t = line.trim();
  return t.startsWith('#') || t.startsWith('//');
}

function parseBlock(
  block: BlockSlice,
  variables: readonly KeyValueRow[],
  baseFolder?: string,
  defaultOptions?: Partial<RequestOptions>,
): RequestDraft | undefined {
  const lines = stripScriptsAndRedirects(block.lines);
  let title = block.title;
  let followRedirects = defaultOptions?.followRedirects ?? true;
  let verifyTls = defaultOptions?.verifyTls ?? true;
  let timeoutMs = defaultOptions?.timeoutMs ?? defaultTimeoutMs;
  let index = 0;

  while (index < lines.length) {
    const raw = lines[index] ?? '';
    const trimmed = raw.trim();
    if (trimmed === '' || variableLinePattern.test(raw)) {
      index += 1;
      continue;
    }
    const directive =
      /^(?:#|\/\/)\s*@([A-Za-z0-9_-]+)(?:(?:\s*=\s*|\s+)(.*))?$/.exec(trimmed);
    if (directive !== null && directive[1] !== undefined) {
      const key = directive[1].toLowerCase();
      const rest = (directive[2] ?? '').trim();
      if (key === 'name' && title === '' && rest !== '') {
        title = rest;
      } else if (key === 'no-redirect') {
        followRedirects = false;
      } else if (key === 'no-tls-verify' || key === 'no-verify-tls') {
        verifyTls = false;
      } else if (key === 'no-timeout') {
        timeoutMs = 0;
      } else if (key === 'timeout') {
        const parsed = parseDirectiveTimeout(rest);
        if (parsed !== undefined) {
          timeoutMs = parsed;
        }
      }
      index += 1;
      continue;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      index += 1;
      continue;
    }
    break;
  }

  if (index >= lines.length) {
    return undefined;
  }

  const firstActive = (lines[index] ?? '').trim();
  if (/^curl\s+/i.test(firstActive)) {
    return parseCurlBlock(
      title,
      lines.slice(index).join('\n'),
      variables,
      { followRedirects, verifyTls, timeoutMs },
      baseFolder,
    );
  }

  const reqLine = parseRequestLine(firstActive);
  if (reqLine === undefined) {
    return undefined;
  }
  let url = reqLine.url;
  const method = reqLine.method;
  index += 1;

  while (index < lines.length) {
    const trimmed = (lines[index] ?? '').trim();
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      index += 1;
      continue;
    }
    if (trimmed.startsWith('?') || trimmed.startsWith('&')) {
      const rest = trimmed.slice(1).replace(/\s+HTTP\/[\d.]+$/i, '');
      const parts = splitUrlParts(url);
      const joined =
        parts.query === undefined || parts.query === ''
          ? rest
          : `${parts.query}&${rest}`;
      url = `${parts.base}?${joined}${parts.hash}`;
      index += 1;
      continue;
    }
    break;
  }

  const headers: KeyValueRow[] = [];
  let auth: AuthConfig = { kind: 'none' };
  let isGraphqlHeader = false;
  let hostHeader: string | undefined;

  while (index < lines.length) {
    const raw = lines[index] ?? '';
    const trimmed = raw.trim();
    if (trimmed === '') {
      index += 1;
      break;
    }
    if (trimmed.startsWith('#') || trimmed.startsWith('//')) {
      index += 1;
      continue;
    }
    const colon = raw.indexOf(':');
    if (colon !== -1) {
      const name = raw.slice(0, colon).trim();
      const value = raw.slice(colon + 1).trim();
      const lower = name.toLowerCase();
      if (lower === 'x-request-type' && /^graphql$/i.test(value)) {
        isGraphqlHeader = true;
      } else if (lower === 'host' && url.startsWith('/')) {
        hostHeader = value;
      } else if (lower === 'authorization' && auth.kind === 'none') {
        const parsedAuth = parseAuthorizationHeader(value);
        if (parsedAuth !== undefined) {
          auth = parsedAuth;
        } else {
          headers.push({
            id: nextRowId('header'),
            enabled: true,
            name,
            value,
          });
        }
      } else {
        headers.push({
          id: nextRowId('header'),
          enabled: true,
          name,
          value,
        });
      }
    }
    index += 1;
  }

  if (url.startsWith('/') && hostHeader !== undefined && hostHeader !== '') {
    const trimmedHost = hostHeader.replace(/\/+$/, '');
    if (trimmedHost.includes('{{') || /^https?:\/\//i.test(trimmedHost)) {
      url = `${trimmedHost}${url}`;
    } else {
      const localHost =
        /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])(?::\d+)?$/i.test(
          trimmedHost,
        ) || trimmedHost.endsWith(':80');
      url = `${localHost ? 'http' : 'https'}://${trimmedHost}${url}`;
    }
  }

  const contentType = headers.find(
    (h) => h.name.toLowerCase() === 'content-type',
  )?.value;
  const isMarkdownBody =
    contentType !== undefined && /^text\/markdown\b/i.test(contentType.trim());

  const bodyLines = lines.slice(index);
  while (bodyLines.length > 0 && (bodyLines[0] ?? '').trim() === '') {
    bodyLines.shift();
  }
  for (;;) {
    while (
      bodyLines.length > 0 &&
      (bodyLines[bodyLines.length - 1] ?? '').trim() === ''
    ) {
      bodyLines.pop();
    }
    let commentStart = bodyLines.length;
    while (
      commentStart > 0 &&
      isBodyCommentLine(bodyLines[commentStart - 1] ?? '')
    ) {
      commentStart -= 1;
    }
    if (
      commentStart < bodyLines.length &&
      !(isMarkdownBody && commentStart === 0) &&
      (commentStart === 0 || (bodyLines[commentStart - 1] ?? '').trim() === '')
    ) {
      bodyLines.splice(commentStart);
      continue;
    }
    break;
  }
  const bodyText = bodyLines.join('\n');

  let body: BodyConfig = {
    kind: 'none',
    rawFormat: isGraphqlHeader
      ? 'graphql'
      : rawFormatFromContentType(contentType, bodyText),
    urlencoded: [],
    multipart: [],
  };
  let rawText = '';

  if (bodyText !== '') {
    const fileInclude =
      bodyLines.length === 1
        ? /^<(@[A-Za-z0-9_-]*)?\s+(.+)$/.exec(bodyText.trim())
        : null;
    const multipartMatch =
      contentType !== undefined
        ? /^multipart\/form-data\b.*?;\s*boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(
            contentType,
          )
        : null;

    if (fileInclude !== null && fileInclude[2] !== undefined) {
      body = {
        kind: 'raw',
        rawFormat: isGraphqlHeader
          ? 'graphql'
          : rawFormatFromContentType(contentType),
        rawFile: resolveFileInclude(fileInclude[2], baseFolder),
        rawFileVariables: fileInclude[1] !== undefined,
        urlencoded: [],
        multipart: [],
      };
    } else if (
      multipartMatch !== null &&
      (multipartMatch[1] ?? multipartMatch[2]) !== undefined
    ) {
      const boundary = (multipartMatch[1] ?? multipartMatch[2] ?? '').trim();
      body = {
        kind: 'multipart',
        rawFormat: 'text',
        urlencoded: [],
        multipart: parseMultipartBody(bodyText, boundary, baseFolder),
      };
      rawText = bodyText;
    } else if (
      contentType !== undefined &&
      /^application\/x-www-form-urlencoded\b/i.test(contentType)
    ) {
      const joinedPairs = bodyLines
        .map((line) => line.trim())
        .filter(
          (line) =>
            line !== '' && !line.startsWith('#') && !line.startsWith('//'),
        )
        .reduce(
          (acc, line) =>
            acc === ''
              ? line.replace(/^&/, '')
              : line.startsWith('&')
                ? `${acc}${line}`
                : `${acc}&${line}`,
          '',
        );
      body = {
        kind: 'urlencoded',
        rawFormat: 'text',
        urlencoded: parsePairString(joinedPairs, () => nextRowId('form')),
        multipart: [],
      };
      rawText = bodyText;
    } else {
      body = {
        kind: 'raw',
        rawFormat: isGraphqlHeader
          ? 'graphql'
          : rawFormatFromContentType(contentType, bodyText),
        urlencoded: [],
        multipart: [],
      };
      rawText = bodyText;
    }
  }

  return {
    title,
    method,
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

export function parseFirstHttpRequest(
  text: string,
  baseFolder?: string,
  defaultOptions?: Partial<RequestOptions>,
): RequestDraft | undefined {
  for (const block of collectBlocks(text)) {
    const parsed = parseBlock(
      block,
      block.variables,
      baseFolder,
      defaultOptions,
    );
    if (parsed !== undefined) {
      return parsed;
    }
  }
  return undefined;
}

export function parseHttpAtCursor(
  text: string,
  cursorOffset: number,
  baseFolder?: string,
  defaultOptions?: Partial<RequestOptions>,
): RequestDraft | undefined {
  const blocks = collectBlocks(text);
  const clamped = Math.max(0, Math.min(text.length, cursorOffset));
  const target =
    blocks.find(
      (block, idx) =>
        clamped >= block.start &&
        (clamped < block.end || idx === blocks.length - 1),
    ) ?? blocks.at(-1);
  if (target === undefined) {
    return undefined;
  }
  return parseBlock(target, target.variables, baseFolder, defaultOptions);
}
