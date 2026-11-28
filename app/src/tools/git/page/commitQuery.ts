import { isHashPrefix } from '../../../lib/shared/hashes';
import type { CommitInfo } from '../shared/protocol';
import {
  sameSearchOptions,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';

export function foundCommits(
  byHash: readonly CommitInfo[],
  byText: readonly CommitInfo[],
): CommitInfo[] {
  const hashes = new Set(byHash.map((commit) => commit.hash));
  return [...byHash, ...byText.filter((commit) => !hashes.has(commit.hash))];
}

export function hashQuery(query: string): string | undefined {
  const trimmed = query.trim().toLowerCase();
  return isHashPrefix(trimmed) ? trimmed : undefined;
}

const minSearchLength = 3;

export function searchFound<Result>(
  text: string | undefined,
  options: SearchOptions,
  limit: number,
  searched:
    | {
        readonly query: string;
        readonly limit?: number;
        readonly options: SearchOptions;
        readonly result: Result;
      }
    | undefined,
): Result | undefined {
  return searched !== undefined &&
    searched.query === text &&
    searched.limit === limit &&
    sameSearchOptions(searched.options, options)
    ? searched.result
    : undefined;
}

export function textQuery(query: string): string | undefined {
  const trimmed = query.trim();
  return trimmed.length >= minSearchLength ? trimmed : undefined;
}
