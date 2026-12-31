import type { LinePlace } from './finding';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type RefObject,
  useState,
} from 'react';
import type { TextRequest } from '../shared/protocol';
import type { DiffFile } from './diff';
import type { LoadedText } from './sideTexts';
import { type FindMatch } from './find';
import { lineKey } from './lines';
import { columnFocusAttribute } from '../../../lib/page/columnFocus';
import { useSeenOffsets } from '../../../lib/page/seenOffsets';
import { shortcutsEntryAttribute } from '../../../lib/page/shortcutsEntry';
import { useSyntax, noSyntaxInput } from './syntax';
import { useTextsToLoad } from './textsToLoad';
import { wordRanges, type LineWords } from './wordDiff';
import { type ImageOrigin } from './images';
import { useSkeleton } from '../../../lib/page/skeletonDelay';
import type { RowFollower } from '../../../lib/page/rowScroll';
import type { DiffLook } from './look';
import type { DiffMeasures, DiffMeasuring } from './measures';
import { widestColumns } from './overflow';
import { cellWidthsOf } from '../../../lib/page/textWidths';
import {
  type WholeFile,
  type DiffRow,
  type FileHeaderRow,
  waitingRows,
  diffRows,
  openFiles,
  withoutHeaders,
  lineKeys,
} from './rows';
import { showsSideBySide, splitPairs } from './sideBySideRows';
import { rowMeasures } from './rowMeasures';
import { rowsAround, rowsRoom } from './rowContent';
import { rowAnchors } from './scrollAnchor';
import { unplaced, type DiffPlace } from './place';
import type { PlaceChange } from './slice';
import { useKeptPlace } from './placeKeeping';
import { scrollOnToggle, stuckHeader } from './stuckHeader';
import { findRangesByLine } from './lineMarks';
import { useDiffMarks } from './rowMarks';
import { codePadding, unmeasured, layoutVariables } from './textLayout';
import { fontZoomed, noZoom, type TextZoom } from '../../../lib/page/zoom';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { DiffRowShown, type DiffRowParts } from './rowShown';
import { useSideways } from './sideways';
import { SidewaysBars } from './sidewaysBars';
import { ScrollbarMarks } from '../../../lib/page/scrollbarMarks';
import { scrollbarHeldAttribute } from '../../../lib/page/scrollbars';
import { snappedLeft } from '../../../lib/page/columnScroll';
import { useLaterRows } from '../../../lib/page/laterRows';
import { useFoundJumps, useRevealFound } from './jumps';
import { useLargeFileLoads } from './largeFiles';
import { FileHeader } from './rowParts';
import { useCodeSnap, useDiffText } from './text';
import { useDiffFollow, usePinnedEnd } from './follow';
import { diffKeyDown } from './keys';
import { useDiffCells } from './cellsShown';
import { menuFromKeyboard } from '../../../lib/shared/keymap';
import { diffContextHitAt, type DiffContextHit } from './contextHit';
import { SpacerRows } from './spacerRows';
import {
  headerNotesOf,
  topLineOf,
  useCopyFinder,
  useTabSizeOf,
} from './viewHelpers';

export function DiffView({
  error,
  files,
  whole,
  loading,
  diff,
  deferred,
  onLoad,
  texts,
  onLoadTexts,
  matches,
  findsText = false,
  current,
  jump,
  firstChange,
  origin,
  look,
  measures,
  measuring,
  keptPlace,
  placeNow,
  topLine,
  onPlace,
  onContextMenu,
  tabSizeOfPath,
  zoom = noZoom,
}: {
  zoom?: TextZoom;
  tabSizeOfPath?: ((path: string) => number | undefined) | undefined;
  keptPlace: DiffPlace | undefined;
  placeNow: () => DiffPlace | undefined;
  topLine?: RefObject<(() => LinePlace | undefined) | undefined>;
  onPlace: (change: PlaceChange) => void;
  onContextMenu?: ((hit: DiffContextHit) => boolean) | undefined;
  error: React.ReactNode;
  files: readonly DiffFile[];
  whole: WholeFile | undefined;
  origin: ImageOrigin | undefined;
  loading: boolean;
  diff: number;
  deferred?: ReadonlySet<string>;
  onLoad: (path: string) => void;
  texts: ReadonlyMap<string, LoadedText>;
  onLoadTexts: (texts: TextRequest[]) => void;
  matches: readonly FindMatch[];
  findsText?: boolean;
  current: number;
  jump: number;
  firstChange: number | undefined;
  look: DiffLook;
  measures: DiffMeasures;
  measuring: DiffMeasuring;
}) {
  const {
    sideBySide,
    wordWrap,
    showWhitespace,
    highlightSyntax,
    highlightOccurrences = false,
    scrolling,
    root,
    language: chosenLanguage,
    wholePaths,
    note,
    readAs,
  } = look;
  const view = useRef<HTMLDivElement>(null);
  useZoomWheel(view, zoom.zoomBy);
  const list = useRef<HTMLDivElement>(null);
  const [copy, setCopy] = useState<string>();
  const marking = highlightOccurrences && !findsText;
  const copiesOf = useCopyFinder(copy, marking);
  const split = showsSideBySide(sideBySide, whole);
  const columns = measures.wrapColumns;
  const { keepWrapColumns } = measuring;
  const {
    table,
    charWidth,
    widths,
    dotLook,
    scale,
    lineHeight,
    measureText,
    snap,
  } = useDiffText(measures, measuring);
  const padding = codePadding * zoom.scale;
  const keptSideways = keptPlace?.sideways ?? unplaced.sideways;
  const tabSizeOf = useTabSizeOf(tabSizeOfPath, files, whole);
  const setSideways = useCallback(
    (scrolled: number) => onPlace({ sideways: scrolled }),
    [onPlace],
  );
  const toggled = keptPlace?.toggled ?? unplaced.toggled;
  const setToggled = useCallback(
    (
      change: (
        toggled: ReadonlyMap<string, boolean>,
      ) => ReadonlyMap<string, boolean>,
    ) => onPlace((place) => ({ toggled: change(place.toggled) })),
    [onPlace],
  );
  const skeleton = useSkeleton(loading);
  const noted = note !== undefined;
  const allRows = useMemo(
    () =>
      table === undefined
        ? waitingRows
        : diffRows(files, toggled, whole, skeleton, sideBySide, noted),
    [files, toggled, whole, skeleton, sideBySide, table, noted],
  );
  const rows = useMemo(
    () => withoutHeaders(allRows, wholePaths !== undefined),
    [allRows, wholePaths],
  );

  useCodeSnap(list, measuring.snapCode, padding, [
    rows,
    split,
    wordWrap,
    charWidth,
    scale,
    padding,
  ]);
  const wrapping = wordWrap ? columns : undefined;
  const [dragged, setDragged] = useState(false);
  const { observeOffset, offsetSeen, laidOut } =
    useSeenOffsets<HTMLDivElement>();
  const shownRow = useRef(0);
  const heights = rowMeasures(
    rows,
    wordWrap ? (columns ?? unmeasured) : undefined,
    lineHeight,
    scale,
    wordWrap && table !== undefined ? cellWidthsOf(table) : undefined,
    shownRow,
    Boolean(error),
    tabSizeOf,
  );
  const rowsNow = useLaterRows((range) =>
    rowsAround(
      range,
      (index) =>
        laidOut.current?.measurementsCache[index]?.size ??
        heights.estimateSize(index),
      rowsRoom(dragged, laidOut.current?.scrollRect?.height ?? 0),
    ),
  );
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => list.current,
    ...heights,
    rangeExtractor: rowsNow,
    observeElementOffset: observeOffset,
  });
  const follower = useRef<RowFollower>(undefined);
  useEffect(() => {
    const element = list.current;
    if (!element) {
      return undefined;
    }
    const held = new MutationObserver(() =>
      setDragged(
        element.getAttribute(scrollbarHeldAttribute) === 'vertical-thumb',
      ),
    );
    held.observe(element, { attributeFilter: [scrollbarHeldAttribute] });
    return () => held.disconnect();
  }, []);
  const endPadding = useDiffFollow({
    list,
    followerRef: follower,
    offsetSeen,
    virtualizer,
    lineHeight,
    scrolling,
  });

  const toggle = (path: string, open: boolean) =>
    setToggled((all) => new Map(all).set(path, !open));

  const keys = useMemo(() => lineKeys(rows), [rows]);
  useEffect(() => {
    if (topLine === undefined) {
      return undefined;
    }
    topLine.current = () => topLineOf(virtualizer, keys, list);
    return () => {
      topLine.current = undefined;
    };
  }, [topLine, virtualizer, keys, list]);
  const widest = useMemo(
    () =>
      wordWrap
        ? 0
        : widestColumns(rows, widths.char > 0 ? widths : undefined, tabSizeOf),
    [rows, wordWrap, widths, tabSizeOf],
  );
  const { held, shown, room, scrolledNow, scrollTo, glideTo, measureSideways } =
    useSideways(
      list,
      wordWrap,
      keptSideways,
      setSideways,
      charWidth,
      scrolling,
      widest,
      padding,
    );
  const words = useMemo(
    () =>
      whole
        ? new Map<string, LineWords>()
        : wordRanges(files, split ? splitPairs(rows) : undefined),
    [files, whole, split, rows],
  );
  const open = useMemo(() => openFiles(allRows), [allRows]);
  const syntaxInput = useDeferredValue(
    useMemo(() => ({ files, whole, texts, open }), [files, whole, texts, open]),
    noSyntaxInput,
  );
  const syntax = useSyntax(
    syntaxInput.files,
    syntaxInput.whole,
    syntaxInput.texts,
    syntaxInput.open,
    highlightSyntax || chosenLanguage !== undefined,
    chosenLanguage,
  );
  useTextsToLoad(files, whole, diff, open, texts, chosenLanguage, onLoadTexts);
  const rangesByLine = useMemo(() => findRangesByLine(matches), [matches]);
  const found = matches.at(current);
  const foundKey = found && lineKey(found.file, found.line);
  const { revealing, setRevealing } = useFoundJumps({
    jump,
    found,
    foundKey,
    loading: loading || table === undefined,
    rows,
    allRows,
    keys,
    virtualizer,
    setToggled,
    firstChange,
    lineHeight,
    placed: keptPlace !== undefined,
  });
  useLargeFileLoads({ files, toggled, diff, onLoad, deferred });

  const header = (row: FileHeaderRow, stuck = false) => (
    <FileHeader
      path={wholePaths?.new ?? row.path}
      root={wholePaths === undefined ? root : undefined}
      oldPath={
        wholePaths === undefined
          ? row.oldPath
          : wholePaths.old === wholePaths.new
            ? undefined
            : wholePaths.old
      }
      open={row.open}
      notes={headerNotesOf(row, files, whole, note, readAs)}
      collapsible={row.collapsible}
      onClick={() => {
        if (!row.collapsible) {
          return;
        }
        toggle(row.path, row.open);
        const target = scrollOnToggle(rows, row, stuck);
        if (target !== undefined) {
          virtualizer.scrollToIndex(target, { align: 'start' });
        }
      }}
    />
  );

  const reveal = useCallback(
    (scrolled: number) =>
      scrollTo(snappedLeft(scrolled, charWidth, room ?? Infinity)),
    [scrollTo, charWidth, room],
  );
  const rowParts: DiffRowParts = {
    error,
    files,
    whole,
    origin,
    split,
    header,
    toggle,
  };
  const renderRow = (row: DiffRow, _index: number, top: number) => (
    <DiffRowShown row={row} top={top} parts={rowParts} />
  );

  const rowInputs = [
    error,
    rows,
    files,
    whole,
    origin,
    split,
    virtualizer,
    wholePaths,
    root,
    note,
    readAs,
    onPlace,
  ];
  const items = virtualizer.getVirtualItems();
  useLayoutEffect(() => {
    shownRow.current = items[0]?.index ?? 0;
  }, [items]);
  const font = measures.text?.font ?? '';
  const spacing = measures.text?.spacing ?? 0;
  const placed = virtualizer.measurementsCache;
  const totalHeight = virtualizer.getTotalSize() + endPadding;
  const resizeRow = usePinnedEnd({
    list,
    followerRef: follower,
    virtualizer,
    rows,
    totalHeight,
  });
  const { spacer, host, selectAll, selection } = useDiffCells(list, shown, {
    rows,
    keys,
    wrapping,
    widths,
    tabSizeOf,
    font: { char: charWidth, family: font, spacing },
    dotLook,
    lineHeight,
    zoom: zoom.scale,
    showWhitespace,
    syntax,
    words,
    finds: rangesByLine,
    foundKey,
    found,
    copiesOf,
    placeOf: (index) => placed[index],
    sideways: scrolledNow,
    chosen: setCopy,
    kept: () => placeNow()?.selected,
    keep: (selected) => onPlace({ selected }),
    sized: resizeRow,
    stamp: [
      rows,
      keys,
      split,
      whole,
      wrapping?.left,
      wrapping?.right,
      widths,
      tabSizeOf,
      charWidth,
      font,
      spacing,
      dotLook,
      lineHeight,
      padding,
      showWhitespace,
      syntax,
      words,
      rangesByLine,
      foundKey,
      found,
      copiesOf,
      placed,
      snap,
    ],
  });
  const settled =
    !loading &&
    table !== undefined &&
    items.length > 0 &&
    (wordWrap ? columns !== undefined : charWidth > 0 && room !== undefined) &&
    !files.some((file) => file.placeholder && toggled.get(file.path) === true);
  useLayoutEffect(() => {
    if (settled && room !== undefined && scrolledNow() > room) {
      scrollTo(room);
    }
  }, [settled, room, scrolledNow, scrollTo]);
  const drawsRows = items.length > 0;
  useLayoutEffect(measureSideways, [
    measureSideways,
    drawsRows,
    rows,
    split,
    zoom.scale,
    charWidth,
    scale,
    snap,
  ]);
  useRevealFound({
    list,
    revealing,
    setRevealing,
    found,
    foundKey,
    keys,
    items,
    rows,
    wordWrap,
    widths,
    tabSizeOf,
    room: room ?? 0,
    scrolledNow,
    reveal,
    virtualizer,
    lineHeight,
    wrapping,
    padding,
  });
  const scrollbarMarks = useDiffMarks({
    rows,
    keys,
    rangesByLine,
    currentKey: foundKey,
    viewport: virtualizer.scrollRect?.height ?? 0,
    estimateSize: heights.estimateSize,
    errorSize: error ? virtualizer.measurementsCache[0]?.size : 0,
  });

  const scrollTop = virtualizer.scrollOffset ?? 0;
  const stuck = stuckHeader(rows, items, scrollTop);

  const anchors = useMemo(() => rowAnchors(rows, keys), [rows, keys]);
  useKeptPlace({
    split,
    wordWrap,
    columns,
    diff,
    list,
    place: placeNow(),
    onPlace,
    settled,
    virtualizer,
    anchors,
    reveal,
    line: lineHeight,
  });

  const zoomed = fontZoomed(zoom);

  return (
    <div
      ref={view}
      {...zoomed}
      className={`diff-view ${split ? 'side-by-side' : ''} ${whole && !split ? 'whole-file' : ''} ${wordWrap ? 'wrap' : ''} ${showWhitespace ? 'show-whitespace' : ''}`}
      style={{
        ...zoomed.style,
        ...layoutVariables(zoom.scale),
        '--diff-snap-inline': `${snap.inline}px`,
        '--diff-snap-left': `${snap.left}px`,
        '--diff-snap-right': `${snap.right}px`,
      }}
    >
      {!wordWrap && (
        <SidewaysBars
          shown={shown}
          held={held}
          sides={split ? 2 : 1}
          list={list}
        />
      )}
      <ScrollbarMarks {...scrollbarMarks} />
      <div
        className="virtual-rows"
        ref={list}
        tabIndex={0}
        {...{
          [columnFocusAttribute]: '',
          [shortcutsEntryAttribute]: 'diff',
        }}
        onKeyDown={(event) =>
          diffKeyDown(event, {
            sideways: scrolledNow(),
            room,
            setSideways: glideTo,
            widths,
            follower,
            virtualizer,
            rows,
            lineHeight,
            selectAll,
          })
        }
        onContextMenu={(event) => {
          if (onContextMenu === undefined) {
            return;
          }
          if (
            event.target instanceof Element &&
            event.target.closest('.file-header, .diff-stuck-header') !== null
          ) {
            return;
          }
          const container = spacer.current;
          const scroller = list.current;
          if (container === null || scroller === null) {
            return;
          }
          const hit = diffContextHitAt({
            byKeyboard: menuFromKeyboard(event.nativeEvent),
            clientX: event.clientX,
            clientY: event.clientY,
            listBox: scroller.getBoundingClientRect(),
            spacerTop: container.getBoundingClientRect().top,
            rows,
            files,
            measurements: virtualizer.measurementsCache,
            selection: selection(),
          });
          if (hit !== undefined && onContextMenu(hit)) {
            event.preventDefault();
            event.stopPropagation();
          }
        }}
      >
        {stuck && (
          <div className="diff-stuck-header">{header(stuck, true)}</div>
        )}
        <SpacerRows
          spacer={spacer}
          totalHeight={totalHeight}
          split={split}
          whole={whole}
          wordWrap={wordWrap}
          lineHeight={lineHeight}
          columns={columns}
          rows={rows}
          items={items}
          rowInputs={rowInputs}
          renderRow={renderRow}
          measureElement={virtualizer.measureElement}
          measureText={measureText}
          changeColumns={keepWrapColumns}
          host={host}
        />
      </div>
    </div>
  );
}
