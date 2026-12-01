import type { LinePlace } from './finding';
import type { TabSizeOf } from './fileWidths';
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
import { type FindMatch, type FindRange } from './find';
import { copiesIn } from '../../../lib/shared/textMatches';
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
  isCode,
  waitingRows,
  diffRows,
  openFiles,
  withoutHeaders,
  fileNotes,
  lineKeys,
  wholeNotes,
} from './rows';
import { showsSideBySide, splitPairs } from './sideBySideRows';
import { rowMeasures, rowHeight } from './rowMeasures';
import { RowContent, rowsAround, rowsRoom } from './rowContent';
import { rowAnchors, useScrollAnchor } from './scrollAnchor';
import { unplaced, type DiffPlace } from './place';
import type { PlaceChange } from './slice';
import { useKeptPlace } from './placeKeeping';
import { scrollOnToggle, stuckHeader } from './stuckHeader';
import { findRangesByLine } from './lineMarks';
import { useDiffMarks } from './rowMarks';
import { codePadding, unmeasured, layoutVariables } from './textLayout';
import { fontZoomed, noZoom, type TextZoom } from '../../../lib/page/zoom';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { WrapProbe, TextProbe } from './textProbes';
import { DiffRowShown, type DiffRowParts } from './rowShown';
import { useSideways } from './sideways';
import { SidewaysBars } from './sidewaysBars';
import { ScrollbarMarks } from '../../../lib/page/scrollbarMarks';
import { scrollbarHeldAttribute } from '../../../lib/page/scrollbars';
import {
  leastMark,
  marksScale,
  shareSeen,
} from '../../../lib/page/scrollbarTicks';
import { snappedLeft } from '../../../lib/page/columnScroll';
import { useLaterRows } from '../../../lib/page/laterRows';
import { useFoundJumps, useRevealFound } from './jumps';
import { useLargeFileLoads } from './largeFiles';
import { diffRowClass, stripedFrom } from './rowClasses';
import { rowPlace } from '../../../lib/page/rowPlace';
import { FileHeader } from './rowParts';
import { useCodeSnap, useDiffText } from './text';
import { useDiffFollow } from './follow';
import { diffKeyDown } from './keys';
import { CellHosts, CellRuler, Fillers } from './cellParts';
import { useDiffCells } from './cellsShown';
import { fillerRuns } from './fillers';

export function DiffView({
  error,
  files,
  whole,
  loading,
  diff,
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
  tabSizeOfPath,
  zoom = noZoom,
}: {
  zoom?: TextZoom;
  tabSizeOfPath?: ((path: string) => number | undefined) | undefined;
  keptPlace: DiffPlace | undefined;
  placeNow: () => DiffPlace | undefined;
  topLine?: RefObject<(() => LinePlace | undefined) | undefined>;
  onPlace: (change: PlaceChange) => void;
  error: React.ReactNode;
  files: readonly DiffFile[];
  whole: WholeFile | undefined;
  origin: ImageOrigin | undefined;
  loading: boolean;
  diff: number;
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
  const copiesOf = useMemo(() => {
    if (copy === undefined || !marking) {
      return undefined;
    }
    const known = new Map<string, readonly FindRange[]>();
    return (text: string) => {
      const kept = known.get(text);
      if (kept !== undefined) {
        return kept;
      }
      const found = copiesIn(text, copy, false);
      known.set(text, found);
      return found;
    };
  }, [copy, marking]);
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
  const tabSizeOf = useMemo<TabSizeOf | undefined>(
    () =>
      tabSizeOfPath &&
      ((file) => {
        const path =
          whole !== undefined && file === 0 ? whole.path : files[file]?.path;
        return path === undefined ? undefined : tabSizeOfPath(path);
      }),
    [tabSizeOfPath, files, whole],
  );
  const setSideways = useCallback(
    (scrolled: number) => onPlace({ sideways: scrolled }),
    [onPlace],
  );
  const changeColumns = keepWrapColumns;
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
    topLine.current = () => {
      const first = virtualizer.getVirtualItemForOffset(
        list.current?.scrollTop ?? 0,
      );
      for (let at = first?.index ?? keys.length; at < keys.length; at++) {
        const [key] = keys[at] ?? [];
        if (key !== undefined) {
          const [file = 0, line = 0] = key.split(':').map(Number);
          return { file, line };
        }
      }
      return undefined;
    };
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
      scale,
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
    loading,
    rows,
    keys,
    virtualizer,
    setToggled,
    firstChange,
    lineHeight,
    placed: keptPlace !== undefined,
  });
  useLargeFileLoads({ files, toggled, diff, onLoad });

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
      notes={[
        ...(whole
          ? wholeNotes(whole)
          : files[row.file] === undefined
            ? note === undefined
              ? []
              : [note]
            : fileNotes(files[row.file])),
        ...(readAs === undefined ? [] : [readAs]),
      ]}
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
    (scrolled: number) => scrollTo(snappedLeft(scrolled, charWidth, Infinity)),
    [scrollTo, charWidth],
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
  const renderRow = (row: DiffRow, index: number, top: number) => (
    <DiffRowShown row={row} top={top} parts={rowParts} />
  );

  const rowInputs = [error, rows, files, whole, origin, split, virtualizer];

  const items = virtualizer.getVirtualItems();
  useLayoutEffect(() => {
    shownRow.current = items[0]?.index ?? 0;
  }, [items]);
  const font = measures.text?.font ?? '';
  const spacing = measures.text?.spacing ?? 0;
  const placed = virtualizer.measurementsCache;
  const { spacer, host, selectAll } = useDiffCells(list, shown, {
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
    chosen: (chosen) => setCopy(marking ? chosen : undefined),
    kept: keptPlace?.selected,
    keep: (selected) => onPlace({ selected }),
    sized: (index, height) => virtualizer.resizeItem(index, height),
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
  useLayoutEffect(() => {
    if (room !== undefined && scrolledNow() > room) {
      scrollTo(room);
    }
  }, [room, scrolledNow, scrollTo]);
  const drawsRows = items.length > 0;
  useLayoutEffect(measureSideways, [measureSideways, drawsRows, rows]);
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
  const marked = virtualizer.getTotalSize();
  const viewport = virtualizer.scrollRect?.height ?? 0;
  const marks = useDiffMarks({
    rows,
    keys,
    rangesByLine,
    currentKey: foundKey,
    least: leastMark(marked, viewport),
    virtualizer,
  });

  const scrollTop = virtualizer.scrollOffset ?? 0;
  const stuck = stuckHeader(rows, items, scrollTop);

  const anchors = useMemo(() => rowAnchors(rows, keys), [rows, keys]);
  useScrollAnchor({
    list,
    virtualizer,
    shown: anchors,
    split,
    wordWrap,
    columns,
    line: lineHeight,
    diff,
  });
  useKeptPlace({
    list,
    place: placeNow(),
    onPlace,
    settled:
      !loading &&
      table !== undefined &&
      items.length > 0 &&
      (wordWrap ? columns !== undefined : charWidth > 0) &&
      !files.some(
        (file) => file.placeholder && toggled.get(file.path) === true,
      ),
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
      <ScrollbarMarks
        marks={marks}
        scale={marksScale(marked, viewport)}
        seen={shareSeen(marked, viewport)}
      />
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
      >
        {stuck && (
          <div className="diff-stuck-header">{header(stuck, true)}</div>
        )}
        <div
          className="virtual-spacer"
          ref={spacer}
          style={{ height: virtualizer.getTotalSize() + endPadding }}
        >
          <TextProbe onMeasure={measureText} />
          <CellRuler split={split} numbers={whole ? 1 : 2} />
          <CellHosts panes={split ? 2 : 1} host={host} />
          <Fillers runs={fillerRuns(rows, items)} />
          {wordWrap && (
            <WrapProbe
              key={split ? 'split' : whole ? 'whole' : 'inline'}
              split={split}
              numbers={whole ? 1 : 2}
              onColumns={changeColumns}
            />
          )}
          {items.map((item) => {
            const row = rows[item.index];
            if (isCode(row)) {
              return null;
            }
            const height = rowHeight(row, wordWrap, lineHeight, columns);
            return (
              <div
                key={item.key}
                className={diffRowClass(row.kind)}
                data-index={item.index}
                ref={height === undefined ? virtualizer.measureElement : null}
                style={rowPlace(item.start, height)}
              >
                <RowContent
                  row={row}
                  index={item.index}
                  top={stripedFrom(row, item.start)}
                  inputs={rowInputs}
                  render={renderRow}
                />
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
