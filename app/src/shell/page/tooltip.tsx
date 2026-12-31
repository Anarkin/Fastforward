import { characterTip } from '../../lib/page/tips';
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { StoreApi } from 'zustand';
import { Card } from '../../lib/page/card';
import type { ShellState } from './state';
import { useShellStore } from './store';
import { placedTip, type TipBox } from './tipPlace';
import {
  cutElement,
  watchTips,
  type ShownTip,
  type TipWatch,
} from './tipWatch';

function tipsIn(store: StoreApi<ShellState>) {
  let watch: TipWatch | undefined;
  let watching = 0;
  const delayOf = (anchor: Element) => {
    const { tipDelay, characterTipDelay } = store.getState();
    return anchor.hasAttribute(characterTip) ? characterTipDelay : tipDelay;
  };
  return {
    subscribe: (listener: () => void) => {
      watch ??= watchTips(document, delayOf);
      watching += 1;
      const unsubscribe = watch.subscribe(listener);
      return () => {
        unsubscribe();
        watching -= 1;
        if (watching === 0) {
          watch?.stop();
          watch = undefined;
        }
      };
    },
    shown: () => watch?.shown(),
  };
}

const shownNowhere = () => undefined;

function cutBox(anchor: Element): TipBox {
  const cut = cutElement(anchor) ?? anchor;
  const box = cut.getBoundingClientRect();
  const start = parseFloat(getComputedStyle(cut).paddingLeft) || 0;
  return {
    left: box.left + start,
    top: box.top,
    width: box.width - start,
    height: box.height,
  };
}

function place(card: HTMLElement, { tip, anchor }: ShownTip): void {
  card.style.left = '0px';
  card.style.top = '0px';
  const size = card.getBoundingClientRect();
  const words = card.querySelector('.card-message')?.getBoundingClientRect();
  const gap =
    parseFloat(
      card.ownerDocument.defaultView
        ?.getComputedStyle(card)
        .getPropertyValue('--space') ?? '',
    ) || undefined;
  const placed = placedTip(
    tip.at === 'over' ? cutBox(anchor) : anchor.getBoundingClientRect(),
    size,
    { width: window.innerWidth, height: window.innerHeight },
    tip.at,
    (words?.left ?? size.left) - size.left,
    window.devicePixelRatio,
    gap,
  );
  card.style.left = `${placed.left}px`;
  card.style.top = `${placed.top}px`;
  card.style.visibility = 'visible';
}

export function Tooltip() {
  const store = useShellStore();
  const [tips] = useState(() => tipsIn(store));
  const shown = useSyncExternalStore(tips.subscribe, tips.shown, shownNowhere);
  const card = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (shown !== undefined && card.current !== null) {
      place(card.current, shown);
    }
  }, [shown]);
  return (
    shown !== undefined && (
      <Card
        ref={card}
        kind="tip"
        role="tooltip"
        said={shown.tip.said}
        rows={shown.tip.rows}
      />
    )
  );
}
