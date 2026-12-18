import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  followColumns,
  type ColumnFollower,
} from '../../../lib/page/columnScroll';
import type { ScrollSettings } from '../../../lib/page/scrollSettings';
import type { HeldScroller } from '../../../lib/page/scrollbarLinks';
import { sideWidth, wheelsSideways } from './sidewaysScroll';
import { sidewaysRoom, type Sideways } from './overflow';
import { sidewaysShown, type SidewaysShown } from './sidewaysShown';

export interface SideBox {
  readonly width: number;
}

export function readSideBox(element: HTMLElement): SideBox {
  return { width: sideWidth(element) };
}

export function useSideways(
  listRef: RefObject<HTMLDivElement | null>,
  wordWrap: boolean,
  kept: number,
  keep: (sideways: number) => void,
  advance: number,
  scrolling: ScrollSettings,
  widest: number,
  padding: number,
): {
  readonly shown: SidewaysShown;
  readonly room: number | undefined;
  readonly scrolledNow: () => number;
  readonly scrollTo: (left: number) => void;
  readonly glideTo: (left: number) => void;
  readonly measureSideways: () => void;
  readonly held: HeldScroller;
} {
  const scrolled = useRef(kept);
  const across = useRef<ColumnFollower>(undefined);
  const [shown] = useState(() => sidewaysShown());
  const [box, setBox] = useState<SideBox>();
  const room =
    box && !wordWrap
      ? sidewaysRoom(widest, advance, box.width, padding)
      : undefined;
  const now = useRef({ wordWrap, advance, box, room });
  const viewNow = useCallback((): Sideways | undefined => {
    const { box: side, room: most } = now.current;
    return side && most !== undefined
      ? {
          scrolled: scrolled.current,
          width: side.width,
          room: most,
        }
      : undefined;
  }, []);
  const scrollTo = useCallback(
    (left: number) => {
      if (left === scrolled.current) {
        return;
      }
      scrolled.current = left;
      shown.set(viewNow());
      keep(left);
    },
    [shown, keep, viewNow],
  );
  useLayoutEffect(() => {
    const before = now.current.advance;
    now.current = { wordWrap, advance, box, room };
    if (before > 0 && advance > 0 && before !== advance) {
      scrollTo(Math.round(scrolled.current / before) * advance);
    }
    shown.set(viewNow());
  }, [wordWrap, advance, box, room, shown, viewNow, scrollTo]);
  const perNotch = useEffectEvent(() => scrolling.wheelRows);
  const smooth = useEffectEvent(() => scrolling.smooth);
  const settles = useEffectEvent(() => scrolling.smoothSnap);
  useEffect(() => {
    const element = listRef.current;
    if (!element || wordWrap) {
      return undefined;
    }
    const roomNow = () => now.current.room ?? 0;
    const following = followColumns(element, {
      turned: wheelsSideways,
      advance: () => now.current.advance,
      perNotch,
      smooth,
      settles,
      scrolled: () => scrolled.current,
      room: roomNow,
      scrollTo,
    });
    across.current = following;
    return () => {
      following.stop();
      across.current = undefined;
    };
  }, [listRef, wordWrap, scrollTo]);
  const measureSideways = useCallback(() => {
    const element = listRef.current;
    if (!element || wordWrap) {
      setBox(undefined);
      return;
    }
    const next = readSideBox(element);
    setBox((last) => (last?.width === next.width ? last : next));
  }, [listRef, wordWrap]);
  useEffect(() => {
    const element = listRef.current;
    if (!element) {
      return undefined;
    }
    const observer = new ResizeObserver(measureSideways);
    observer.observe(element);
    return () => observer.disconnect();
  }, [listRef, measureSideways]);
  const scrolledNow = useCallback(() => scrolled.current, []);
  const glideTo = useCallback(
    (left: number) => {
      if (across.current) {
        across.current.scrollTo(left, true);
      } else {
        scrollTo(left);
      }
    },
    [scrollTo],
  );
  const held = useMemo<HeldScroller>(
    () => ({
      dragTo: (left) => across.current?.dragTo(left),
      dragEnd: () => across.current?.dragEnd(),
      stepBy: (steps) => across.current?.stepBy?.(steps) === true,
    }),
    [],
  );
  return {
    held,
    shown,
    room,
    scrolledNow,
    scrollTo,
    glideTo,
    measureSideways,
  };
}
