import { useCallback } from 'react';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { PagedTextBody } from '../../../components/viewer/page/pagedTextBody';
import { steppedColumn } from '../../../components/viewer/page/textSideways';
import type {
  PagedColorsCache,
  PagedRowsCache,
  PagedSideways,
  PagedStream,
  PagedTextCache,
} from '../../../components/viewer/page/pagedTypes';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { useShell } from '../../../shell/page/store';
import type { Viewing } from './viewing';
import type { ViewerFind } from './find';
import { useViewer, useViewerActions } from './store';
import { useKeptSelection } from './tabSelection';

export function TextBody({
  encoding,
  language,
  viewing,
  find,
  place,
  onPlace,
}: {
  encoding: TextEncoding;
  language: string | undefined;
  viewing: Viewing;
  find?: ViewerFind;
  place: () => number;
  onPlace: (byte: number) => void;
}) {
  const {
    request: post,
    listenViewer,
    keptViewer,
    keepViewer,
    readWholeText,
    copyWhole,
  } = useViewerActions();
  const { tab } = viewing;
  const allAsked = useViewer((state) => state.allAsked);
  const sidewaysBody = `text ${encoding}`;
  const sidewaysAcross = useViewer((state) => {
    const stored = state.tabs.get(tab)?.tabView?.sideways;
    return stored?.body === sidewaysBody ? steppedColumn(stored.column) : 0;
  });
  const storedSideways = keptViewer(tab).sideways;
  const keptLeft =
    storedSideways?.body === sidewaysBody ? storedSideways.left : undefined;
  const keptRows = useViewer((state) => state.tabs.get(tab)?.cache?.rows);
  const keptText = useViewer((state) => state.tabs.get(tab)?.cache?.text);
  const keptColors = useViewer((state) => state.tabs.get(tab)?.cache?.colors);
  const tabSize = useViewer((state) => state.tabs.get(tab)?.fileTabSize)?.size;
  const zoom = useTabZoom(tab);
  const scrolling = useShell((state) => state.scrolling);
  const wordWrap = useShell((state) => state.textView.wordWrap);
  const showWhitespace = useShell((state) => state.textView.showWhitespace);
  const highlightOccurrences = useShell(
    (state) => state.textView.highlightOccurrences,
  );
  const { kept: keptSelection, onKept: onKeptSelection } = useKeptSelection(
    tab,
    `text ${encoding}`,
    viewing.version,
  );
  const onSidewaysChange = useCallback(
    (
      next:
        | PagedSideways
        | ((previous: PagedSideways | undefined) => PagedSideways),
    ) =>
      keepViewer(tab, {
        sideways:
          typeof next === 'function' ? next(keptViewer(tab).sideways) : next,
      }),
    [keepViewer, keptViewer, tab],
  );
  const keepRows = useCallback(
    (target: string, rows: PagedRowsCache) => keepViewer(target, { rows }),
    [keepViewer],
  );
  const keepText = useCallback(
    (target: string, text: PagedTextCache) => keepViewer(target, { text }),
    [keepViewer],
  );
  const keepColors = useCallback(
    (target: string, colors: PagedColorsCache) =>
      keepViewer(target, { colors }),
    [keepViewer],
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
  return (
    <PagedTextBody
      encoding={encoding}
      language={language}
      viewing={viewing}
      find={find}
      place={place}
      onPlace={onPlace}
      zoom={zoom}
      scrolling={scrolling}
      wordWrap={wordWrap}
      showWhitespace={showWhitespace}
      highlightOccurrences={highlightOccurrences}
      tabSize={tabSize}
      allAsked={allAsked}
      sidewaysAcross={sidewaysAcross}
      keptLeft={keptLeft}
      onSidewaysChange={onSidewaysChange}
      keptRows={keptRows}
      keepRows={keepRows}
      keptText={keptText}
      keepText={keepText}
      keptColors={keptColors}
      keepColors={keepColors}
      readWholeText={readWholeText}
      keptSelection={keptSelection}
      onKeptSelection={onKeptSelection}
      post={post}
      listen={listen}
      copyWhole={copyWhole}
    />
  );
}
