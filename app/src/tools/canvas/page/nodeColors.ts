import { colorCode } from '../../../components/syntax/page/colorer';
import type {
  LineRanges,
  SyntaxRange,
} from '../../../components/syntax/page/engine';

const mostKept = 500;

const lineBreak = '\n';

const cacheKey = (language: string, text: string) => `${language}\n${text}`;

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

interface Colored {
  readonly language: string;
  readonly text: string;
  readonly lines: LineRanges;
  readonly version: number;
}

interface ActiveLanguage {
  readonly language: string;
  readonly since: number;
}

function commonPrefix(
  one: string,
  other: string,
  limit = Math.min(one.length, other.length),
): number {
  const bound = Math.min(limit, one.length, other.length);
  let at = 0;
  while (at < bound && one.charCodeAt(at) === other.charCodeAt(at)) {
    at++;
  }
  if (
    at > 0 &&
    isHighSurrogate(one.charCodeAt(at - 1)) &&
    ((at < one.length && isLowSurrogate(one.charCodeAt(at))) ||
      (at < other.length && isLowSurrogate(other.charCodeAt(at))))
  ) {
    at--;
  }
  return at;
}

function commonSuffix(
  one: string,
  other: string,
  limit = Math.min(one.length, other.length),
): number {
  const bound = Math.min(limit, one.length, other.length);
  let at = 0;
  while (
    at < bound &&
    one.charCodeAt(one.length - 1 - at) ===
      other.charCodeAt(other.length - 1 - at)
  ) {
    at++;
  }
  if (
    at > 0 &&
    isLowSurrogate(one.charCodeAt(one.length - at)) &&
    ((at < one.length &&
      isHighSurrogate(one.charCodeAt(one.length - at - 1))) ||
      (at < other.length &&
        isHighSurrogate(other.charCodeAt(other.length - at - 1))))
  ) {
    at--;
  }
  return at;
}

function keptLineRanges(
  oldLine: string,
  newLine: string,
  ranges: readonly SyntaxRange[],
): readonly SyntaxRange[] {
  if (ranges.length === 0 || newLine.length === 0) {
    return [];
  }
  const limit = Math.min(oldLine.length, newLine.length);
  const prefix = commonPrefix(oldLine, newLine, limit);
  const suffix = commonSuffix(oldLine, newLine, limit - prefix);
  const oldFrom = prefix;
  const oldTo = oldLine.length - suffix;
  const newFrom = prefix;
  const newTo = newLine.length - suffix;
  const delta = newTo - oldTo;
  const kept: SyntaxRange[] = [];
  for (const { start, end, kind } of ranges) {
    const mappedStart =
      start < oldFrom ? start : start >= oldTo ? start + delta : newTo;
    const mappedEnd = Math.min(
      newLine.length,
      end <= oldFrom ? end : end > oldTo ? end + delta : newFrom,
    );
    if (mappedEnd > mappedStart) {
      kept.push({ start: mappedStart, end: mappedEnd, kind });
    }
  }
  return kept;
}

function prefixRanges(
  ranges: readonly SyntaxRange[],
  prefix: number,
): readonly SyntaxRange[] {
  if (prefix === 0 || ranges.length === 0) {
    return [];
  }
  const kept: SyntaxRange[] = [];
  for (const { start, end, kind } of ranges) {
    if (start >= prefix) {
      break;
    }
    const mappedEnd = Math.min(end, prefix);
    if (mappedEnd > start) {
      kept.push({ start, end: mappedEnd, kind });
    }
  }
  return kept;
}

function suffixRanges(
  oldLine: string,
  newLine: string,
  ranges: readonly SyntaxRange[],
  limit: number,
): readonly SyntaxRange[] {
  const suffix = commonSuffix(oldLine, newLine, Math.max(0, limit));
  if (suffix === 0 || ranges.length === 0) {
    return [];
  }
  const oldFrom = oldLine.length - suffix;
  const shift = newLine.length - oldLine.length;
  const kept: SyntaxRange[] = [];
  for (const { start, end, kind } of ranges) {
    if (end <= oldFrom) {
      continue;
    }
    const mappedStart = Math.max(start, oldFrom) + shift;
    const mappedEnd = Math.min(end, oldLine.length) + shift;
    if (mappedEnd > mappedStart) {
      kept.push({ start: mappedStart, end: mappedEnd, kind });
    }
  }
  return kept;
}

function keptLines(before: Colored, text: string): LineRanges {
  const oldLines = before.text.split(lineBreak);
  const newLines = text.split(lineBreak);
  let top = 0;
  while (
    top < oldLines.length &&
    top < newLines.length &&
    oldLines[top] === newLines[top]
  ) {
    top++;
  }
  let bottom = 0;
  while (
    bottom < oldLines.length - top &&
    bottom < newLines.length - top &&
    oldLines[oldLines.length - 1 - bottom] ===
      newLines[newLines.length - 1 - bottom]
  ) {
    bottom++;
  }
  const oldEnd = oldLines.length - bottom;
  const newEnd = newLines.length - bottom;
  const oldCount = oldEnd - top;
  const newCount = newEnd - top;
  const result: (readonly SyntaxRange[])[] = [];
  for (let at = 0; at < top; at++) {
    result.push(before.lines[at] ?? []);
  }
  if (oldCount === newCount) {
    for (let at = top; at < newEnd; at++) {
      const oldLine = oldLines[at] ?? '';
      const newLine = newLines[at] ?? '';
      const ranges = before.lines[at] ?? [];
      result.push(
        oldLine === newLine ? ranges : keptLineRanges(oldLine, newLine, ranges),
      );
    }
  } else if (oldCount === 0) {
    for (let at = top; at < newEnd; at++) {
      result.push([]);
    }
  } else if (newCount === 1) {
    const firstOld = oldLines[top] ?? '';
    const lastOld = oldLines[oldEnd - 1] ?? '';
    const newLine = newLines[top] ?? '';
    const prefix = commonPrefix(firstOld, newLine);
    result.push([
      ...prefixRanges(before.lines[top] ?? [], prefix),
      ...suffixRanges(
        lastOld,
        newLine,
        before.lines[oldEnd - 1] ?? [],
        Math.min(lastOld.length, newLine.length - prefix),
      ),
    ]);
  } else if (newCount > 1) {
    const firstOld = oldLines[top] ?? '';
    const firstNew = newLines[top] ?? '';
    const lastOld = oldLines[oldEnd - 1] ?? '';
    const lastNew = newLines[newEnd - 1] ?? '';
    const prefix = commonPrefix(firstOld, firstNew);
    result.push(prefixRanges(before.lines[top] ?? [], prefix));
    for (let at = top + 1; at < newEnd - 1; at++) {
      result.push([]);
    }
    const suffixLimit =
      oldCount === 1
        ? Math.min(lastNew.length, firstOld.length - prefix)
        : Math.min(lastOld.length, lastNew.length);
    result.push(
      suffixRanges(
        lastOld,
        lastNew,
        before.lines[oldEnd - 1] ?? [],
        suffixLimit,
      ),
    );
  }
  for (let at = newEnd; at < newLines.length; at++) {
    result.push(before.lines[oldEnd + (at - newEnd)] ?? []);
  }
  return result;
}

export class NodeColors {
  private readonly colored = new Map<string, LineRanges>();
  private readonly asked = new Map<string, Map<string, number>>();
  private readonly last = new Map<string, Colored>();
  private readonly active = new Map<string, ActiveLanguage>();
  private readonly stopping = new AbortController();
  private requests = 0;

  constructor(
    private readonly arrived: () => void,
    private readonly color: (
      language: string,
      text: string,
      signal?: AbortSignal,
    ) => Promise<LineRanges | undefined> = colorCode,
  ) {}

  dispose(): void {
    if (this.stopping.signal.aborted) {
      return;
    }
    this.stopping.abort();
    this.asked.clear();
    this.active.clear();
    this.last.clear();
    this.colored.clear();
  }

  of(id: string, text: string, language: string): LineRanges | undefined {
    if (this.stopping.signal.aborted) {
      return undefined;
    }
    const version = ++this.requests;
    const previous = this.active.get(id);
    if (previous !== undefined && previous.language !== language) {
      this.last.delete(id);
    }
    this.active.set(id, {
      language,
      since: previous?.language === language ? previous.since : version,
    });
    const key = cacheKey(language, text);
    const found = this.colored.get(key);
    if (found !== undefined) {
      this.colored.delete(key);
      this.colored.set(key, found);
      this.last.set(id, { language, text, lines: found, version });
      return found;
    }
    const before = this.last.get(id);
    if (before?.language === language && before.text === text) {
      return before.lines;
    }
    this.ask(id, language, text, key, version);
    return before?.language === language ? keptLines(before, text) : undefined;
  }

  private ask(
    id: string,
    language: string,
    text: string,
    key: string,
    version: number,
  ): void {
    const waiting = this.asked.get(key);
    if (waiting !== undefined) {
      waiting.set(id, version);
      return;
    }
    const waiters = new Map([[id, version]]);
    this.asked.set(key, waiters);
    void this.color(language, text, this.stopping.signal).then(
      (lines) => {
        this.asked.delete(key);
        if (this.stopping.signal.aborted || lines === undefined) {
          return;
        }
        this.remember(key, lines);
        for (const [waiterId, waiterVersion] of waiters) {
          const current = this.active.get(waiterId);
          if (
            current?.language === language &&
            waiterVersion >= current.since &&
            (this.last.get(waiterId)?.version ?? 0) < waiterVersion
          ) {
            this.last.set(waiterId, {
              language,
              text,
              lines,
              version: waiterVersion,
            });
          }
        }
        this.arrived();
      },
      () => {
        this.asked.delete(key);
      },
    );
  }

  private remember(key: string, lines: LineRanges): void {
    this.colored.delete(key);
    if (this.colored.size >= mostKept) {
      const oldest = this.colored.keys().next().value;
      if (oldest !== undefined) {
        this.colored.delete(oldest);
      }
    }
    this.colored.set(key, lines);
  }
}
