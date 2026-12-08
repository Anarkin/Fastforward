import {
  hasPathSeparator,
  matchesFilter,
  narrows,
  searchFilter,
} from '../../../lib/shared/filter';
import {
  flag,
  oneOf,
  optional,
  record,
  type Schema,
} from '../../../lib/shared/schema';
import {
  strictSearchSchema,
  type Search,
} from '../../../lib/shared/searchOptions';
import { validSearch } from '../../../lib/shared/textMatches';

export const searchKinds = ['all', 'files', 'folders'] as const;

export type SearchKind = (typeof searchKinds)[number];

export interface FileSearch {
  readonly names: Search;
  readonly contents?: Search;
  readonly kind: SearchKind;
  readonly subfolders: boolean;
  readonly includeHidden: boolean;
  readonly includeOnline: boolean;
}

export interface SearchProgress {
  readonly reading: boolean;
  readonly stopped: boolean;
  readonly folders: number;
  readonly failed: number;
  readonly matched: number;
  readonly skippedOnline: number;
}

const maxSearchText = 1000;
const ipcSearchSchema = strictSearchSchema(maxSearchText);

export const fileSearchSchema: Schema<FileSearch> = record(
  {
    names: ipcSearchSchema,
    contents: optional(ipcSearchSchema),
    kind: oneOf(searchKinds),
    subfolders: flag(),
    includeHidden: flag(),
    includeOnline: flag(),
  },
  { rejectInvalidOptional: true, strict: true },
);

export function validFileSearch(search: FileSearch): boolean {
  const namesFilter = searchFilter(search.names.query, search.names.options);
  const hasNames = narrows(namesFilter);
  const namesValid =
    search.names.query === '' ||
    validSearch(search.names.query, search.names.options);
  const hasContents = search.contents !== undefined;
  const contentsValid =
    search.contents === undefined ||
    (search.contents.query !== '' &&
      validSearch(search.contents.query, search.contents.options));
  return namesValid && contentsValid && (hasNames || hasContents);
}

export interface SearchableEntry {
  readonly name: string;
  readonly folder: boolean;
  readonly hidden: boolean;
}

export function searchEntryCandidate(
  search: FileSearch,
  entry: SearchableEntry,
): boolean {
  if (!search.includeHidden && entry.hidden) {
    return false;
  }
  if (search.contents !== undefined && entry.folder) {
    return false;
  }
  if (search.kind === 'files' && entry.folder) {
    return false;
  }
  if (search.kind === 'folders' && !entry.folder) {
    return false;
  }
  return true;
}

export function searchNameTargets(
  search: FileSearch,
  under: string,
  entry: SearchableEntry,
): readonly string[] {
  if (hasPathSeparator(search.names.query, search.names.options)) {
    const relative = `${under}${entry.name}`;
    return [relative.replaceAll('\\', '/'), relative.replaceAll('/', '\\')];
  }
  return [entry.name];
}

export function searchMatchesEntry(
  search: FileSearch,
  under: string,
  entry: SearchableEntry,
): boolean {
  if (!searchEntryCandidate(search, entry)) {
    return false;
  }
  const filter = searchFilter(search.names.query, search.names.options);
  if (!narrows(filter)) {
    return true;
  }
  return matchesFilter(filter, ...searchNameTargets(search, under, entry));
}
