import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react';
import { type VirtualizerOptions } from '@tanstack/react-virtual';
import { workingTreeHash, type ScrollTarget } from '../shared/protocol';
import { CommitHistory } from './commitHistory';

const scrolledDelay = 150;

export function workingTreeShift(
  scrollTop: number,
  shiftBy: number,
  rowHeight: number,
): number | undefined {
  return scrollTop === 0 ? undefined : scrollTop + shiftBy * rowHeight;
}

export interface ListScrollState {
  readonly target: ScrollTarget | undefined;
  readonly offset: number;
}

export type ListScroll = { target: ScrollTarget } | { shiftBy: number };

export function listScroll(
  previous: ListScrollState,
  next: ListScrollState,
): ListScroll | undefined {
  if (next.target !== undefined && next.target !== previous.target) {
    return { target: next.target };
  }
  return next.offset === previous.offset
    ? undefined
    : { shiftBy: next.offset - previous.offset };
}

export function keptPlace(
  start: number,
  offset: number,
  scrollTop: number,
  reportedTop: number | undefined,
  maxTop = Infinity,
): number {
  const pulledUp =
    reportedTop !== undefined && scrollTop < reportedTop && scrollTop >= maxTop;
  return (
    start +
    offset +
    (reportedTop === undefined || pulledUp ? 0 : scrollTop - reportedTop)
  );
}

let reports = 0;

export class ReportedPlaces {
  private readonly tops = new Map<number, number>();

  told(top: number): number {
    reports += 1;
    this.tops.set(reports, top);
    return reports;
  }

  kept(
    start: number,
    offset: number,
    scrollTop: number,
    report: number | undefined,
    maxTop?: number,
  ): number {
    const top = keptPlace(
      start,
      offset,
      scrollTop,
      report === undefined ? undefined : this.tops.get(report),
      maxTop,
    );
    if (report !== undefined && this.tops.has(report)) {
      const moved = top - scrollTop;
      for (const [told, at] of this.tops) {
        if (told < report) {
          this.tops.delete(told);
        } else {
          this.tops.set(told, at + moved);
        }
      }
    } else if (report !== undefined) {
      this.tops.set(report, top);
      reports = Math.max(reports, report);
    }
    return top;
  }

  moved(by: number): void {
    for (const [told, at] of this.tops) {
      this.tops.set(told, at + by);
    }
  }

  forget(): void {
    this.tops.clear();
  }
}

export function movingPlaces<T extends Element>(
  places: ReportedPlaces,
  scrollToFn: VirtualizerOptions<T, Element>['scrollToFn'],
): VirtualizerOptions<T, Element>['scrollToFn'] {
  return (offset, options, instance) => {
    places.moved(options.adjustments ?? 0);
    scrollToFn(offset, options, instance);
  };
}

export function trailing(
  run: () => void,
  delay: number,
): { schedule: () => void; flush: () => void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      run();
    }
  };
  return {
    schedule: () => {
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush,
  };
}

export function useScrollReports(
  list: RefObject<HTMLElement | null>,
  topNow: () => (() => boolean) | undefined,
): () => void {
  const topUnreported = useRef(false);
  useLayoutEffect(() => {
    const element = list.current;
    if (!element) {
      return undefined;
    }
    topUnreported.current = false;
    let reportTop = () => true;
    const report = trailing(() => {
      topUnreported.current = !reportTop();
    }, scrolledDelay);
    const scrolled = () => {
      const top = topNow();
      if (top) {
        reportTop = top;
        report.schedule();
      }
    };
    element.addEventListener('scroll', scrolled);
    return () => {
      report.flush();
      element.removeEventListener('scroll', scrolled);
    };
  }, [list, topNow]);
  return useCallback(() => {
    const reportTop = topUnreported.current ? topNow() : undefined;
    if (reportTop) {
      topUnreported.current = !reportTop();
    }
  }, [topNow]);
}

export function listTop(
  rows: readonly { index: number; start: number; end: number }[],
  scrollTop: number,
  history: CommitHistory | undefined,
  offset: number,
): { hash: string; offset: number } | undefined {
  if (scrollTop === 0) {
    return { hash: workingTreeHash, offset: 0 };
  }
  const row = rows.find((r) => r.end > scrollTop);
  if (!row) {
    return undefined;
  }
  if (row.index < offset) {
    return { hash: workingTreeHash, offset: scrollTop - row.start };
  }
  const commit = history?.at(row.index - offset);
  return commit && { hash: commit.hash, offset: scrollTop - row.start };
}

export interface ListPlaceVirtualizer {
  scrollToOffset: (toOffset: number) => void;
  scrollToIndex: (
    index: number,
    options?: { readonly align?: 'auto' | 'center' | 'start' | 'end' },
  ) => void;
  getOffsetForIndex: (
    index: number,
    align?: 'auto' | 'center' | 'start' | 'end',
  ) => readonly [number, 'auto' | 'start' | 'center' | 'end'] | undefined;
  getTotalSize: () => number;
  getVirtualItems: () => readonly {
    readonly index: number;
    readonly start: number;
    readonly end: number;
  }[];
}

export function useListPlace({
  listRef,
  virtualizer,
  history,
  offset,
  line,
  places,
  worktree,
  scrollTarget,
  filtered = false,
  scrollTop,
  onScrolled,
  version,
}: {
  readonly listRef: RefObject<HTMLDivElement | null>;
  readonly virtualizer: ListPlaceVirtualizer;
  readonly history: CommitHistory | undefined;
  readonly offset: number;
  readonly line: number;
  readonly places: ReportedPlaces;
  readonly worktree: string | undefined;
  readonly scrollTarget: ScrollTarget | undefined;
  readonly filtered?: boolean;
  readonly scrollTop: (element: Element | null) => number;
  readonly onScrolled: (top: string, offset: number, report: number) => void;
  readonly version: number;
}): void {
  const shown = useRef<ListScrollState>({ target: undefined, offset });
  const filterState = useRef<{
    readonly active: boolean;
    readonly history: CommitHistory | undefined;
    readonly savedTop: number | undefined;
  }>({ active: false, history: undefined, savedTop: undefined });
  const unfilteredTop = useRef<number | undefined>(undefined);
  const placesWorktree = useRef(worktree);
  useLayoutEffect(() => {
    if (filtered) {
      return undefined;
    }
    const element = listRef.current;
    if (!element) {
      return undefined;
    }
    if (!filterState.current.active) {
      unfilteredTop.current = scrollTop(element);
    }
    const record = () => {
      if (!filterState.current.active) {
        unfilteredTop.current = scrollTop(element);
      }
    };
    element.addEventListener('scroll', record, { passive: true });
    return () => {
      element.removeEventListener('scroll', record);
    };
  }, [listRef, filtered, scrollTop]);
  useEffect(() => {
    if (placesWorktree.current !== worktree) {
      placesWorktree.current = worktree;
      filterState.current = {
        active: false,
        history: undefined,
        savedTop: undefined,
      };
      shown.current = { target: undefined, offset };
      places.forget();
      virtualizer.scrollToOffset(0);
      unfilteredTop.current = 0;
    } else if (!history) {
      places.forget();
    }
  }, [history, worktree, places, virtualizer, offset]);
  useEffect(() => {
    if (filtered) {
      const prior = filterState.current;
      if (!prior.active) {
        filterState.current = {
          active: true,
          history,
          savedTop: unfilteredTop.current,
        };
        virtualizer.scrollToOffset(0);
      } else if (prior.history !== history) {
        filterState.current = { ...prior, history };
        virtualizer.scrollToOffset(0);
      }
      return;
    }
    const syncUnfilteredTop = () => {
      unfilteredTop.current = listRef.current
        ? scrollTop(listRef.current)
        : undefined;
    };
    const leavingFilter = filterState.current.active;
    const savedTop = filterState.current.savedTop;
    if (leavingFilter) {
      filterState.current = {
        active: false,
        history: undefined,
        savedTop: undefined,
      };
    }
    const next = { target: history ? scrollTarget : undefined, offset };
    const previous = shown.current;
    shown.current = next;
    const action = listScroll(previous, next);
    if (leavingFilter && (action === undefined || 'shiftBy' in action)) {
      if (savedTop !== undefined) {
        const shifted =
          action !== undefined && 'shiftBy' in action
            ? (workingTreeShift(savedTop, action.shiftBy, line) ?? savedTop)
            : savedTop;
        if (shifted !== savedTop) {
          places.moved(shifted - savedTop);
        }
        virtualizer.scrollToOffset(shifted);
      }
      syncUnfilteredTop();
      return;
    }
    if (action === undefined) {
      syncUnfilteredTop();
      return;
    }
    if ('shiftBy' in action) {
      const element = listRef.current;
      if (!element) {
        unfilteredTop.current = undefined;
        return;
      }
      const top = scrollTop(element);
      const shifted = workingTreeShift(top, action.shiftBy, line);
      if (shifted !== undefined) {
        places.moved(shifted - top);
        virtualizer.scrollToOffset(shifted);
      }
      syncUnfilteredTop();
      return;
    }
    const index = offset + action.target.index;
    if (action.target.offset !== undefined) {
      const [start] = virtualizer.getOffsetForIndex(index, 'start') ?? [];
      if (start !== undefined) {
        virtualizer.scrollToOffset(
          places.kept(
            start,
            action.target.offset,
            leavingFilter && savedTop !== undefined
              ? savedTop
              : scrollTop(listRef.current),
            action.target.report,
            virtualizer.getTotalSize() - (listRef.current?.clientHeight ?? 0),
          ),
        );
      }
      syncUnfilteredTop();
      return;
    }
    const onScreen = virtualizer
      .getVirtualItems()
      .some((row) => row.index === index);
    virtualizer.scrollToIndex(index, { align: onScreen ? 'auto' : 'center' });
    syncUnfilteredTop();
  }, [
    listRef,
    history,
    scrollTarget,
    filtered,
    offset,
    virtualizer,
    scrollTop,
    places,
    line,
  ]);

  const topNow = useCallback(() => {
    const element = listRef.current;
    if (!element || !history) {
      return undefined;
    }
    const rows = virtualizer.getVirtualItems();
    const scrolled = scrollTop(element);
    const eager = listTop(rows, scrolled, history, offset);
    return () => {
      const top = eager ?? listTop(rows, scrolled, history, offset);
      if (top) {
        onScrolled(top.hash, top.offset, places.told(scrolled));
      }
      return top !== undefined;
    };
  }, [listRef, history, offset, onScrolled, virtualizer, scrollTop, places]);
  const reportUntold = useScrollReports(listRef, topNow);
  useEffect(reportUntold, [version, reportUntold]);
}
