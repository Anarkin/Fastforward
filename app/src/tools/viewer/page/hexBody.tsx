import type { KeptText } from '../../../components/cells/page/cellView';
import { useCallback } from 'react';
import {
  PagedByteBody,
  type ByteLayout,
} from '../../../components/viewer/page/pagedHexBody';
import type {
  PagedBytesCache,
  PagedSideways,
  PagedStream,
} from '../../../components/viewer/page/pagedTypes';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { useShell } from '../../../shell/page/store';
import type { ViewerFind } from './find';
import type { Viewing } from './viewing';
import { useViewer, useViewerActions } from './store';
import { keptSelectionOf, selectionKept } from './tabSelection';

export type { ByteLayout };

export function ByteBody({
  layout,
  viewing,
  find,
  onPlace,
}: {
  layout: ByteLayout;
  viewing: Viewing;
  find?: ViewerFind;
  onPlace: (byte: number) => void;
}) {
  const {
    request: post,
    listenViewer,
    keptViewer,
    keepViewer,
    placeOf: tabPlaceOf,
    keepPlace,
    copyWhole,
  } = useViewerActions();
  const { tab, version } = viewing;
  const zoom = useTabZoom(tab);
  const scrolling = useShell((state) => state.scrolling);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const highlightOccurrences = useShell(
    (state) => state.textView.highlightOccurrences,
  );
  const allAsked = useViewer((state) => state.allAsked);
  const topByte = useViewer((state) => state.tabs.get(tab)?.place ?? 0);
  const bytes = useViewer((state) => state.tabs.get(tab)?.cache?.bytes);
  const selected = useViewer((state) => state.tabs.get(tab)?.tabView?.selected);
  const body = layout === 'hex' ? 'hex' : 'bytes';
  const storedSideways = keptViewer(tab).sideways;
  const keptLeft =
    storedSideways?.body === body ? storedSideways.left : undefined;
  const placeOf = useCallback(() => tabPlaceOf(tab), [tabPlaceOf, tab]);
  const setTopByte = useCallback(
    (byte: number) => keepPlace(tab, byte),
    [keepPlace, tab],
  );
  const onSidewaysChange = useCallback(
    (next: PagedSideways) => keepViewer(tab, { sideways: next }),
    [keepViewer, tab],
  );
  const setBytes = useCallback(
    (next: PagedBytesCache | undefined) => keepViewer(tab, { bytes: next }),
    [keepViewer, tab],
  );
  const listen = useCallback(
    (handler: (message: PagedStream) => void) =>
      listenViewer((message) => {
        if (message.type !== 'pdfPlace' && message.type !== 'foundMarkdown') {
          handler(message);
        }
      }),
    [listenViewer],
  );
  const selectionFor = useCallback(
    (bodyKey: string) => keptSelectionOf(selected, bodyKey, version),
    [selected, version],
  );
  const onSelectionChange = useCallback(
    (bodyKey: string, next: KeptText | undefined) =>
      keepViewer(tab, { selected: selectionKept(next, bodyKey, version) }),
    [keepViewer, tab, version],
  );
  return (
    <PagedByteBody
      layout={layout}
      viewing={viewing}
      find={find}
      onPlace={onPlace}
      zoom={zoom}
      scrolling={scrolling}
      showWhitespace={showWhitespace}
      highlightOccurrences={highlightOccurrences}
      allAsked={allAsked}
      topByte={topByte}
      placeOf={placeOf}
      setTopByte={setTopByte}
      keptLeft={keptLeft}
      onSidewaysChange={onSidewaysChange}
      bytes={bytes}
      setBytes={setBytes}
      selectionFor={selectionFor}
      onSelectionChange={onSelectionChange}
      post={post}
      listen={listen}
      copyWhole={copyWhole}
    />
  );
}
