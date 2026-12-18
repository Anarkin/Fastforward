import { useEffect, useEffectEvent } from 'react';
import { maxColoredBytes } from '../../../components/syntax/shared/colorLimit';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { colorer } from '../../../components/syntax/page/colorer';
import {
  coloredText,
  wholeText,
  withPart,
  type ColoredText,
  type WholeText,
} from './textColors';
import type {
  PagedColorsCache,
  PagedTextCache,
  PagedViewing,
} from './pagedTypes';

export const previewEncoding = (
  viewing: Pick<PagedViewing, 'detected'>,
): TextEncoding => viewing.detected ?? 'utf-8';

export type ReadWholeText = (
  tab: string,
  encoding: TextEncoding,
  onRead: (text: string, lineStarts?: readonly number[]) => void,
) => () => void;

export function usePagedWholeText({
  viewing,
  wanted,
  encoding,
  kept,
  keep,
  readWholeText,
}: {
  readonly viewing: PagedViewing;
  readonly wanted: boolean;
  readonly encoding: TextEncoding;
  readonly kept: PagedTextCache | undefined;
  readonly keep: (tab: string, text: PagedTextCache) => void;
  readonly readWholeText: ReadWholeText;
}): WholeText | undefined {
  const text =
    kept?.encoding === encoding && kept.version === viewing.version
      ? kept.text
      : undefined;
  const readAlready = useEffectEvent(() => text !== undefined);
  const keepNow = useEffectEvent(keep);
  useEffect(() => {
    const { tab, size, version } = viewing;
    if (
      !wanted ||
      size === undefined ||
      size > maxColoredBytes ||
      readAlready()
    ) {
      return undefined;
    }
    return readWholeText(tab, encoding, (read, lineStarts) =>
      keepNow(tab, { encoding, version, text: wholeText(read, lineStarts) }),
    );
  }, [wanted, viewing, encoding, readWholeText]);
  return text;
}

export function usePagedColors({
  tab,
  language,
  encoding,
  whole,
  kept,
  keep,
}: {
  readonly tab: string;
  readonly language: string | undefined;
  readonly encoding: TextEncoding;
  readonly whole: WholeText | undefined;
  readonly kept: PagedColorsCache | undefined;
  readonly keep: (tab: string, colors: PagedColorsCache) => void;
}): ColoredText | undefined {
  const ours =
    kept !== undefined && kept.language === language && kept.whole === whole
      ? kept
      : undefined;
  const coloredAlready = useEffectEvent(() => ours?.done === true);
  const keepNow = useEffectEvent(keep);
  useEffect(() => {
    if (language === undefined || whole === undefined || coloredAlready()) {
      return undefined;
    }
    const plain = coloredText(
      whole.text,
      encoding,
      whole.marked,
      whole.lineStarts,
    );
    let shown = plain;
    return colorer().colorParts(language, plain.code, (part) => {
      if (part !== undefined) {
        shown = withPart(shown, part);
        keepNow(tab, { language, whole, colored: shown, done: part.done });
      }
    });
  }, [tab, language, whole, encoding]);
  return ours?.colored;
}
