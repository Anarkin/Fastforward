import { followPointer } from '../../../lib/page/pointerFollow';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  gpuGeneration,
  watchGpu,
} from '../../../components/cells/page/gpuDevice';
import {
  drawnWithRoom,
  ListCanvas,
  type Presented,
  type ShownRow,
} from '../../../components/cells/page/listCanvas';
import { type GraphRow } from '../shared/protocol';
import { bubbleLooksOf, type BubbleLooks } from './bubbleCanvas';
import type { RowLook } from './commitLooks';
import { hitAt, type RowHit } from './commitHits';
import { graphShapes, type GraphRowPlace } from './graphShapes';
import { looksOf, type Looks } from './commitListLooks';
import { seenShapesOf, shapesOf } from './graphSeen';
import {
  barsOf,
  recordOf,
  sameSign,
  type RecordedRow,
  type SeenText,
} from './commitRecords';
import { darkNow, watchScheme } from '../../../lib/page/colorScheme';
import { attachSeenProbe } from '../../../lib/page/seenProbes';
import {
  commitRowSign,
  recordCommitRow,
  seenCommitsOf,
  visibleRowRange,
  type GraphPlace,
} from './commitRowPaint';

export function CommitCanvas({
  list,
  hits,
  bubbleProbe,
  shown,
  placeOf,
  graphOf,
  lookOf,
  indentOf,
  line,
  scale,
  active,
}: {
  list: React.RefObject<HTMLElement | null>;
  hits: { current: readonly RowHit[] };
  bubbleProbe: React.RefObject<HTMLElement | null>;
  shown: readonly number[];
  placeOf: (index: number) => GraphPlace | undefined;
  graphOf: (index: number) => GraphRow | undefined;
  lookOf: (index: number) => RowLook | undefined;
  indentOf: (index: number) => number;
  line: number;
  scale: number;
  active: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const kept = useRef<ListCanvas<RecordedRow>>(undefined);
  const read = useRef<{ key: string; looks: Looks }>(undefined);
  const readBubbles = useRef<{
    key: string;
    looks: BubbleLooks | undefined;
  }>(undefined);
  const hovered = useRef<number | undefined>(undefined);
  const lastGraphs = useRef<readonly GraphRowPlace[]>([]);
  const graphRevision = useRef(0);
  const animation = useRef<number | undefined>(undefined);
  const scrolled = useRef<() => void>(() => {});
  const redraw = useRef<() => void>(() => {});
  const generation = useSyncExternalStore(watchGpu, gpuGeneration);
  const dark = useSyncExternalStore(watchScheme, darkNow);

  useEffect(
    () => () => {
      if (animation.current !== undefined) {
        cancelAnimationFrame(animation.current);
      }
      kept.current?.dispose();
      kept.current = undefined;
    },
    [],
  );

  useEffect(() => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const hover = (index: number | undefined) => {
      if (hovered.current !== index) {
        hovered.current = index;
        redraw.current();
      }
    };
    const onScroll = () => scrolled.current();
    element.addEventListener('scroll', onScroll);
    const unfollow = followPointer(element, (at) => {
      const spacer = host.current?.parentElement?.getBoundingClientRect();
      const hit =
        spacer === undefined || at === undefined
          ? undefined
          : hitAt(hits.current, at.x - spacer.left, at.y - spacer.top);
      hover(hit?.row.index);
    });
    return () => {
      element.removeEventListener('scroll', onScroll);
      unfollow();
    };
  }, [list, hits]);

  const signOf = (index: number): readonly unknown[] =>
    commitRowSign(
      placeOf(index),
      lookOf(index),
      indentOf(index),
      graphOf(index),
      index === hovered.current,
    );

  useLayoutEffect(() => {
    const frame = (): Presented | undefined => {
      const element = host.current;
      const listed = list.current;
      if (element === null || listed === null) {
        return undefined;
      }
      const tileHeight = Math.round(line * scale);
      kept.current ??= new ListCanvas<RecordedRow>('commit-canvas');
      const canvas = kept.current;
      const view = canvas.viewOf(element, listed, scale, tileHeight);
      if (view === undefined) {
        return undefined;
      }
      const { cells, runs, width, origin, viewHeight, pixelWidth } = view;
      const end = origin + viewHeight;
      const lookKey = [dark, scale, line, generation, active].join(' ');
      if (read.current?.key !== lookKey) {
        read.current = { key: lookKey, looks: looksOf(listed, scale) };
      }
      const { looks } = read.current;
      const probe = bubbleProbe.current;
      const shapesKey =
        probe === null
          ? ''
          : [
              lookKey,
              ...Array.from(
                probe.querySelectorAll<HTMLElement>('[data-shape]'),
                (shape) => shape.dataset.shape,
              ),
            ].join('|');
      if (readBubbles.current?.key !== shapesKey) {
        readBubbles.current = {
          key: shapesKey,
          looks: probe === null ? undefined : bubbleLooksOf(probe),
        };
      }
      const bubbleLooks = readBubbles.current.looks;
      const cache = canvas.rowsFor([shapesKey, width].join(' '), undefined);
      if (shown.length === 0) {
        hits.current = [];
        lastGraphs.current = [];
        element.style.display = 'none';
        return undefined;
      }
      const [first, last] = visibleRowRange(shown, placeOf, origin, end);
      const hairline = Math.max(1, Math.floor(scale + 1e-6));
      cells.grounded(looks.ground);
      runs.textScale = looks.textScale;
      const paintContext = {
        runs,
        looks,
        bubbleLooks,
        width,
        pixelWidth,
        line,
        scale,
        tileHeight,
        fontScale: scale / looks.textScale,
        hairline,
        now: performance.now(),
      };
      const rows: GraphRowPlace[] = [];
      const indexes: number[] = [];
      const rowHits: RowHit[] = [];
      const shownRows: ShownRow<RecordedRow>[] = [];
      const originPixels = Math.round(origin * scale);
      for (let index = first; index <= last; index++) {
        const place = placeOf(index);
        if (place === undefined) {
          continue;
        }
        indexes.push(index);
        const shownGraph = graphOf(index);
        if (shownGraph !== undefined) {
          rows.push({ row: shownGraph, top: place.top, height: place.height });
        }
        const sign = signOf(index);
        const keyOfRow = String(index);
        let row = cache.get(keyOfRow);
        if (row === undefined || !sameSign(row.sign, sign)) {
          const record = recordOf(sign);
          recordCommitRow(paintContext, record, {
            index,
            place,
            look: lookOf(index),
            indent: indentOf(index),
            graphRow: shownGraph,
            hovered: index === hovered.current,
          });
          row = record;
          if (row.animated) {
            cache.delete(keyOfRow);
          } else {
            cache.set(keyOfRow, row);
          }
        }
        shownRows.push({ row, pinned: false });
        if (row.hit !== undefined) {
          rowHits.push(row.hit);
        }
      }
      hits.current = rowHits;
      if (
        rows.length !== lastGraphs.current.length ||
        rows.some((place, at) => {
          const before = lastGraphs.current[at];
          return (
            before === undefined ||
            place.row !== before.row ||
            place.top !== before.top ||
            place.height !== before.height
          );
        })
      ) {
        lastGraphs.current = rows;
        graphRevision.current += 1;
      }
      const shapes = graphShapes(rows, origin, line, scale);
      const recordedRows = shownRows.map((each) => each.row);
      const presented = canvas.present(
        view,
        shownRows,
        [
          lookKey,
          shapesKey,
          width,
          origin,
          viewHeight,
          pixelWidth,
          graphRevision.current,
        ].join(' '),
        undefined,
        [
          ...barsOf(recordedRows, originPixels),
          ...shapesOf(shapes, looks.lanes, scale),
        ],
        originPixels,
      );
      if (presented !== 'drawn') {
        return presented;
      }
      const seenTexts: SeenText[] = recordedRows.flatMap((row) => row.texts);
      if (
        indexes.some((index) => !cache.has(String(index))) &&
        animation.current === undefined
      ) {
        animation.current = requestAnimationFrame(() => {
          animation.current = undefined;
          redraw.current();
        });
      }
      attachSeenProbe(element, 'seenShapes', () =>
        seenShapesOf(shapes, origin, scale),
      );
      attachSeenProbe(element, 'seenTexts', () => seenTexts);
      attachSeenProbe(element, 'seenCommits', () =>
        seenCommitsOf(element, rowHits, lookOf, hovered.current, line),
      );
      return presented;
    };
    const draw = () => drawnWithRoom(frame);
    redraw.current = draw;
    scrolled.current = draw;
    draw();
  });

  return <div ref={host} className="graph-layer" aria-hidden="true" />;
}
