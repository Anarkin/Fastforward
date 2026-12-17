import { plainSearch, type SearchOptions } from './searchOptions';
import { folded, matchesIn, type FindRange } from './textMatches';

export interface Filter {
  readonly words: readonly string[];
  readonly options: SearchOptions;
}

export const noFilter: Filter = { words: [], options: plainSearch };

export function searchFilter(query: string, options: SearchOptions): Filter {
  const words = options.regex
    ? query === ''
      ? []
      : [query]
    : [...new Set(query.trim().split(/\s+/).filter(Boolean))];
  return { words, options };
}

export function narrows(filter: Filter): boolean {
  return filter.words.length > 0;
}

export function hasPathSeparator(
  query: string,
  options: SearchOptions,
): boolean {
  if (!options.regex) {
    return query.includes('/') || query.includes('\\');
  }
  for (let index = 0; index < query.length; index++) {
    const char = query[index];
    if (char === '/') {
      return true;
    }
    if (char === '\\') {
      const next = query[index + 1];
      if (next === '\\' || next === '/') {
        return true;
      }
      index++;
    }
  }
  return false;
}

export function matchesFilter(
  { words, options }: Filter,
  ...texts: readonly (string | undefined)[]
): boolean {
  return words.every((word) =>
    texts.some(
      (text) =>
        text !== undefined && matchesIn(text, word, options, 1).length > 0,
    ),
  );
}

export function foldedForFilter(text: string): string {
  return folded(text);
}

export interface FilterText {
  readonly text: string;
  readonly folded: string;
}

export function filterText(text: string): FilterText {
  return { text, folded: folded(text) };
}

export function filterRanges(text: string, filter: Filter): FindRange[] {
  const ranges = filter.words
    .flatMap((word) => matchesIn(text, word, filter.options))
    .toSorted((a, b) => a.start - b.start);
  const joined: FindRange[] = [];
  for (const range of ranges) {
    const last = joined.at(-1);
    if (last && range.start <= last.end) {
      joined[joined.length - 1] = {
        start: last.start,
        end: Math.max(last.end, range.end),
      };
    } else {
      joined.push(range);
    }
  }
  return joined;
}
