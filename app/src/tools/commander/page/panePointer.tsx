import { followPointer } from '../../../lib/page/pointerFollow';
import { useEffect, useEffectEvent, useLayoutEffect, useState } from 'react';
import { TipAnchor } from '../../../lib/page/tipAnchor';
import { labelled, registerTipUnder } from '../../../lib/page/tips';
import { ToolIcon } from '../../../lib/page/icons';
import { strings } from '../../../lib/shared/strings';
import type { Located } from './linePlaces';
import type { LineSight, PointerPlaces } from './lineSight';
import { paneItemOf, usePaneItem, type PaneItemProps } from './paneItem';
import { paneTipAt } from './paneTips';
import { useCommanderActions, useCommanderNow } from './store';

const markClass = 'commander-pointed-mark';

const zeroBox = { left: 0, top: 0, width: 0, height: 0 };

const unplaced: PointerPlaces = {
  gitLeft: 0,
  gitSize: 0,
  name: zeroBox,
  size: zeroBox,
  date: zeroBox,
};

function PointedLine({
  item,
  ink,
  box,
  places,
  marksRepositories,
}: {
  item: PaneItemProps;
  ink: string | undefined;
  box: Located;
  places: PointerPlaces;
  marksRepositories: boolean;
}) {
  const { row, look, side } = item;
  const actions = useCommanderActions();
  const { itemEvents } = usePaneItem(item);
  const repository = marksRepositories && !look.gitMissing && row.repository;
  return (
    <div
      className="commander-pointed"
      data-key={row.key}
      draggable={itemEvents.draggable}
      onDragStart={itemEvents.onDragStart}
      style={{
        left: box.left,
        top: box.top,
        width: box.width,
        height: box.height,
        color: ink,
      }}
    >
      {repository && (
        <button
          className={`commander-mark ${markClass}`}
          style={{
            left: places.gitLeft,
            top: 0,
            width: places.gitSize,
            height: box.height,
          }}
          {...labelled(strings.commander.openRepository)}
          tabIndex={-1}
          onClick={(event) => {
            event.stopPropagation();
            actions.openRepository(side, row.key);
          }}
        >
          <ToolIcon tool="git" />
        </button>
      )}
    </div>
  );
}

const onMark = (target: EventTarget | null) =>
  target instanceof Element && target.closest(`.${markClass}`) !== null;

const sameBox = (one: Located | undefined, other: Located) =>
  one !== undefined &&
  one.index === other.index &&
  one.overCheck === other.overCheck &&
  one.left === other.left &&
  one.top === other.top &&
  one.width === other.width &&
  one.height === other.height;

export function PanePointer({
  list,
  locate,
  sight,
  itemOf,
  marksRepositories,
}: {
  list: React.RefObject<HTMLElement | null>;
  locate: (
    element: HTMLElement,
    at: { readonly x: number; readonly y: number },
  ) => Located | undefined;
  sight: LineSight;
  itemOf: (index: number) => PaneItemProps | undefined;
  marksRepositories: boolean;
}) {
  const [shown, setShown] = useState<Located>();
  const actions = useCommanderActions();
  const now = useCommanderNow();
  const located = (at: { x: number; y: number }) => {
    const element = list.current;
    return element === null ? undefined : locate(element, at);
  };
  const moved = useEffectEvent((at: { x: number; y: number } | undefined) => {
    const pointed = at === undefined ? undefined : located(at);
    sight.point(pointed);
    setShown((was) =>
      pointed === undefined ? undefined : sameBox(was, pointed) ? was : pointed,
    );
  });
  const pressed = useEffectEvent(
    (kind: 'pointerdown' | 'click' | 'contextmenu', event: MouseEvent) => {
      const pointed = located({ x: event.clientX, y: event.clientY });
      const item = pointed === undefined ? undefined : itemOf(pointed.index);
      if (pointed === undefined || item === undefined) {
        return;
      }
      const { itemEvents, toggleMark } = paneItemOf(item, actions, now);
      const boxed = pointed.overCheck && item.row.entry !== undefined;
      if (kind === 'pointerdown') {
        if (!boxed) {
          itemEvents.onPointerDown(event);
        }
      } else if (kind === 'click') {
        if (onMark(event.target)) {
          return;
        }
        if (boxed) {
          item.pairsClick(undefined, 0);
          toggleMark();
        } else {
          itemEvents.onClick(event);
        }
      } else {
        itemEvents.onContextMenu(event);
      }
    },
  );

  const tipAt = useEffectEvent(
    (tips: TipAnchor, x: number, y: number): Element | undefined => {
      const element = list.current;
      if (element === null) {
        tips.clear();
        return undefined;
      }
      const pointed = locate(element, { x, y });
      const found = paneTipAt({
        list: element,
        at: { x, y },
        located: pointed,
        item: pointed === undefined ? undefined : itemOf(pointed.index),
        places: sight.places,
        cut: pointed === undefined ? undefined : sight.cutOf(pointed.index),
      });
      if (found === undefined) {
        tips.clear();
        return undefined;
      }
      return tips.at(found.place, found.said, found.box);
    },
  );

  useLayoutEffect(() => () => sight.point(undefined), [sight]);

  useEffect(() => {
    const element = list.current;
    if (element === null) {
      return undefined;
    }
    const tips = new TipAnchor(element.ownerDocument);
    const stopTips = registerTipUnder(element, (x, y) => tipAt(tips, x, y));
    const unfollow = followPointer(element, (at) => moved(at));
    const onDown = (event: PointerEvent) => pressed('pointerdown', event);
    const onClick = (event: MouseEvent) => pressed('click', event);
    const onMenu = (event: MouseEvent) => pressed('contextmenu', event);
    element.addEventListener('pointerdown', onDown);
    element.addEventListener('click', onClick);
    element.addEventListener('contextmenu', onMenu);
    return () => {
      tips.clear();
      stopTips();
      unfollow();
      element.removeEventListener('pointerdown', onDown);
      element.removeEventListener('click', onClick);
      element.removeEventListener('contextmenu', onMenu);
    };
  }, [list]);

  const item = shown === undefined ? undefined : itemOf(shown.index);
  return (
    shown !== undefined &&
    item !== undefined && (
      <PointedLine
        key={item.row.key}
        item={item}
        ink={sight.inkOf(shown.index)}
        box={shown}
        places={sight.places ?? unplaced}
        marksRepositories={marksRepositories}
      />
    )
  );
}
