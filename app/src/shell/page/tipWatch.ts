import { isElement, isNode } from '../../lib/page/dom';
import {
  tipOf,
  tipped,
  tipSource,
  tipUnderAt,
  type Tip,
} from '../../lib/page/tips';

export interface ShownTip {
  readonly tip: Tip;
  readonly anchor: Element;
}

export interface TipClock {
  readonly now: () => number;
  readonly after: (wait: number, run: () => void) => () => void;
}

export interface TipWatch {
  readonly subscribe: (listener: () => void) => () => void;
  readonly shown: () => ShownTip | undefined;
  readonly stop: () => void;
}

export const warmFor = 300;

const hiding = [
  'pointerdown',
  'keydown',
  'wheel',
  'dragstart',
  'contextmenu',
] as const;

const pageClock: TipClock = {
  now: () => performance.now(),
  after: (wait, run) => {
    const timer = setTimeout(run, wait);
    return () => clearTimeout(timer);
  },
};

const cutsOverflow = (part: Element) => {
  if (part.classList.contains('tab-close')) {
    return false;
  }
  const overflow =
    part.ownerDocument.defaultView?.getComputedStyle(part).overflowX ?? '';
  return overflow !== 'visible';
};

const ownedBy = (part: Element, element: Element) =>
  part === element || part.closest(tipped) === element;

const overflowsBox = (part: Element, element: Element) => {
  if (part.scrollWidth > part.clientWidth) {
    return true;
  }
  if (part.clientWidth <= 0 || part.children.length === 0) {
    return false;
  }
  const box = part.getBoundingClientRect();
  const left = box.left + part.clientLeft;
  const right = left + part.clientWidth;
  return [...part.children].some((child) => {
    if (child.classList.contains('tab-close') || !ownedBy(child, element)) {
      return false;
    }
    const childBox = child.getBoundingClientRect();
    return (
      childBox.width > 0 &&
      (childBox.left < left - 0.5 || childBox.right > right + 0.5)
    );
  });
};

export const cutElement = (element: Element): Element | undefined =>
  [element, ...element.querySelectorAll('*')].find(
    (part) =>
      ownedBy(part, element) &&
      cutsOverflow(part) &&
      overflowsBox(part, element),
  );

const isCut = (element: Element) => cutElement(element) !== undefined;

interface TipUnder {
  readonly source: Element;
  readonly at: (x: number, y: number) => Element | undefined;
}

function tipUnderOf(target: EventTarget | null): TipUnder | undefined {
  const source = isElement(target) ? target.closest(`[${tipSource}]`) : null;
  if (source === null) {
    return undefined;
  }
  const at = tipUnderAt(source);
  return at === undefined ? undefined : { source, at };
}

export function watchTips(
  page: Document,
  delay: (anchor: Element) => number,
  clock: TipClock = pageClock,
): TipWatch {
  const listeners = new Set<() => void>();
  let under: Element | undefined;
  let underPlace: Element | undefined;
  let shown: ShownTip | undefined;
  let due: (() => void) | undefined;
  let hiddenAt = -Infinity;

  const hide = () => {
    due?.();
    due = undefined;
    if (shown !== undefined) {
      shown = undefined;
      hiddenAt = clock.now();
      listeners.forEach((listener) => listener());
    }
  };
  const show = (anchor: Element) => {
    due = undefined;
    const tip = tipOf(anchor);
    if (
      tip === undefined ||
      !anchor.isConnected ||
      (tip.cut && !isCut(anchor))
    ) {
      return;
    }
    shown = { tip, anchor };
    listeners.forEach((listener) => listener());
  };
  const over = (anchor: Element | undefined, place = anchor) => {
    if (anchor === under) {
      return;
    }
    const warm = shown !== undefined || clock.now() - hiddenAt < warmFor;
    hide();
    under = anchor;
    underPlace = place;
    if (anchor === undefined) {
      return;
    }
    const wait = warm ? 0 : delay(anchor);
    if (wait > 0) {
      due = clock.after(wait, () => show(anchor));
    } else {
      show(anchor);
    }
  };
  const onOver = (event: Event) => {
    if (tipUnderOf(event.target) !== undefined) {
      return;
    }
    if (
      isElement(event.target) &&
      event.target.closest('.tab-close') !== null &&
      event.target.closest('.tab-close')?.closest(tipped) ===
        event.target.closest('.tab')
    ) {
      over(undefined);
      return;
    }
    over(
      isElement(event.target)
        ? (event.target.closest(tipped) ?? undefined)
        : undefined,
    );
  };
  const onOut = (event: Event) => {
    if ('relatedTarget' in event && event.relatedTarget === null) {
      over(undefined);
    }
  };
  const onMove = (event: Event) => {
    const tipUnder = tipUnderOf(event.target);
    if (
      tipUnder !== undefined &&
      'clientX' in event &&
      'clientY' in event &&
      typeof event.clientX === 'number' &&
      typeof event.clientY === 'number'
    ) {
      over(tipUnder.at(event.clientX, event.clientY), tipUnder.source);
      return;
    }
    if (shown !== undefined && !shown.anchor.isConnected) {
      hide();
    }
  };
  const onScroll = (event: Event) => {
    const { target } = event;
    if (
      underPlace !== undefined &&
      isNode(target) &&
      !target.contains(underPlace) &&
      !underPlace.contains(target)
    ) {
      return;
    }
    hide();
  };
  const view = page.defaultView;
  page.addEventListener('pointerover', onOver, true);
  page.addEventListener('scroll', onScroll, true);
  page.addEventListener('pointerout', onOut, true);
  page.addEventListener('pointermove', onMove, true);
  for (const type of hiding) {
    page.addEventListener(type, hide, true);
  }
  view?.addEventListener('blur', hide);
  return {
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    shown: () => shown,
    stop: () => {
      hide();
      page.removeEventListener('pointerover', onOver, true);
      page.removeEventListener('pointerout', onOut, true);
      page.removeEventListener('pointermove', onMove, true);
      page.removeEventListener('scroll', onScroll, true);
      for (const type of hiding) {
        page.removeEventListener(type, hide, true);
      }
      view?.removeEventListener('blur', hide);
    },
  };
}
