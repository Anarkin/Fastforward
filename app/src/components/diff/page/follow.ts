import type { Virtualizer } from '@tanstack/react-virtual';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { rowRoom } from '../../../lib/page/listRows';
import {
  devicePixelOf,
  followRows,
  rowPadding,
  type RowFollower,
} from '../../../lib/page/rowScroll';
import { scrollbarHeldAttribute } from '../../../lib/page/scrollbars';
import type { ScrollSettings } from '../../../lib/page/scrollSettings';

export function useDiffFollow({
  list,
  followerRef,
  offsetSeen,
  virtualizer,
  lineHeight,
  scrolling,
}: {
  readonly list: RefObject<HTMLDivElement | null>;
  readonly followerRef: RefObject<RowFollower | undefined>;
  readonly offsetSeen: RefObject<((offset: number) => void) | undefined>;
  readonly virtualizer: Virtualizer<HTMLDivElement, Element>;
  readonly lineHeight: number;
  readonly scrolling: ScrollSettings;
}): number {
  const [roomHeight, setRoomHeight] = useState(0);
  const endPadding = rowPadding(
    roomHeight,
    lineHeight,
    devicePixelOf(list.current),
  );
  const lineOf = useEffectEvent(() => lineHeight);
  const totalOf = useEffectEvent(() => virtualizer.getTotalSize());
  const perNotch = useEffectEvent(() => scrolling.wheelRows);
  const smooth = useEffectEvent(() => scrolling.smooth);
  const settles = useEffectEvent(() => scrolling.smoothSnap);
  useEffect(() => {
    const element = list.current;
    if (!element) {
      return undefined;
    }
    const room = () => rowRoom(element);
    const following = followRows(element, lineOf, {
      limit: () =>
        totalOf() +
        rowPadding(room(), lineOf(), devicePixelOf(element)) -
        room(),
      perNotch,
      smooth,
      settles,
      onPlace: (top) => offsetSeen.current?.(top),
    });
    followerRef.current = following;
    const measure = () => setRoomHeight(room());
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      following.stop();
      followerRef.current = undefined;
      observer.disconnect();
    };
  }, [list, followerRef, offsetSeen]);
  return endPadding;
}

function setScrollTop(element: HTMLDivElement, top: number): void {
  element.scrollTop = top;
}

export function usePinnedEnd({
  list,
  followerRef,
  virtualizer,
  rows,
  totalHeight,
}: {
  readonly list: RefObject<HTMLDivElement | null>;
  readonly followerRef: RefObject<RowFollower | undefined>;
  readonly virtualizer: Virtualizer<HTMLDivElement, Element>;
  readonly rows: readonly unknown[];
  readonly totalHeight: number;
}): (index: number, height: number) => void {
  const pinnedEnd = useRef<
    | {
        readonly at: number;
        readonly rows: readonly unknown[];
        readonly baseTotal: number;
      }
    | undefined
  >(undefined);

  useLayoutEffect(() => {
    const pinned = pinnedEnd.current;
    if (pinned === undefined || totalHeight <= 0) {
      return;
    }
    pinnedEnd.current = undefined;
    const element = list.current;
    if (
      element === null ||
      pinned.rows !== rows ||
      element.hasAttribute(scrollbarHeldAttribute)
    ) {
      return;
    }
    const end = Math.max(0, element.scrollHeight - element.clientHeight);
    if (
      Math.abs(element.scrollTop - pinned.at) <= 1 &&
      end > element.scrollTop
    ) {
      if (followerRef.current !== undefined) {
        followerRef.current.scrollTo(end, false);
      } else {
        setScrollTop(element, end);
      }
    }
  }, [list, followerRef, totalHeight, rows]);

  return (index, height) => {
    const element = list.current;
    const beforeTotal = virtualizer.getTotalSize();
    if (
      pinnedEnd.current === undefined &&
      element !== null &&
      !element.hasAttribute(scrollbarHeldAttribute) &&
      element.scrollTop > 0 &&
      element.scrollHeight > element.clientHeight &&
      element.scrollHeight - element.clientHeight - element.scrollTop <= 1
    ) {
      pinnedEnd.current = {
        at: element.scrollTop,
        rows,
        baseTotal: beforeTotal,
      };
    }
    virtualizer.resizeItem(index, height);
    if (
      pinnedEnd.current !== undefined &&
      virtualizer.getTotalSize() <= pinnedEnd.current.baseTotal
    ) {
      pinnedEnd.current = undefined;
    }
  };
}
