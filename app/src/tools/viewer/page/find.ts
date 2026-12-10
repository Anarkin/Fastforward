import { useCallback } from 'react';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  usePagedFind,
  viewerFound,
} from '../../../components/viewer/page/pagedFind';
import type {
  PagedFound,
  ViewerFind,
  ViewerSearch,
} from '../../../components/viewer/page/pagedTypes';
import { noSearch, type Search } from '../../../lib/shared/searchOptions';
import type { Viewing } from './viewing';
import { useViewer, useViewerActions } from './store';

export { viewerFound, type ViewerFind, type ViewerSearch };

export function useViewerFind(
  tab: string | undefined,
  viewing: Viewing | undefined,
  encoding: TextEncoding,
) {
  const { findText, keepViewer, placeOf } = useViewerActions();
  const search = useViewer((state) =>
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
  const keep = useCallback(
    (
      target: string,
      change: {
        readonly search?: Search;
        readonly current?: number;
        readonly found?: PagedFound;
      },
    ) => keepViewer(target, change),
    [keepViewer],
  );
  return usePagedFind({
    tab,
    viewing,
    encoding,
    search,
    current,
    found,
    placeOf,
    keep,
    findText,
  });
}
