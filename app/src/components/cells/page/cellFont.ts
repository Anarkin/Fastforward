import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useCellTable, type CellTable } from '../../../lib/page/cellTable';
import { watchDevicePixels } from '../../../lib/page/devicePixels';
import { fontDotLook, type DotLook } from '../../../lib/page/dotLook';
import {
  textWidths,
  withTabSize,
  type TextWidths,
} from '../../../lib/page/textWidths';
import type { CellFont } from './cellLook';

interface CellFontMeasured {
  readonly font: CellFont;
  readonly onFont: (char: number, family: string, spacing: number) => void;
  readonly table: CellTable | undefined;
  readonly widths: TextWidths | undefined;
  readonly dotLook: DotLook | undefined;
}

const subscribeDevicePixels = (onChange: () => void) =>
  watchDevicePixels(onChange);

const readDevicePixels = () => window.devicePixelRatio;

export function useCellFont(tabSize?: number): CellFontMeasured {
  const [font, setFont] = useState<CellFont>({
    char: 0,
    family: '',
    spacing: 0,
  });
  const onFont = useCallback(
    (char: number, family: string, spacing: number) =>
      setFont((last) =>
        last.char === char && last.family === family && last.spacing === spacing
          ? last
          : { char, family, spacing },
      ),
    [],
  );
  const table = useCellTable();
  const widths = useMemo(
    () =>
      font.char > 0 && table !== undefined
        ? withTabSize(
            textWidths(font.char, font.family, font.spacing, table),
            tabSize,
          )
        : undefined,
    [font, table, tabSize],
  );
  const ratio = useSyncExternalStore(subscribeDevicePixels, readDevicePixels);
  const dotLook = useMemo(
    () => fontDotLook(font.family, font.char, 1 / ratio),
    [font, ratio],
  );
  return { font, onFont, table, widths, dotLook };
}
