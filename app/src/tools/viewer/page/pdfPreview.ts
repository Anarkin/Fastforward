import { useEffect, useRef, useState } from 'react';
import type { PdfPlace } from '../shared/pdf';
import type { MatchesFound } from '../../../lib/shared/textMatches';
import {
  noSearch,
  sameSearchOptions,
  type Search,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';
import type { ShownPdf } from './pdfDocument';
import type { PdfFound } from './pdfFinds';
import { KeptMatch } from './pdfMatch';
import { pdfZoomShown, type PdfZoom } from './pdfZoom';
import { useViewer, useViewerActions } from './store';

export function pdfFound(found: PdfFound | undefined): MatchesFound {
  return {
    current: Math.max(0, (found?.current ?? 0) - 1),
    matches: found?.total ?? 0,
    searching: found === undefined || !found.done,
  };
}

export interface PdfControls {
  readonly query: string;
  readonly options: SearchOptions;
  readonly placeOf: (fingerprint: string) => Promise<PdfPlace | undefined>;
  readonly onPlace: (
    tab: string,
    version: string | undefined,
    fingerprint: string,
    place: PdfPlace,
  ) => void;
  readonly zoomOf: () => PdfZoom | undefined;
  readonly onZoom: (zoom: PdfZoom) => void;
  readonly onFound: (found: PdfFound) => void;
  readonly onShown: (shown: ShownPdf | undefined) => void;
}

export function usePdfPreview(tab: string | undefined) {
  const shown = useRef<ShownPdf>(undefined);
  const {
    readPdfPlace,
    keepPdfPlace,
    flushPdfPlace,
    keptViewer,
    keepViewer,
    keepPdfZoom,
  } = useViewerActions();
  const zoom = useViewer((state) =>
    tab === undefined ? undefined : state.tabs.get(tab)?.pdfZoom,
  );
  const { query, options } = useViewer((state) =>
    tab === undefined
      ? noSearch
      : (state.tabs.get(tab)?.tabView?.pdfFind?.search ?? noSearch),
  );
  const [found, setFound] = useState<PdfFound>();
  const [match] = useState(() => new KeptMatch(undefined));
  useEffect(() => flushPdfPlace, [flushPdfPlace]);
  useEffect(() => {
    if (tab !== undefined) {
      match.seek(keptViewer(tab).pdfFind?.current);
    }
  }, [match, tab, keptViewer]);
  useEffect(() => {
    if (tab === undefined || found === undefined) {
      return;
    }
    const nextCurrent = match.kept ?? found.current;
    const prev = keptViewer(tab).pdfFind;
    if (
      prev !== undefined &&
      prev.current === nextCurrent &&
      prev.search.query === query &&
      sameSearchOptions(prev.search.options, options)
    ) {
      return;
    }
    keepViewer(tab, {
      pdfFind: {
        search: { query, options },
        current: nextCurrent,
      },
    });
  }, [tab, keepViewer, keptViewer, query, options, found, match]);

  const searchFor = (next: Search) => {
    match.drop();
    if (tab !== undefined) {
      keepViewer(tab, { pdfFind: { search: next, current: 0 } });
    }
    setFound(undefined);
    if (next.query === '') {
      shown.current?.closeFind();
    } else {
      shown.current?.find(next.query, next.options, 0);
    }
  };

  const controls: PdfControls = {
    query,
    options,
    placeOf: (fingerprint) =>
      tab === undefined
        ? Promise.resolve(undefined)
        : readPdfPlace(tab, fingerprint),
    onPlace: (placedTab, placedVersion, fingerprint, place) => {
      if (placedVersion !== undefined) {
        keepPdfPlace(placedTab, placedVersion, fingerprint, place);
      }
    },
    zoomOf: () => zoom,
    onZoom: (next) => {
      if (tab !== undefined) {
        keepPdfZoom(tab, next);
      }
    },
    onFound: (next) => {
      setFound(next);
      match.found(next, (by) => shown.current?.find(query, options, by));
    },
    onShown: (opened) => {
      shown.current = opened;
      if (opened === undefined) {
        setFound(undefined);
        flushPdfPlace();
      }
    },
  };

  return {
    controls,
    zoom: {
      ...pdfZoomShown(zoom),
      zoomBy: (steps: number) => shown.current?.zoomBy(steps),
      resetZoom: () => shown.current?.resetZoom(),
    },
    find: {
      query,
      options,
      found: pdfFound(found),
      search: (next: string) => searchFor({ query: next, options }),
      choose: (next: SearchOptions) => searchFor({ query, options: next }),
      searchFor,
      step: (by: 1 | -1) => shown.current?.find(query, options, by),
    },
  };
}
