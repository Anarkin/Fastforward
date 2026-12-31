import { occurrencesOf } from '../../../components/cells/page/marks';
import type { ScreenRow } from '../../../components/cells/page/lines';
import type { KeptText } from '../../../components/cells/page/cellView';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { ScrollSettings } from '../../../lib/page/scrollSettings';
import type { ZoomedFont } from '../../../lib/page/zoom';
import { columnAt } from '../../../lib/page/columns';
import { cellWidthsOf, withTabSize } from '../../../lib/page/textWidths';
import { plainCells } from '../../../lib/page/cellTable';
import { useCellFont } from '../../../components/cells/page/cellFont';
import { ScrollBody } from './scrollBody';
import type {
  PagedAsk,
  PagedColorsCache,
  PagedCopyWhole,
  PagedRowsCache,
  PagedSideways,
  PagedStream,
  PagedTextCache,
  PagedViewing,
  ViewerFind,
} from './pagedTypes';
import { textMarks } from './markPieces';
import { textEnds, textThumb } from './textScroll';
import { CellRows } from './cellRows';
import { usePagedTextRows } from './pagedRows';
import { pagedCellSpan, steppedColumn, useSideways } from './textSideways';
import { segmentsFrom } from './textColors';
import {
  usePagedColors,
  usePagedWholeText,
  type ReadWholeText,
} from './pagedText';
import { maxColoredBytes } from '../../../components/syntax/shared/colorLimit';
import { wholeFile } from './wholeFile';

const aheadScreens = 3;

export interface PagedTextBodyProps {
  readonly encoding: TextEncoding;
  readonly language: string | undefined;
  readonly viewing: PagedViewing;
  readonly find?: ViewerFind | undefined;
  readonly place: () => number;
  readonly onPlace: (byte: number) => void;
  readonly zoom: ZoomedFont;
  readonly scrolling: ScrollSettings;
  readonly wordWrap: boolean;
  readonly showWhitespace: boolean;
  readonly highlightOccurrences: boolean;
  readonly tabSize?: number | undefined;
  readonly allAsked: number;
  readonly autoFocus?: boolean;
  readonly focusName?: string;
  readonly sidewaysAcross: number;
  readonly keptLeft: number | undefined;
  readonly onSidewaysChange: (
    sideways:
      PagedSideways | ((previous: PagedSideways | undefined) => PagedSideways),
  ) => void;
  readonly keptRows: PagedRowsCache | undefined;
  readonly keepRows: (tab: string, rows: PagedRowsCache) => void;
  readonly keptText: PagedTextCache | undefined;
  readonly keepText: (tab: string, text: PagedTextCache) => void;
  readonly keptColors: PagedColorsCache | undefined;
  readonly keepColors: (tab: string, colors: PagedColorsCache) => void;
  readonly readWholeText: ReadWholeText;
  readonly keptSelection: KeptText | undefined;
  readonly onKeptSelection: (kept: KeptText | undefined) => void;
  readonly post: (message: PagedAsk) => void;
  readonly listen: (handler: (message: PagedStream) => void) => () => void;
  readonly copyWhole: PagedCopyWhole;
}

export function PagedTextBody({
  encoding,
  language,
  viewing,
  find,
  place,
  onPlace,
  zoom,
  scrolling,
  wordWrap,
  showWhitespace,
  highlightOccurrences,
  tabSize,
  allAsked,
  autoFocus,
  focusName,
  sidewaysAcross,
  keptLeft,
  onSidewaysChange,
  keptRows,
  keepRows,
  keptText,
  keepText,
  keptColors,
  keepColors,
  readWholeText,
  keptSelection,
  onKeptSelection,
  post,
  listen,
  copyWhole,
}: PagedTextBodyProps) {
  const all = useMemo(() => wholeFile(viewing.size ?? 0), [viewing.size]);
  const sidewaysBody = `text ${encoding}`;
  const across = sidewaysAcross;
  const { tab, size } = viewing;
  const sidewaysKey = `${tab}:${sidewaysBody}`;
  const lastSidewaysKey = useRef(sidewaysKey);
  const sidewaysColumn = useRef<number>(undefined);
  const sidewaysLeft = useRef<number>(undefined);
  useLayoutEffect(() => {
    if (lastSidewaysKey.current !== sidewaysKey) {
      lastSidewaysKey.current = sidewaysKey;
      sidewaysColumn.current = undefined;
      sidewaysLeft.current = undefined;
    }
  }, [sidewaysKey]);
  const [measured, setMeasured] = useState<number>();
  const screen = measured ?? 1;
  const [columns, setColumns] = useState<number>();
  const { font, onFont, table, widths, dotLook } = useCellFont(tabSize);
  const counting =
    widths ?? withTabSize(cellWidthsOf(table ?? plainCells), tabSize);
  const [copy, setCopy] = useState<{
    readonly key: string;
    readonly text: string;
  }>();
  const cellKey = `${tab}:${encoding}`;
  if (copy !== undefined && copy.key !== cellKey) {
    setCopy(undefined);
  }
  const activeCopy = copy?.key === cellKey ? copy.text : undefined;
  const onSelected = useCallback(
    (next: string | undefined) =>
      setCopy(next === undefined ? undefined : { key: cellKey, text: next }),
    [cellKey],
  );
  const copiesIn = useMemo(
    () => occurrencesOf(highlightOccurrences ? activeCopy : undefined),
    [highlightOccurrences, activeCopy],
  );
  const wrapAt =
    wordWrap && columns !== undefined && Number.isFinite(columns)
      ? columns
      : undefined;
  const least = wrapAt === undefined ? screen * 3 : 1;
  const { rows, loaded, move, jump, perRow, lastTop, scale } = usePagedTextRows(
    {
      post,
      listen,
      viewing,
      encoding,
      measured,
      screen,
      wrapAt,
      counting,
      least,
      place,
      onPlace,
      find,
      keptRows,
      keepRows,
    },
  );
  const whole = wrapAt === undefined;
  const text = usePagedWholeText({
    viewing,
    wanted: language !== undefined || whole,
    encoding,
    kept: keptText,
    keep: keepText,
    readWholeText,
  });
  const colored = usePagedColors({
    tab,
    language,
    encoding,
    whole: text,
    kept: keptColors,
    keep: keepColors,
  });
  const segmentsOf = useMemo(() => colored && segmentsFrom(colored), [colored]);
  const shown = loaded.rows.slice(loaded.top, loaded.top + screen + 2);
  const { width, parts, partOf } = useSideways({
    whole,
    text,
    rows,
    shown,
    tab,
    version: viewing.version,
    rowsVersion: loaded.version,
    encoding,
    counting,
    columns,
    across,
  });
  const keepSideways = () => {
    onSidewaysChange((previous) => {
      const stored = previous?.body === sidewaysBody ? previous : undefined;
      return {
        body: sidewaysBody,
        left: sidewaysLeft.current ?? stored?.left ?? 0,
        column: sidewaysColumn.current ?? stored?.column ?? 0,
      };
    });
  };
  const onAcross = (column: number) => {
    sidewaysColumn.current = column;
    if (steppedColumn(column) !== across) {
      keepSideways();
    }
  };
  const onLeft = (left: number) => {
    sidewaysLeft.current = left;
    keepSideways();
  };
  const finding = find !== undefined && find.query !== '';
  const target = find?.current;
  const matched =
    whole && target !== undefined
      ? shown.find((row) => target.start >= row.start && target.start < row.end)
      : undefined;
  const matchStart =
    matched === undefined || find === undefined
      ? undefined
      : textMarks(
          matched.row,
          find.query,
          find.options,
          find.matches,
          target,
          encoding,
        ).find((mark) => mark.current)?.start;
  const jumps = find?.jump ?? 0;
  const marksOf = (row: ScreenRow) =>
    find === undefined || !finding
      ? copiesIn(row.row.text)
      : textMarks(
          row.row,
          find.query,
          find.options,
          find.matches,
          find.current,
          encoding,
        );
  const shownColumns =
    columns !== undefined && Number.isFinite(columns) ? columns : 0;
  const { first: firstCell, columns: cellColumns } = pagedCellSpan({
    whole,
    across,
    shownColumns,
    width,
    char: font.char,
    ratio: devicePixelRatio,
  });

  return (
    <ScrollBody
      zoom={zoom}
      scrolling={scrolling}
      autoFocus={autoFocus}
      focusName={focusName}
      scrollKey={sidewaysKey}
      numbered
      matches={find?.matches}
      currentMatch={find?.current}
      size={size}
      thumb={textThumb(loaded, screen, size ?? 0, perRow, lastTop, scale)}
      ends={textEnds(loaded, screen, size ?? 0)}
      lead={loaded.top}
      onScreen={setMeasured}
      onColumns={setColumns}
      onFont={onFont}
      move={move}
      jump={jump}
      jumps={jumps}
      error={viewing.error}
      width={width}
      wrapped={!whole}
      onSideways={onAcross}
      keptLeft={keptLeft}
      settled={
        (text !== undefined ||
          (size !== undefined &&
            size > maxColoredBytes &&
            loaded.version === viewing.version &&
            loaded.rows.length > 0)) &&
        widths !== undefined
      }
      onLeft={onLeft}
      reveal={
        matched === undefined || matchStart === undefined
          ? undefined
          : {
              column: columnAt(matched.row.text, matchStart, 0, counting),
              asked: jumps,
            }
      }
    >
      {table !== undefined && (
        <CellRows
          key={cellKey}
          rows={shown}
          parts={parts}
          wrapAt={wrapAt}
          colored={colored}
          segmentsOf={segmentsOf}
          marksOf={marksOf}
          showWhitespace={showWhitespace}
          widths={widths}
          font={font}
          dotLook={dotLook}
          ahead={[
            ...loaded.rows.slice(
              loaded.top + shown.length,
              loaded.top + shown.length * aheadScreens,
            ),
            ...loaded.rows
              .slice(Math.max(0, loaded.top - shown.length), loaded.top)
              .toReversed(),
          ].map((row) => ({ row, part: partOf(row) }))}
          held={loaded.rows}
          contentVersion={loaded.version}
          text={text?.text}
          onSelected={onSelected}
          kept={keptSelection}
          onKept={onKeptSelection}
          move={move}
          first={firstCell}
          columns={cellColumns}
          allAsked={allAsked}
          all={all}
          onCopiedAll={() => copyWhole('text', encoding)}
        />
      )}
    </ScrollBody>
  );
}
