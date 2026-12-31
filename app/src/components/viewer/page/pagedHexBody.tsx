import type { FindMark } from '../../../components/cells/page/marks';
import type { ScreenRow, TextLine } from '../../../components/cells/page/lines';
import type { KeptText, TipOf } from '../../../components/cells/page/cellView';
import type { SegmentsOf } from '../../../components/cells/page/cellPainting';
import type { RowAhead } from '../../../components/cells/page/glyphWarmth';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useState,
} from 'react';
import { useCellFont } from '../../../components/cells/page/cellFont';
import type { ScrollSettings } from '../../../lib/page/scrollSettings';
import type { ZoomedFont } from '../../../lib/page/zoom';
import { byteText } from '../shared/byteText';
import { maxBytesAsked, type ByteRange } from '../shared/protocol';
import { rowsAboveMatch } from './pagedRows';
import { RowRequests } from './rowRequests';
import { byteMarks, hexLineMarks } from './markPieces';
import { CellRows } from './cellRows';
import { wholeFile } from './wholeFile';
import { ScrollBody } from './scrollBody';
import { rowEnds } from './scrollThumbs';
import {
  byteTipAt,
  bytesToAsk,
  hexLine,
  hexRow,
  hexRowBytes,
  hexSegments,
  hexShape,
  offsetDigits,
  withBlankBytes,
  type LoadedBytes,
} from './hex';
import { bytesFound, hexBytes, selectedBytes } from './byteCopies';
import type {
  PagedAsk,
  PagedBytesCache,
  PagedCopyWhole,
  PagedSideways,
  PagedStream,
  PagedViewing,
  ViewerFind,
} from './pagedTypes';

export type ByteLayout = 'hex' | 'text';

const minTextColumns = 16;
const noRanges: readonly ByteRange[] = [];
const noMarks: readonly FindMark[] = [];
const noRowsAhead: readonly RowAhead[] = [];

interface SelectedBytes {
  readonly key: string;
  readonly bytes: readonly number[];
}

export interface PagedByteBodyProps {
  readonly layout: ByteLayout;
  readonly viewing: PagedViewing;
  readonly find?: ViewerFind | undefined;
  readonly onPlace: (byte: number) => void;
  readonly zoom: ZoomedFont;
  readonly scrolling: ScrollSettings;
  readonly showWhitespace: boolean;
  readonly highlightOccurrences: boolean;
  readonly allAsked: number;
  readonly autoFocus?: boolean;
  readonly focusName?: string;
  readonly topByte: number;
  readonly placeOf: () => number;
  readonly setTopByte: (byte: number) => void;
  readonly keptLeft: number | undefined;
  readonly onSidewaysChange: (sideways: PagedSideways) => void;
  readonly bytes: PagedBytesCache | undefined;
  readonly setBytes: (next: PagedBytesCache | undefined) => void;
  readonly selectionFor: (bodyKey: string) => KeptText | undefined;
  readonly onSelectionChange: (
    bodyKey: string,
    kept: KeptText | undefined,
  ) => void;
  readonly post: (message: PagedAsk) => void;
  readonly listen: (handler: (message: PagedStream) => void) => () => void;
  readonly copyWhole: PagedCopyWhole;
}

export function PagedByteBody({
  layout,
  viewing,
  find,
  onPlace,
  zoom,
  scrolling,
  showWhitespace,
  highlightOccurrences,
  allAsked,
  autoFocus,
  focusName,
  topByte,
  placeOf,
  setTopByte,
  keptLeft,
  onSidewaysChange,
  bytes: keptBytes,
  setBytes,
  selectionFor,
  onSelectionChange,
  post,
  listen,
  copyWhole,
}: PagedByteBodyProps) {
  const { tab, version } = viewing;
  const size = viewing.size ?? 0;
  const all = useMemo(() => wholeFile(size), [size]);
  const [screen, setScreen] = useState(1);
  const [columns, setColumns] = useState(minTextColumns);
  const onColumns = useCallback((next: number) => {
    if (Number.isFinite(next)) {
      setColumns(next);
    }
  }, []);
  const body = layout === 'hex' ? 'hex' : 'bytes';
  const onLeft = useCallback(
    (left: number) => onSidewaysChange({ body, left, column: 0 }),
    [onSidewaysChange, body],
  );
  const bytes =
    keptBytes?.version === version || viewing.size !== undefined
      ? keptBytes
      : undefined;
  const fresh = bytes?.version === version ? bytes : undefined;
  const rowBytes =
    layout === 'hex'
      ? hexRowBytes
      : Math.min(
          maxBytesAsked,
          Math.max(
            minTextColumns,
            Number.isFinite(columns) ? Math.floor(columns) : minTextColumns,
          ),
        );
  const selectionBody = `${layout} ${rowBytes}`;
  const cellKey = `${tab}:${selectionBody}`;
  const keptSelection = selectionFor(selectionBody);
  const onKeptSelection = useCallback(
    (kept: KeptText | undefined) => onSelectionChange(selectionBody, kept),
    [onSelectionChange, selectionBody],
  );
  const rowCount = Math.ceil(size / rowBytes);
  const lastTop = Math.max(0, rowCount - screen);
  const top = Math.min(Math.floor(topByte / rowBytes), lastTop);
  useEffect(() => onPlace(topByte), [topByte, onPlace]);

  const requests = useMemo(
    () =>
      new RowRequests<LoadedBytes & { readonly version: string | undefined }>(
        (request, { start, length }) =>
          post({ type: 'readBytes', tab, request, start, length }),
      ),
    [post, tab],
  );

  useEffect(
    () =>
      listen((message) => {
        if (message.type !== 'bytes' || message.tab !== tab) {
          return;
        }
        const asked = requests.answered(message.request);
        if (asked !== undefined) {
          setBytes({
            version: asked.version,
            start: message.start,
            data: message.data,
            asked: asked.length,
          });
        }
      }),
    [listen, tab, requests, setBytes],
  );

  useEffect(() => {
    if (viewing.size !== undefined) {
      requests.restart();
    }
  }, [requests, viewing]);

  useEffect(() => {
    if (viewing.size === undefined) {
      return;
    }
    const wanted = bytesToAsk(
      top,
      screen,
      viewing.size,
      fresh && {
        start: fresh.start,
        length: Math.max(fresh.data.length, fresh.asked),
      },
      rowBytes,
    );
    if (wanted !== undefined) {
      requests.ask({ ...wanted, version: viewing.version });
    }
  }, [requests, top, screen, viewing, fresh, rowBytes]);

  const move = useCallback(
    (by: number) =>
      setTopByte(
        Math.max(
          0,
          Math.min(
            Math.min(Math.floor(placeOf() / rowBytes), lastTop) + by,
            lastTop,
          ),
        ) * rowBytes,
      ),
    [lastTop, rowBytes, placeOf, setTopByte],
  );
  const jump = useCallback(
    (share: number, part?: (fraction: number) => void) => {
      const row = share * lastTop;
      const whole = part ? Math.floor(row) : Math.round(row);
      setTopByte(whole * rowBytes);
      part?.(row - whole);
    },
    [lastTop, rowBytes, setTopByte],
  );

  const goToMatch = useEffectEvent(() => {
    const target = find?.current;
    if (target === undefined) {
      return;
    }
    const row = Math.floor(target.start / rowBytes);
    if (row < top || row >= top + screen) {
      setTopByte(Math.max(0, row - rowsAboveMatch) * rowBytes);
    }
  });
  const jumps = find?.jump ?? 0;
  useEffect(() => {
    if (jumps > 0) {
      goToMatch();
    }
  }, [jumps]);
  const finding = find !== undefined && find.query !== '';
  const [copy, setCopy] = useState<{
    readonly key: string;
    readonly text: string;
  }>();
  if (copy !== undefined && copy.key !== cellKey) {
    setCopy(undefined);
  }
  const activeCopy = copy?.key === cellKey ? copy.text : undefined;
  const onSelected = useCallback(
    (next: string | undefined) =>
      setCopy(next === undefined ? undefined : { key: cellKey, text: next }),
    [cellKey],
  );
  const selection = keptSelection?.selection;
  const selectedKey =
    selection === undefined
      ? undefined
      : `${tab}:${version ?? ''}:${selectionBody}:${JSON.stringify(selection)}`;
  const [taken, setTaken] = useState<SelectedBytes>();
  useEffect(() => {
    if (selection === undefined || selectedKey === undefined) {
      setTaken(undefined);
      return;
    }
    if (bytes === undefined || taken?.key === selectedKey) {
      return;
    }
    const sought = selectedBytes(selection, bytes);
    if (sought.length > 0) {
      setTaken({ key: selectedKey, bytes: sought });
    }
  }, [selection, selectedKey, bytes, taken]);
  const copiedBytes = useMemo(() => {
    if (bytes === undefined || !highlightOccurrences || finding) {
      return noRanges;
    }
    const sought =
      layout === 'hex'
        ? activeCopy === undefined
          ? []
          : hexBytes(activeCopy)
        : taken?.key === selectedKey
          ? (taken?.bytes ?? [])
          : [];
    return bytesFound(bytes.start, bytes.data, sought);
  }, [
    layout,
    activeCopy,
    taken,
    selectedKey,
    bytes,
    highlightOccurrences,
    finding,
  ]);
  const marksOf = (offset: number, length: number) =>
    find === undefined
      ? []
      : byteMarks(offset, length, find.matches, find.current);

  const digits = offsetDigits(size);
  const segmentsOf = useMemo((): SegmentsOf | undefined => {
    const plain =
      layout === 'hex'
        ? (row: TextLine) => hexSegments(row.text, digits)
        : undefined;
    if (bytes === undefined) {
      return plain;
    }
    const textAt = layout === 'hex' ? hexLine(hexRow(0, [], digits)).textAt : 0;
    return (row) => {
      const from = row.start - bytes.start;
      return withBlankBytes(
        plain?.(row) ?? [{ text: row.text }],
        textAt,
        from < 0 ? [] : bytes.data.slice(from, from + rowBytes),
        showWhitespace,
      );
    };
  }, [layout, digits, showWhitespace, bytes, rowBytes]);
  const tipOf = useMemo((): TipOf | undefined => {
    if (bytes === undefined) {
      return undefined;
    }
    const textAt = layout === 'hex' ? hexLine(hexRow(0, [], digits)).textAt : 0;
    return (row, from) =>
      byteTipAt(bytes.data, bytes.start, row.start, from, textAt, rowBytes);
  }, [layout, digits, bytes, rowBytes]);
  const { font, onFont, table, widths, dotLook } = useCellFont();
  const marks = new Map<number, readonly FindMark[]>();
  const copies = new Map<number, readonly FindMark[]>();
  const isRead = (offset: number): boolean =>
    bytes !== undefined &&
    offset >= bytes.start &&
    offset < size &&
    offset + Math.min(rowBytes, size - offset) <=
      bytes.start + bytes.data.length;
  const rowAt = (offset: number): ScreenRow => {
    const from = offset - (bytes?.start ?? 0);
    const data = isRead(offset)
      ? bytes?.data.slice(from, from + rowBytes)
      : undefined;
    const found = data === undefined ? [] : marksOf(offset, data.length);
    const copied =
      data === undefined
        ? []
        : byteMarks(offset, data.length, copiedBytes, undefined).map(
            (mark): FindMark => ({ ...mark, occurrence: true }),
          );
    const line =
      layout === 'hex'
        ? hexLine(hexRow(offset, data ?? [], digits), data !== undefined)
        : undefined;
    const text = line?.text ?? (data === undefined ? '' : byteText(data));
    if (found.length > 0) {
      marks.set(
        offset,
        line === undefined
          ? found
          : hexLineMarks(found, line.bytesAt, line.textAt),
      );
    }
    if (copied.length > 0) {
      copies.set(
        offset,
        line === undefined
          ? copied
          : hexLineMarks(copied, line.bytesAt, line.textAt),
      );
    }
    const end = offset + rowBytes;
    return {
      start: offset,
      end,
      row: {
        start: offset,
        end,
        text,
        ...(layout === 'text' && { cut: true as const }),
      },
      index: 0,
      from: 0,
      to: text.length,
      indent: 0,
      breakAt: undefined,
      hanging: [],
    };
  };
  const rows: ScreenRow[] = Array.from(
    { length: Math.max(0, Math.min(rowCount - top, screen + 2)) },
    (_, index) => rowAt((top + index) * rowBytes),
  );
  const firstHeld =
    bytes === undefined ? 0 : Math.ceil(bytes.start / rowBytes) * rowBytes;
  const heldEnd = bytes === undefined ? 0 : bytes.start + bytes.data.length;
  const held: ScreenRow[] =
    bytes === undefined
      ? rows
      : Array.from(
          {
            length: Math.max(0, Math.ceil((heldEnd - firstHeld) / rowBytes)),
          },
          (_, index) => firstHeld + index * rowBytes,
        )
          .filter(isRead)
          .map(
            (offset) =>
              rows.find((row) => row.start === offset) ?? rowAt(offset),
          );

  return (
    <ScrollBody
      zoom={zoom}
      scrolling={scrolling}
      autoFocus={autoFocus}
      focusName={focusName}
      scrollKey={`${tab}:${body}`}
      numbered={layout === 'text'}
      matches={find?.matches}
      currentMatch={find?.current}
      size={size}
      thumb={
        lastTop === 0
          ? undefined
          : {
              start: lastTop === 0 ? 0 : top / lastTop,
              length: Math.min(1, screen / rowCount),
            }
      }
      ends={rowEnds(top, lastTop)}
      lead={top}
      onScreen={setScreen}
      onColumns={onColumns}
      onFont={onFont}
      move={move}
      jump={jump}
      jumps={jumps}
      error={viewing.error}
      keptLeft={keptLeft}
      settled={fresh !== undefined}
      onLeft={onLeft}
    >
      {table !== undefined && (
        <CellRows
          key={cellKey}
          rows={rows}
          parts={rows.map(() => undefined)}
          wrapAt={undefined}
          colored={undefined}
          segmentsOf={segmentsOf}
          marksOf={(row) =>
            finding
              ? (marks.get(row.start) ?? noMarks)
              : (copies.get(row.start) ?? noMarks)
          }
          shape={layout === 'hex' ? hexShape : undefined}
          showWhitespace={false}
          widths={widths}
          font={font}
          dotLook={dotLook}
          ahead={noRowsAhead}
          held={held}
          unread={
            viewing.size !== undefined &&
            (bytes === undefined || (held.length === 0 && fresh === undefined))
          }
          contentVersion={bytes?.version}
          text={undefined}
          onSelected={onSelected}
          kept={keptSelection}
          onKept={onKeptSelection}
          move={move}
          first={0}
          columns={Math.max(
            1,
            layout === 'hex'
              ? hexLine(hexRow(0, [], digits)).textAt + hexRowBytes
              : rowBytes,
          )}
          tipOf={tipOf}
          allAsked={allAsked}
          all={all}
          onCopiedAll={() =>
            copyWhole(layout === 'hex' ? 'hex' : 'bytes', 'utf-8')
          }
        />
      )}
    </ScrollBody>
  );
}
