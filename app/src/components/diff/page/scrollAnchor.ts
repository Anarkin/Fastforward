import type { Virtualizer } from '@tanstack/react-virtual';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react';
import type { DiffRow } from './rows';
import type { WrapColumns } from './rowMeasures';
import { rowsBefore, stillPlaced, type Placed } from '../../../lib/page/zoom';

export function rowAnchors(
  rows: readonly DiffRow[],
  lines: readonly (readonly string[])[],
): (readonly string[])[] {
  const hunks = new Map<number, number>();
  return rows.map((row, index) => {
    if (lines[index].length > 0) {
      return lines[index];
    }
    if (row.kind === 'hunk') {
      const hunk = (hunks.get(row.file) ?? 0) + 1;
      hunks.set(row.file, hunk);
      return [`${row.file}:hunk:${hunk}`];
    }
    return ['file' in row ? `${row.file}:${row.kind}` : row.kind];
  });
}

export interface ScrollAnchor {
  readonly shows: readonly string[];
  readonly fraction: number;
}

export function scrollEnd(
  {
    scrollHeight,
    clientHeight,
  }: Pick<Element, 'scrollHeight' | 'clientHeight'>,
  rowsHeight: number,
): number {
  return Math.max(0, Math.min(scrollHeight, rowsHeight) - clientHeight);
}

type Laid = readonly { readonly start: number; readonly size: number }[];

const readerOffset = 0.5;

export function scrollAnchor(
  rows: Laid,
  shown: readonly (readonly string[])[],
  scrollTop: number,
): ScrollAnchor | undefined {
  const seen = scrollTop + readerOffset;
  let low = 0;
  let high = rows.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (rows[middle].start <= seen) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const row = rows.at(low);
  const shows = shown.at(low);
  if (!row || !shows) {
    return undefined;
  }
  return {
    shows,
    fraction:
      row.size > 0 ? Math.max(0, (scrollTop - row.start) / row.size) : 0,
  };
}

export function anchoredScrollTop(
  anchor: ScrollAnchor,
  rows: Laid,
  shown: readonly (readonly string[])[],
  line: number,
): number | undefined {
  const index = shown.findIndex((shows) =>
    shows.some((id) => anchor.shows.includes(id)),
  );
  const row = index === -1 ? undefined : rows.at(index);
  return (
    row &&
    row.start +
      Math.min(
        anchor.fraction * row.size,
        Math.max(0, row.size - Math.min(row.size, line) / 2),
      )
  );
}

type Adjusts = Virtualizer<
  HTMLDivElement,
  Element
>['shouldAdjustScrollPositionOnItemSizeChange'];

function adjusts(
  virtualizer: Virtualizer<HTMLDivElement, Element>,
  decide: Adjusts,
): void {
  virtualizer.shouldAdjustScrollPositionOnItemSizeChange = decide;
}

interface Anchored {
  readonly key: string;
  readonly diff: number;
  readonly shown: readonly (readonly string[])[];
}

export function reanchors(last: Anchored, now: Anchored): boolean {
  return (
    last.key !== now.key || (last.diff === now.diff && last.shown !== now.shown)
  );
}

export function useScrollAnchor({
  list,
  virtualizer,
  shown,
  split,
  wordWrap,
  columns,
  line,
  diff,
}: {
  readonly list: RefObject<HTMLDivElement | null>;
  readonly virtualizer: Virtualizer<HTMLDivElement, Element>;
  readonly shown: readonly (readonly string[])[];
  readonly split: boolean;
  readonly wordWrap: boolean;
  readonly columns: WrapColumns | undefined;
  readonly line: number;
  readonly diff: number;
}): () => void {
  const layoutKey = `${split}:${line}:${wordWrap ? `${columns?.left}:${columns?.right}` : ''}`;
  const anchor = useRef<
    (Anchored & { readonly at: ScrollAnchor | undefined }) | undefined
  >(undefined);
  const placed = useRef<(Placed & { readonly rows: Laid }) | undefined>(
    undefined,
  );
  const drawn = useRef(shown);
  const isPlaced = () => {
    const element = list.current;
    return (
      element !== null &&
      stillPlaced(
        placed.current,
        element.scrollTop,
        scrollEnd(element, virtualizer.getTotalSize()),
      )
    );
  };
  const letGo = () => {
    placed.current = undefined;
    adjusts(virtualizer, undefined);
  };
  const placeAt = (at: ScrollAnchor) => {
    const rows = virtualizer.measurementsCache;
    const anchored = anchoredScrollTop(at, rows, shown, line);
    const top =
      anchored === undefined ? undefined : rowsBefore(anchored, line) * line;
    if (top !== undefined && top !== list.current?.scrollTop) {
      virtualizer.scrollToOffset(top);
    }
    const now = list.current?.scrollTop ?? 0;
    placed.current = { top: now, wanted: top ?? now, rows };
    adjusts(
      virtualizer,
      (item, _, { scrollOffset }) =>
        !isPlaced() && item.start < (scrollOffset ?? 0),
    );
  };
  const anchorHere = () => {
    const element = list.current;
    if (element === null) {
      return;
    }
    letGo();
    anchor.current = {
      key: layoutKey,
      diff,
      shown,
      at: scrollAnchor(virtualizer.measurementsCache, shown, element.scrollTop),
    };
  };
  const anchorNow = useEffectEvent(() => {
    if (
      anchor.current?.key !== layoutKey ||
      drawn.current !== shown ||
      isPlaced()
    ) {
      return;
    }
    anchorHere();
  });
  useEffect(() => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const scrolled = () => anchorNow();
    element.addEventListener('scroll', scrolled, { passive: true });
    return () => element.removeEventListener('scroll', scrolled);
  }, [list]);
  useLayoutEffect(() => {
    drawn.current = shown;
    const last = anchor.current;
    const now = { key: layoutKey, diff, shown };
    if (last?.at !== undefined && reanchors(last, now)) {
      anchor.current = { ...now, at: last.at };
      placeAt(last.at);
      return;
    }
    if (last?.at !== undefined && last.diff === diff && isPlaced()) {
      if (placed.current?.rows !== virtualizer.measurementsCache) {
        placeAt(last.at);
      }
      return;
    }
    letGo();
    anchor.current = {
      ...now,
      at: scrollAnchor(
        virtualizer.measurementsCache,
        shown,
        list.current?.scrollTop ?? 0,
      ),
    };
  });
  return anchorHere;
}
