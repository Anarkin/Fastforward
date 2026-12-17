import { strings } from './strings';
import type { SearchOptions } from './searchOptions';

export interface FindRange {
  readonly start: number;
  readonly end: number;
}

export const maxMatches = 10_000;

const wordCharacter = '[\\p{L}\\p{M}\\p{N}_]';
const wordBefore = new RegExp(`${wordCharacter}$`, 'u');
const wordAfter = new RegExp(`^${wordCharacter}`, 'u');
const wordRun = new RegExp(`${wordCharacter}+`, 'gu');
const wordCharsAt = new RegExp(`${wordCharacter}+`, 'uy');

const blank = /^\s+$/u;

export type CharacterKind = 'word' | 'space' | 'other';

export const characterKind = (cluster: string): CharacterKind =>
  blank.test(cluster) ? 'space' : wordAfter.test(cluster) ? 'word' : 'other';

let compiled:
  | {
      readonly query: string;
      readonly caseSensitive: boolean;
      readonly wholeWord: boolean;
      readonly pattern: RegExp | undefined;
    }
  | undefined;

export function searchPattern(
  query: string,
  options: SearchOptions,
): RegExp | undefined {
  if (!options.regex || query === '') {
    return undefined;
  }
  const { caseSensitive, wholeWord } = options;
  if (
    compiled?.query !== query ||
    compiled.caseSensitive !== caseSensitive ||
    compiled.wholeWord !== wholeWord
  ) {
    const source = wholeWord
      ? `(?<!${wordCharacter})(?:${query})(?!${wordCharacter})`
      : query;
    let pattern: RegExp | undefined;
    try {
      pattern = new RegExp(source, `gmu${caseSensitive ? '' : 'i'}`);
    } catch {
      pattern = undefined;
    }
    compiled = { query, caseSensitive, wholeWord, pattern };
  }
  return compiled.pattern;
}

export function validSearch(query: string, options: SearchOptions): boolean {
  return !options.regex || query === '' || !!searchPattern(query, options);
}

export function replaceMatches(
  text: string,
  query: string,
  options: SearchOptions,
  replacement: string,
  firstOnly = false,
): string {
  if (query === '') {
    return text;
  }
  if (options.regex) {
    const pattern = searchPattern(query, options);
    if (pattern === undefined) {
      return text;
    }
    if (!firstOnly) {
      pattern.lastIndex = 0;
      return text.replace(pattern, replacement);
    }
    const single = new RegExp(pattern.source, pattern.flags.replace('g', ''));
    return text.replace(single, replacement);
  }
  const found = matchesIn(text, query, options, firstOnly ? 1 : Infinity);
  if (found.length === 0) {
    return text;
  }
  let out = '';
  let at = 0;
  for (const range of found) {
    out += text.slice(at, range.start) + replacement;
    at = range.end;
  }
  return out + text.slice(at);
}

export function matchesIn(
  text: string,
  query: string,
  options: SearchOptions,
  limit = Infinity,
  startAt = 0,
): FindRange[] {
  const from = Math.max(0, startAt);
  if (query === '' || limit <= 0 || from >= text.length) {
    return [];
  }
  return options.regex
    ? patternMatches(text, query, options, limit, from)
    : plainMatches(text, query, options, limit, from);
}

function patternMatches(
  text: string,
  query: string,
  options: SearchOptions,
  limit: number,
  startAt: number,
): FindRange[] {
  const pattern = searchPattern(query, options);
  const ranges: FindRange[] = [];
  if (pattern === undefined) {
    return ranges;
  }
  pattern.lastIndex = startAt;
  for (
    let match = pattern.exec(text);
    match !== null && ranges.length < limit;
    match = pattern.exec(text)
  ) {
    if (match[0] === '') {
      pattern.lastIndex =
        match.index + ((text.codePointAt(match.index) ?? 0) > 0xffff ? 2 : 1);
    } else {
      ranges.push({ start: match.index, end: match.index + match[0].length });
    }
  }
  return ranges;
}

export const longestCopy = 200;

const blankOnly = /^\s*$/u;

export function soughtCopy(selected: string): string | undefined {
  const sought = blankOnly.test(selected) ? selected : selected.trim();
  return sought === '' || sought.length > longestCopy || sought.includes('\n')
    ? undefined
    : sought;
}

export const copySearch: SearchOptions = {
  caseSensitive: true,
  wholeWord: false,
  regex: false,
};

export function copiesIn(
  text: string,
  copy: string,
  wholeWord: boolean,
  limit = Infinity,
): FindRange[] {
  return copy === '' || limit <= 0
    ? []
    : plainMatches(
        text,
        copy,
        { caseSensitive: true, wholeWord, regex: false },
        limit,
      );
}

export function wordAround(text: string, at: number): FindRange | undefined {
  for (const run of text.matchAll(wordRun)) {
    if (run.index > at) {
      return undefined;
    }
    const end = run.index + run[0].length;
    if (end >= at) {
      return { start: run.index, end };
    }
  }
  return undefined;
}

export function standsAlone(text: string, start: number, end: number): boolean {
  return (
    !wordBefore.test(text.slice(Math.max(0, start - 2), start)) &&
    !wordAfter.test(text.slice(end, end + 2))
  );
}

const combiningMark = /\p{M}/u;

const canonicalChunk = /\P{M}\p{M}*|\p{M}+/uy;

function hasSurrogate(text: string): boolean {
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code >= 0xd800 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

function needsPositionMap(text: string, whole: string): boolean {
  return (
    whole.length !== text.length ||
    combiningMark.test(text) ||
    hasSurrogate(text)
  );
}

function plainMatches(
  text: string,
  query: string,
  { caseSensitive, wholeWord }: SearchOptions,
  limit: number,
  startAt = 0,
): FindRange[] {
  const fold = caseSensitive ? decomposed : folded;
  const needle = fold(query);
  const whole = fold(text);
  let from = whole.indexOf(needle);
  if (from === -1) {
    return [];
  }
  const map = needsPositionMap(text, whole)
    ? foldedPlaces(text, fold, caseSensitive)
    : undefined;
  const searched = map?.folded ?? whole;
  let foldedStart = 0;
  if (startAt > 0) {
    if (map === undefined) {
      foldedStart = startAt;
    } else {
      while (
        foldedStart < map.starts.length &&
        (map.starts[foldedStart] ?? 0) < startAt
      ) {
        foldedStart += 1;
      }
    }
  }
  from =
    startAt > 0
      ? searched.indexOf(needle, foldedStart)
      : map === undefined
        ? from
        : searched.indexOf(needle);
  const ranges: FindRange[] = [];
  while (from !== -1 && ranges.length < limit) {
    const end = from + needle.length;
    if (wholeWord && !standsAlone(searched, from, end)) {
      wordCharsAt.lastIndex = from;
      const next = wordCharsAt.exec(searched)
        ? wordCharsAt.lastIndex + 1
        : from + 1;
      from = searched.indexOf(needle, next);
      continue;
    }
    const range =
      map === undefined
        ? { start: from, end }
        : { start: map.starts[from], end: map.ends[end - 1] };
    const previous = ranges.at(-1);
    if (
      previous === undefined ||
      previous.start !== range.start ||
      previous.end !== range.end
    ) {
      ranges.push(range);
    }
    from = searched.indexOf(needle, end);
  }
  return ranges;
}

export function folded(text: string): string {
  return text.toLowerCase().replaceAll('ς', 'σ').normalize('NFD');
}

function decomposed(text: string): string {
  return text.normalize('NFD');
}

export function expandedQueryLength(
  query: string,
  caseSensitive: boolean,
): number {
  return Math.max(
    query.length,
    (caseSensitive ? decomposed(query) : folded(query)).length,
  );
}

function pushSpan(
  starts: number[],
  ends: number[],
  count: number,
  start: number,
  end: number,
): void {
  for (let unit = 0; unit < count; unit++) {
    starts.push(start);
    ends.push(end);
  }
}

function foldedPlaces(
  text: string,
  fold: (text: string) => string,
  caseSensitive: boolean,
): {
  folded: string;
  starts: number[];
  ends: number[];
} {
  let all = '';
  const starts: number[] = [];
  const ends: number[] = [];
  for (let at = 0; at < text.length;) {
    const asciiStart = at;
    while (
      at < text.length &&
      text.charCodeAt(at) <= 0x7f &&
      (at + 1 === text.length || text.charCodeAt(at + 1) <= 0x7f)
    ) {
      starts.push(at);
      ends.push(at + 1);
      at++;
    }
    if (at > asciiStart) {
      const slice = text.slice(asciiStart, at);
      all += caseSensitive ? slice : slice.toLowerCase();
      continue;
    }
    canonicalChunk.lastIndex = at;
    const match = canonicalChunk.exec(text);
    if (match === null) {
      break;
    }
    const chunk = match[0];
    const index = at;
    at = canonicalChunk.lastIndex;
    const each = fold(chunk);
    const parts = Array.from(chunk);
    if (parts.length === 1) {
      pushSpan(starts, ends, each.length, index, index + chunk.length);
    } else {
      const foldedParts = parts.map(fold);
      if (foldedParts.join('') === each) {
        let offset = index;
        for (let partAt = 0; partAt < parts.length; partAt++) {
          const part = parts[partAt];
          pushSpan(
            starts,
            ends,
            foldedParts[partAt].length,
            offset,
            offset + part.length,
          );
          offset += part.length;
        }
      } else {
        const first = parts[0];
        const firstFolded = foldedParts[0];
        const restFolded = fold(chunk.slice(first.length));
        if (firstFolded + restFolded === each) {
          pushSpan(
            starts,
            ends,
            firstFolded.length,
            index,
            index + first.length,
          );
          pushSpan(
            starts,
            ends,
            restFolded.length,
            index + first.length,
            index + chunk.length,
          );
        } else {
          pushSpan(starts, ends, each.length, index, index + chunk.length);
        }
      }
    }
    all += each;
  }
  return { folded: all, starts, ends };
}

export interface MatchesFound {
  readonly current: number;
  readonly matches: number;
  readonly capped?: boolean | undefined;
  readonly searching?: boolean | undefined;
}

export function matchCount(
  query: string,
  options: SearchOptions,
  { current, matches, capped = matches >= maxMatches, searching }: MatchesFound,
): string {
  if (query === '') {
    return '';
  }
  if (!validSearch(query, options)) {
    return strings.find.badPattern;
  }
  if (matches === 0) {
    return searching === true ? strings.find.searching : strings.find.noResults;
  }
  return strings.find.count(current + 1, matches, capped);
}

export function firstNotBefore<Match>(
  matches: readonly Match[],
  before: (match: Match) => boolean,
): number {
  const at = matches.findIndex((match) => !before(match));
  return at === -1 ? 0 : at;
}

export function stepMatch(
  current: number,
  matches: number,
  step: 1 | -1,
): number {
  return matches === 0 ? 0 : (current + step + matches) % matches;
}
