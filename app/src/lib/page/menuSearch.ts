import { useMemo, useRef, useState } from 'react';
import type { ContextMenuItem } from './contextMenuItem';
import { distinctItems, filteredItems, leavesOf } from './menuFilter';
import { narrows, searchFilter, type Filter } from '../shared/filter';
import { letterTyped, pressedAlone } from '../shared/keymap';
import { noSearch, type SearchOptions } from '../shared/searchOptions';
import { strings } from '../shared/strings';

const mostMatchesShown = 100;

export interface MenuSearch {
  readonly input: React.RefObject<HTMLInputElement | null>;
  readonly query: string;
  readonly options: SearchOptions;
  readonly filter: Filter;
  readonly shown: readonly ContextMenuItem[];
  readonly matches: number;
  readonly search: (query: string, options: SearchOptions) => void;
}

function cappedMatches(
  matches: readonly ContextMenuItem[],
): readonly ContextMenuItem[] {
  return matches.length <= mostMatchesShown
    ? matches
    : [
        ...matches.slice(0, mostMatchesShown),
        {
          label: strings.search.moreMatches(matches.length - mostMatchesShown),
          disabled: true,
        },
      ];
}

export function useMenuSearch(items: readonly ContextMenuItem[]): MenuSearch {
  const input = useRef<HTMLInputElement>(null);
  const [{ query, options }, setSearch] = useState(noSearch);
  const filter = useMemo(() => searchFilter(query, options), [query, options]);
  const leaves = useMemo(() => distinctItems(leavesOf(items)), [items]);
  const matches = useMemo(
    () => (narrows(filter) ? filteredItems(leaves, filter) : undefined),
    [leaves, filter],
  );
  return {
    input,
    query,
    options,
    filter,
    shown: matches === undefined ? items : cappedMatches(matches),
    matches: (matches ?? items).filter((item) => !('separator' in item)).length,
    search: (nextQuery, nextOptions) =>
      setSearch({ query: nextQuery, options: nextOptions }),
  };
}

export function typedIntoSearch(
  event: React.KeyboardEvent,
  { input }: MenuSearch,
): boolean {
  if (
    event.target === input.current ||
    !pressedAlone(event) ||
    letterTyped(event) === undefined
  ) {
    return false;
  }
  input.current?.focus();
  event.stopPropagation();
  return true;
}
