import {
  matchesFilter,
  narrows,
  searchFilter,
} from '../../../lib/shared/filter';
import type { Search } from '../../../lib/shared/searchOptions';
import type { Row } from './listing';

export function namesIgnoreCase(platform: string | undefined): boolean {
  return platform === 'win32' || platform === 'darwin';
}

export function keysMatching(rows: readonly Row[], search: Search): string[] {
  const filter = searchFilter(search.query, search.options);
  if (!narrows(filter)) {
    return [];
  }
  return rows.flatMap((row) =>
    row.entry !== undefined && matchesFilter(filter, row.entry.name)
      ? [row.key]
      : [],
  );
}
