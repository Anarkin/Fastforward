import * as path from 'node:path';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { PatternSearch } from '../../../lib/main/patternSearch';
import { narrows, searchFilter } from '../../../lib/shared/filter';
import type { Entry, FlatFolder } from '../shared/protocol';
import {
  searchEntryCandidate,
  searchMatchesEntry,
  searchNameTargets,
  type FileSearch,
} from '../shared/search';
import type { FolderId, StopSignal } from './sizeWalk';

export interface SearchPending {
  readonly under: string;
  readonly hidden: boolean;
  readonly remaining?: readonly Entry[];
}

export interface SearchStep {
  readonly root: string;
  readonly pending: readonly SearchPending[];
  readonly search: FileSearch;
  readonly codePage: TextEncoding;
}

export interface SearchStepped {
  readonly folders: readonly FlatFolder[];
  readonly walked: number;
  readonly failed: number;
  readonly matched: number;
  readonly skippedOnline: number;
  readonly rest: readonly SearchPending[];
  readonly slow?: true;
}

export interface SearchWalker {
  walk(step: SearchStep, signal: AbortSignal): Promise<SearchStepped>;
}

export type SearchEntriesReader = (
  folder: string,
) => readonly Entry[] | undefined | Promise<readonly Entry[] | undefined>;

export type ContentMatch = 'match' | 'none' | 'online' | 'slow';

export type ContentMatcher = (
  file: string,
  size: number | undefined,
) => ContentMatch | Promise<ContentMatch>;

export type EntryFilter = (
  search: FileSearch,
  under: string,
  entries: readonly Entry[],
) =>
  | readonly Entry[]
  | 'slow'
  | 'stopped'
  | Promise<readonly Entry[] | 'slow' | 'stopped'>;

export const searchBudgetMillis = 50;

function folderAt(root: string, under: string): string {
  return under === '' ? root : path.join(root, under.slice(0, -1));
}

export async function walkSearch(
  { root, pending, search }: SearchStep,
  read: SearchEntriesReader,
  matchContent: ContentMatcher,
  budgetMillis: number,
  signal?: StopSignal,
  now: () => number = () => performance.now(),
  folderId?: FolderId,
  ids: Map<string, string | undefined> = new Map(),
  filterEntries?: EntryFilter,
): Promise<SearchStepped> {
  const until = now() + budgetMillis;
  const stopped = () => signal?.aborted === true;
  const stack = pending.toReversed();
  const idOf = async (dir: string): Promise<string | undefined> => {
    if (folderId === undefined) {
      return undefined;
    }
    if (ids.has(dir)) {
      return ids.get(dir);
    }
    const id = await folderId(dir);
    ids.set(dir, id);
    return id;
  };
  const loopsAncestor = async (dir: string): Promise<boolean> => {
    if (folderId === undefined) {
      return false;
    }
    const resolved = path.resolve(dir);
    const id = await idOf(resolved);
    if (id === undefined) {
      return false;
    }
    for (
      let up = path.dirname(resolved), prev = resolved;
      up !== prev;
      prev = up, up = path.dirname(up)
    ) {
      if ((await idOf(up)) === id) {
        return true;
      }
    }
    return false;
  };
  const namesNarrow = narrows(
    searchFilter(search.names.query, search.names.options),
  );
  const folders: FlatFolder[] = [];
  let walked = 0;
  let failed = 0;
  let matched = 0;
  let skippedOnline = 0;
  let slow = false;
  do {
    if (stopped()) {
      break;
    }
    const next = stack.pop();
    if (next === undefined) {
      break;
    }
    const dir = folderAt(root, next.under);
    if (
      next.remaining === undefined &&
      next.under !== '' &&
      (await loopsAncestor(dir))
    ) {
      continue;
    }
    let children: SearchPending[] = [];
    let matchedByName: readonly Entry[];
    if (next.remaining !== undefined) {
      matchedByName = next.remaining;
    } else {
      const entries = await read(dir);
      if (stopped() && entries === undefined) {
        break;
      }
      if (entries === undefined) {
        failed++;
        continue;
      }
      walked++;
      const candidates: Entry[] = [];
      for (const raw of entries) {
        const entry =
          next.hidden && !raw.hidden ? { ...raw, hidden: true } : raw;
        if (!search.includeHidden && entry.hidden) {
          continue;
        }
        if (entry.folder && !entry.link && search.subfolders) {
          children.push({
            under: `${next.under}${entry.name}${path.sep}`,
            hidden: entry.hidden,
          });
        }
        if (searchEntryCandidate(search, entry)) {
          candidates.push(entry);
        }
      }
      if (!namesNarrow || candidates.length === 0) {
        matchedByName = candidates;
      } else if (filterEntries !== undefined) {
        const filtered = await filterEntries(search, next.under, candidates);
        if (filtered === 'slow') {
          slow = true;
          break;
        }
        if (filtered === 'stopped' || stopped()) {
          break;
        }
        matchedByName = filtered;
      } else {
        matchedByName = candidates.filter((entry) =>
          searchMatchesEntry(search, next.under, entry),
        );
      }
    }
    let found: readonly Entry[];
    let leftFrom: number | undefined;
    if (search.contents === undefined) {
      found = matchedByName;
    } else {
      const matchedEntries: Entry[] = [];
      for (let index = 0; index < matchedByName.length; index++) {
        if (stopped()) {
          break;
        }
        const entry = matchedByName[index];
        if (entry.folder) {
          continue;
        }
        if (!search.includeOnline && entry.online === true) {
          skippedOnline++;
        } else {
          const matchedContent = await matchContent(
            path.join(dir, entry.name),
            entry.size,
          );
          if (stopped()) {
            break;
          }
          if (matchedContent === 'slow') {
            slow = true;
            break;
          }
          if (matchedContent === 'online') {
            skippedOnline++;
          } else if (matchedContent === 'match') {
            matchedEntries.push(entry);
          }
        }
        if (
          budgetMillis > 0 &&
          index + 1 < matchedByName.length &&
          now() >= until &&
          !stopped()
        ) {
          leftFrom = index + 1;
          break;
        }
      }
      found = matchedEntries;
    }
    if (found.length > 0) {
      folders.push({ under: next.under, entries: found });
      matched += found.length;
    }
    if (slow) {
      break;
    }
    if (!stopped()) {
      if (children.length > 0) {
        for (let index = children.length - 1; index >= 0; index--) {
          const child = children[index];
          if (child !== undefined) {
            stack.push(child);
          }
        }
        children = [];
      }
      if (leftFrom !== undefined) {
        stack.push({
          under: next.under,
          hidden: next.hidden,
          remaining: matchedByName.slice(leftFrom),
        });
      }
    }
  } while (stack.length > 0 && now() < until && !stopped());
  return {
    folders,
    walked,
    failed,
    matched,
    skippedOnline,
    rest: slow ? [] : stack.toReversed(),
    ...(slow && { slow: true }),
  };
}

export function listingSearchWalker(
  list: (folder: string) => Promise<readonly Entry[]>,
  matchContent: (
    file: string,
    size: number | undefined,
    step: SearchStep,
    signal: AbortSignal,
  ) => Promise<ContentMatch>,
  folderId?: FolderId,
  patterns?: PatternSearch,
): SearchWalker {
  const ids = new Map<string, string | undefined>();
  const read: SearchEntriesReader = async (folder) => {
    try {
      return await list(folder);
    } catch {
      return undefined;
    }
  };
  return {
    walk: (step, signal) =>
      walkSearch(
        step,
        read,
        (file, size) => matchContent(file, size, step, signal),
        searchBudgetMillis,
        signal,
        undefined,
        folderId,
        ids,
        patterns === undefined
          ? undefined
          : async (search, under, entries) => {
              const matched = await patterns.matching(
                entries.map((entry) => searchNameTargets(search, under, entry)),
                search.names.query,
                search.names.options,
                signal,
              );
              if (typeof matched === 'string') {
                return matched;
              }
              return entries.filter((_, index) => matched[index] ?? false);
            },
      ),
  };
}
