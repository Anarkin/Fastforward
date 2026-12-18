import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ByteRange } from '../shared/protocol';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  firstNotBefore,
  stepMatch,
  type MatchesFound,
} from '../../../lib/shared/textMatches';
import {
  sameSearchOptions,
  type Search,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';
import type { PagedFound, PagedViewing, ViewerFind } from './pagedTypes';

export function viewerFound(
  found: number,
  current: number,
  done: boolean,
): MatchesFound {
  return { current, matches: found, searching: !done };
}

function foundFor(
  found: PagedFound | undefined,
  { query, options }: Search,
  encoding: TextEncoding,
  version: string | undefined,
): found is PagedFound {
  return (
    found !== undefined &&
    found.query === query &&
    sameSearchOptions(found.options, options) &&
    found.encoding === encoding &&
    found.version === version
  );
}

export type PagedFindRunner = (
  tab: string,
  encoding: TextEncoding,
  query: string,
  options: SearchOptions,
  onMatches: (update: {
    readonly matches: readonly ByteRange[];
    readonly done: boolean;
  }) => void,
) => () => void;

export function usePagedFind({
  tab,
  viewing,
  encoding,
  search,
  current,
  found,
  placeOf,
  keep,
  findText,
}: {
  readonly tab: string | undefined;
  readonly viewing: PagedViewing | undefined;
  readonly encoding: TextEncoding;
  readonly search: Search;
  readonly current: number;
  readonly found: PagedFound | undefined;
  readonly placeOf: (tab: string) => number;
  readonly keep: (
    tab: string,
    change: {
      readonly search?: Search;
      readonly current?: number;
      readonly found?: PagedFound;
    },
  ) => void;
  readonly findText: PagedFindRunner;
}) {
  const { query, options } = search;
  const [jump, setJump] = useState(0);
  const awaitingFirst = useRef<string | undefined>(undefined);
  const version = viewing?.version;
  const cachedFound = useEffectEvent(() =>
    foundFor(found, { query, options }, encoding, version) && found.done
      ? found
      : undefined,
  );

  useEffect(() => {
    if (
      tab === undefined ||
      (awaitingFirst.current !== undefined && awaitingFirst.current !== tab)
    ) {
      awaitingFirst.current = undefined;
    }
    if (query === '') {
      if (tab !== undefined && awaitingFirst.current === tab) {
        awaitingFirst.current = undefined;
      }
      return undefined;
    }
    if (viewing === undefined || viewing.tab !== tab) {
      return undefined;
    }
    if (viewing.size === undefined) {
      if (viewing.error !== undefined && awaitingFirst.current === tab) {
        awaitingFirst.current = undefined;
      }
      return undefined;
    }
    const cached = cachedFound();
    if (cached !== undefined) {
      if (awaitingFirst.current === viewing.tab) {
        awaitingFirst.current = undefined;
        if (cached.matches.length > 0) {
          const top = placeOf(viewing.tab);
          keep(viewing.tab, {
            current: firstNotBefore(
              cached.matches,
              (match) => match.start < top,
            ),
          });
          setJump((count) => count + 1);
        }
      }
      return undefined;
    }
    const searched = viewing.version;
    return findText(
      viewing.tab,
      encoding,
      query,
      options,
      ({ matches, done }) => {
        keep(viewing.tab, {
          found: {
            query,
            options,
            encoding,
            version: searched,
            matches,
            done,
          },
        });
        if (awaitingFirst.current === viewing.tab) {
          const top = placeOf(viewing.tab);
          if (
            matches.length > 0 &&
            (done || matches.some((match) => match.start >= top))
          ) {
            awaitingFirst.current = undefined;
            keep(viewing.tab, {
              current: firstNotBefore(matches, (match) => match.start < top),
            });
            setJump((count) => count + 1);
          } else if (done) {
            awaitingFirst.current = undefined;
          }
        }
      },
    );
  }, [tab, viewing, encoding, query, options, findText, keep, placeOf]);

  const ours = foundFor(found, { query, options }, encoding, version);
  const matches = ours ? found.matches : [];
  const shown = Math.min(current, Math.max(0, matches.length - 1));
  const goTo = (index: number) => {
    awaitingFirst.current = undefined;
    if (tab !== undefined) {
      keep(tab, { current: index });
    }
    setJump((count) => count + 1);
  };
  const searchFor = (next: Search) => {
    if (tab === undefined) {
      return;
    }
    if (next.query === '') {
      awaitingFirst.current = undefined;
      keep(tab, { search: next, current: 0 });
      return;
    }
    if (
      viewing?.tab === tab &&
      viewing.size !== undefined &&
      foundFor(found, next, encoding, version) &&
      found.done
    ) {
      awaitingFirst.current = undefined;
      if (found.matches.length > 0) {
        const top = placeOf(tab);
        keep(tab, {
          search: next,
          current: firstNotBefore(found.matches, (match) => match.start < top),
        });
        setJump((count) => count + 1);
      } else {
        keep(tab, { search: next, current: 0 });
      }
      return;
    }
    keep(tab, { search: next, current: 0 });
    awaitingFirst.current = tab;
  };

  const findState: ViewerFind = {
    query,
    options,
    matches,
    current: matches[shown],
    jump,
  };

  return {
    query,
    options,
    matches,
    found: viewerFound(matches.length, shown, ours && found.done),
    find: findState,
    search: (next: string) => searchFor({ query: next, options }),
    choose: (next: SearchOptions) => searchFor({ query, options: next }),
    searchFor,
    step: (by: 1 | -1) => goTo(stepMatch(shown, matches.length, by)),
  };
}
