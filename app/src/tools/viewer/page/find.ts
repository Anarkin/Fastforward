import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ByteRange } from '../shared/protocol';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  stepMatch,
  type MatchesFound,
  firstNotBefore,
} from '../../../lib/shared/textMatches';
import {
  noSearch,
  sameSearchOptions,
  type Search,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';
import type { Viewing } from './viewing';
import { useViewer, useViewerActions } from './store';
import type { ViewerFound } from './tabParts';

export interface ViewerFind {
  readonly query: string;
  readonly options: SearchOptions;
  readonly matches: readonly ByteRange[];
  readonly current: ByteRange | undefined;
  readonly jump: number;
}

export function viewerFound(
  found: number,
  current: number,
  done: boolean,
): MatchesFound {
  return { current, matches: found, searching: !done };
}

function foundFor(
  found: ViewerFound | undefined,
  { query, options }: Search,
  encoding: TextEncoding,
  version: string | undefined,
): found is ViewerFound {
  return (
    found !== undefined &&
    found.query === query &&
    sameSearchOptions(found.options, options) &&
    found.encoding === encoding &&
    found.version === version
  );
}

export function useViewerFind(
  tab: string | undefined,
  viewing: Viewing | undefined,
  encoding: TextEncoding,
) {
  const { findText, keepViewer, placeOf } = useViewerActions();
  const { query, options } = useViewer((state) =>
    tab === undefined
      ? noSearch
      : (state.tabs.get(tab)?.tabView?.search ?? noSearch),
  );
  const current = useViewer((state) =>
    tab === undefined ? 0 : (state.tabs.get(tab)?.tabView?.current ?? 0),
  );
  const found = useViewer((state) =>
    tab === undefined ? undefined : state.tabs.get(tab)?.cache?.found,
  );
  const [jump, setJump] = useState(0);
  const awaitingFirst = useRef<string | undefined>(undefined);
  const version = viewing?.version;
  const cachedFound = useEffectEvent(() =>
    foundFor(found, { query, options }, encoding, version) && found.done
      ? found
      : undefined,
  );

  useEffect(() => {
    if (query === '') {
      if (tab !== undefined && awaitingFirst.current === tab) {
        awaitingFirst.current = undefined;
      }
      return undefined;
    }
    if (viewing?.size === undefined || viewing.tab !== tab) {
      return undefined;
    }
    const cached = cachedFound();
    if (cached !== undefined) {
      if (awaitingFirst.current === viewing.tab) {
        awaitingFirst.current = undefined;
        if (cached.matches.length > 0) {
          const top = placeOf(viewing.tab);
          keepViewer(viewing.tab, {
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
        keepViewer(viewing.tab, {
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
            keepViewer(viewing.tab, {
              current: firstNotBefore(matches, (match) => match.start < top),
            });
            setJump((count) => count + 1);
          } else if (done) {
            awaitingFirst.current = undefined;
          }
        }
      },
    );
  }, [tab, viewing, encoding, query, options, findText, keepViewer, placeOf]);

  const ours = foundFor(found, { query, options }, encoding, version);
  const matches = ours ? found.matches : [];
  const shown = Math.min(current, Math.max(0, matches.length - 1));
  const goTo = (index: number) => {
    if (tab !== undefined) {
      keepViewer(tab, { current: index });
    }
    setJump((count) => count + 1);
  };
  const searchFor = (next: Search) => {
    if (tab === undefined) {
      return;
    }
    if (next.query === '') {
      awaitingFirst.current = undefined;
      keepViewer(tab, { search: next, current: 0 });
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
        keepViewer(tab, {
          search: next,
          current: firstNotBefore(found.matches, (match) => match.start < top),
        });
        setJump((count) => count + 1);
      } else {
        keepViewer(tab, { search: next, current: 0 });
      }
      return;
    }
    keepViewer(tab, { search: next, current: 0 });
    awaitingFirst.current = tab;
  };

  return {
    query,
    options,
    matches,
    found: viewerFound(matches.length, shown, ours && found.done),
    find: {
      query,
      options,
      matches,
      current: matches[shown],
      jump,
    },
    search: (next: string) => searchFor({ query: next, options }),
    choose: (next: SearchOptions) => searchFor({ query, options: next }),
    searchFor,
    step: (by: 1 | -1) => goTo(stepMatch(shown, matches.length, by)),
  };
}

export interface ViewerSearch {
  readonly query: string;
  readonly options: SearchOptions;
  readonly found: MatchesFound;
  readonly search: (query: string) => void;
  readonly choose: (options: SearchOptions) => void;
  readonly searchFor: (search: Search) => void;
  readonly step: (by: 1 | -1) => void;
}
