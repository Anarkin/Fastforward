import { useCallback } from 'react';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  previewEncoding,
  usePagedWholeText,
} from '../../../components/viewer/page/pagedText';
import type { PagedTextCache } from '../../../components/viewer/page/pagedTypes';
import type { WholeText } from '../../../components/viewer/page/textColors';
import type { Viewing } from './viewing';
import { useViewer, useViewerActions } from './store';

export { previewEncoding };

export function useWholeText(
  viewing: Viewing,
  wanted: boolean,
  encoding: TextEncoding,
): WholeText | undefined {
  const { readWholeText, keepViewer } = useViewerActions();
  const kept = useViewer((state) => state.tabs.get(viewing.tab)?.cache?.text);
  const keep = useCallback(
    (tab: string, text: PagedTextCache) => keepViewer(tab, { text }),
    [keepViewer],
  );
  return usePagedWholeText({
    viewing,
    wanted,
    encoding,
    kept,
    keep,
    readWholeText,
  });
}
