import { clicked, pressedAlone, released } from '../shared/keymap';
import { keymap } from './keymap';
import {
  columnScrollerOf,
  plainStep,
  rowScrollerOf,
  scrollbarCovered,
  scrollbarDrags,
  wheeledAround,
  type HeldScroller,
  type ScrollbarDrag,
} from './scrollbarLinks';
import { followDrag } from './followDrag';
import { afterPaint, inNextFrame } from './afterPaint';
import {
  draggedFrom,
  furthestScroll,
  jumpedTo,
  partAt,
  partsOf,
  type Parts,
  type Scrolled,
} from './scrollbarParts';

type Axis = 'vertical' | 'horizontal';

export const scrollbarCoverClass = 'scrollbar-cover';
export const scrollbarHoverAttribute = 'data-scrollbar-hover';
export const scrollbarHeldAttribute = 'data-scrollbar-held';

const stepWait = 400;
const stepEvery = 60;

interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function pixels(value: string): number {
  return parseFloat(value) || 0;
}

export function barsIn(
  scroller: Element,
  inside: { readonly width: number; readonly height: number },
): { readonly down: number; readonly across: number } {
  const down = inside.width - scroller.clientWidth;
  const across = inside.height - scroller.clientHeight;
  const bar = getComputedStyle(scroller, '::-webkit-scrollbar');
  return {
    down: down < 1 ? 0 : pixels(bar.width) || down,
    across: across < 1 ? 0 : pixels(bar.height) || across,
  };
}

function roomsOf(scroller: Element, style: CSSStyleDeclaration) {
  const { left, top, width, height } = scroller.getBoundingClientRect();
  const edges = {
    left: pixels(style.borderLeftWidth),
    right: pixels(style.borderRightWidth),
    top: pixels(style.borderTopWidth),
    bottom: pixels(style.borderBottomWidth),
  };
  return {
    left,
    top,
    width,
    height,
    edges,
    down: width - edges.left - edges.right - scroller.clientWidth,
    across: height - edges.top - edges.bottom - scroller.clientHeight,
  };
}

function barBox(axis: Axis, scroller: Element): Box | undefined {
  const rooms = roomsOf(scroller, getComputedStyle(scroller));
  const { left, top, width, height, edges } = rooms;
  if ((axis === 'vertical' ? rooms.down : rooms.across) < 1) {
    return undefined;
  }
  const { down, across } = barsIn(scroller, {
    width: width - edges.left - edges.right,
    height: height - edges.top - edges.bottom,
  });
  return axis === 'vertical'
    ? {
        left: left + width - edges.right - down,
        top: top + edges.top,
        width: down,
        height: height - edges.top - edges.bottom - across,
      }
    : {
        left: left + edges.left,
        top: top + height - edges.bottom - across,
        width: width - edges.left - edges.right - down,
        height: across,
      };
}

function atEndOf(axis: Axis, scroller: Element, scrolled: number): boolean {
  const box = barBox(axis, scroller);
  if (!box) {
    return false;
  }
  const vertical = axis === 'vertical';
  const start = vertical ? box.top : box.left;
  const view = vertical ? box.height : box.width;
  let end = -Infinity;
  for (const child of scroller.children) {
    const rect = child.getBoundingClientRect();
    const margins = getComputedStyle(child);
    end = Math.max(
      end,
      vertical
        ? rect.bottom + pixels(margins.marginBottom)
        : rect.right + pixels(margins.marginRight),
    );
  }
  const style = getComputedStyle(scroller);
  const content = Math.max(
    view,
    end -
      start +
      scrolled +
      pixels(vertical ? style.paddingBottom : style.paddingRight),
  );
  return (
    scrolled >=
    furthestScroll({ start, content, view }, devicePixelRatio) - 1 / 64
  );
}

function scrolledOf(axis: Axis, scroller: Element): Scrolled {
  const near =
    axis === 'vertical'
      ? {
          scrollSize: scroller.scrollHeight,
          clientSize: scroller.clientHeight,
          scrolled: scroller.scrollTop,
        }
      : {
          scrollSize: scroller.scrollWidth,
          clientSize: scroller.clientWidth,
          scrolled: scroller.scrollLeft,
        };
  return {
    ...near,
    atEnd:
      near.scrollSize - near.clientSize - near.scrolled <
        1 + 1 / devicePixelRatio && atEndOf(axis, scroller, near.scrolled),
  };
}

function scrollsAlong(element: Element, axis: Axis): boolean {
  const style = getComputedStyle(element);
  const overflow = axis === 'vertical' ? style.overflowY : style.overflowX;
  if (overflow !== 'auto' && overflow !== 'scroll') {
    return false;
  }
  const rooms = roomsOf(element, style);
  return (axis === 'vertical' ? rooms.down : rooms.across) >= 1;
}

function scrollerOf(target: EventTarget | null, axis: Axis): Element | null {
  let element = target instanceof Element ? target : null;
  while (element && element !== document.documentElement) {
    if (scrollsAlong(element, axis)) {
      return element;
    }
    element = element.parentElement;
  }
  return null;
}

const listLayer = 20;

export function layerOver(zIndexes: readonly string[]): number {
  return (
    zIndexes.reduce((top, zIndex) => {
      const layer = Number.parseInt(zIndex, 10);
      return Number.isFinite(layer) ? Math.max(top, layer) : top;
    }, listLayer - 1) + 1
  );
}

function zIndexesAround(element: Element): string[] {
  const found: string[] = [];
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    found.push(getComputedStyle(at).zIndex);
  }
  return found;
}

interface Place {
  readonly box: Box;
  readonly parts: Parts;
  readonly layer: number;
}

const partNames = ['start', 'thumb', 'end'] as const;

type Named = (typeof partNames)[number];

function heldOf(axis: Axis, scroller: Element): HeldScroller | undefined {
  return axis === 'vertical'
    ? rowScrollerOf(scroller)
    : columnScrollerOf(scroller);
}

function scrollTo(axis: Axis, scroller: Element, to: number): void {
  const held = heldOf(axis, scroller);
  if (held) {
    held.dragTo(to);
  } else if (axis === 'vertical') {
    scroller.scrollTop = to;
  } else {
    scroller.scrollLeft = to;
  }
}

function stepBy(axis: Axis, scroller: Element, steps: number): void {
  if (heldOf(axis, scroller)?.stepBy?.(steps) === true) {
    return;
  }
  if (axis === 'vertical') {
    scroller.scrollTop += steps * plainStep;
  } else {
    scroller.scrollLeft += steps * plainStep;
  }
}

class Cover {
  readonly element = document.createElement('div');
  scroller: Element | null = null;
  private readonly parts = new Map<Named, HTMLElement>();
  private dragging = false;
  private from = 0;
  private hovered: Named | undefined;
  private stepping: { readonly cancel: () => void } | undefined;

  constructor(readonly axis: Axis) {
    this.element.className = `${scrollbarCoverClass} ${axis}`;
    for (const name of partNames) {
      const part = document.createElement('div');
      part.className = `scrollbar-${name}`;
      part.addEventListener('pointerenter', () => this.mark(name));
      part.addEventListener('pointerleave', () => this.mark(undefined));
      this.parts.set(name, part);
      this.element.append(part);
    }
    const again = inNextFrame(this.placedAgain);
    this.element.addEventListener('pointermove', again.ask);
    this.element.addEventListener('pointerdown', this.onPointerDown);
    this.element.addEventListener('wheel', this.onWheel, { passive: false });
    document.body.append(this.element);
  }

  get busy(): boolean {
    return this.dragging || this.stepping !== undefined;
  }

  get shown(): boolean {
    return (
      this.element.classList.contains('shown') &&
      this.scroller?.isConnected === true
    );
  }

  placeFor(scroller: Element | null): Place | undefined {
    if (!this.busy) {
      this.follow(scroller);
    }
    const followed = this.scroller;
    if (!followed?.isConnected) {
      return undefined;
    }
    const box = barBox(this.axis, followed);
    return (
      box && {
        box,
        parts: this.partsIn(box, followed),
        layer: layerOver(zIndexesAround(followed)),
      }
    );
  }

  put(place: Place | undefined): void {
    if (!place) {
      this.hide();
      return;
    }
    const { box, parts, layer } = place;
    const { style } = this.element;
    style.left = `${box.left}px`;
    style.top = `${box.top}px`;
    style.width = `${box.width}px`;
    style.height = `${box.height}px`;
    style.zIndex = String(layer);
    for (const name of partNames) {
      const extent = parts[name];
      const part = this.parts.get(name);
      if (part) {
        part.hidden = extent === undefined;
        const [from, length] =
          this.axis === 'vertical' ? ['top', 'height'] : ['left', 'width'];
        part.style.setProperty(from, `${extent?.from ?? 0}px`);
        part.style.setProperty(length, `${extent?.length ?? 0}px`);
      }
    }
    this.element.classList.add('shown');
  }

  hide(): void {
    if (this.busy) {
      return;
    }
    this.mark(undefined);
    this.element.classList.remove('shown');
  }

  private readonly placedAgain = () => {
    if (!this.busy && this.element.classList.contains('shown')) {
      this.put(this.placeFor(this.scroller));
    }
  };

  private readonly watching = new ResizeObserver(this.placedAgain);

  private follow(scroller: Element | null): void {
    if (scroller !== this.scroller) {
      this.mark(undefined);
      if (this.scroller) {
        this.watching.unobserve(this.scroller);
      }
      this.scroller = scroller;
      if (scroller) {
        this.watching.observe(scroller);
        scrollbarCovered.set(this.element, scroller);
      } else {
        scrollbarCovered.delete(this.element);
      }
    }
  }

  private partsIn(
    box: Box,
    scroller: Element,
    scrolled = scrolledOf(this.axis, scroller),
  ): Parts {
    const button = parseFloat(
      getComputedStyle(scroller).getPropertyValue('--scrollbar-size'),
    );
    return this.axis === 'vertical'
      ? partsOf(
          box.height,
          box.width,
          scrolled,
          devicePixelRatio,
          Number.isNaN(button) ? box.width : button,
        )
      : partsOf(box.width, box.height, scrolled, devicePixelRatio);
  }

  private mark(part: Named | undefined): void {
    this.hovered = part;
    this.marked();
  }

  private marked(): void {
    const { scroller, hovered: part } = this;
    if (!scroller || this.busy) {
      return;
    }
    if (part === undefined) {
      scroller.removeAttribute(scrollbarHoverAttribute);
    } else {
      scroller.setAttribute(scrollbarHoverAttribute, `${this.axis}-${part}`);
    }
  }

  private hold(scroller: Element, part: Named | undefined): void {
    if (part === undefined) {
      scroller.removeAttribute(scrollbarHeldAttribute);
    } else {
      scroller.setAttribute(scrollbarHeldAttribute, `${this.axis}-${part}`);
    }
  }

  private along(pointer: { clientX: number; clientY: number }): number {
    return (
      (this.axis === 'vertical' ? pointer.clientY : pointer.clientX) - this.from
    );
  }

  private lies(pointer: { clientX: number; clientY: number }): boolean {
    const under = document
      .elementsFromPoint(pointer.clientX, pointer.clientY)
      .find((element) => !element.closest(`.${scrollbarCoverClass}`));
    return under === this.scroller;
  }

  private readonly onWheel = (event: WheelEvent) => {
    const { scroller } = this;
    if (!scroller) {
      return;
    }
    if (!this.busy && !this.lies(event)) {
      this.hide();
      return;
    }
    for (const turn of wheeledAround(scroller)) {
      if (!event.defaultPrevented) {
        turn(event);
      }
    }
    if (event.defaultPrevented) {
      return;
    }
    event.preventDefault();
    if (pressedAlone(event)) {
      scroller.scrollBy(event.deltaX, event.deltaY);
    }
  };

  private readonly onPointerDown = (event: PointerEvent) => {
    const { scroller } = this;
    event.preventDefault();
    if (this.busy || !scroller || !clicked(keymap.drag, event)) {
      return;
    }
    if (!this.lies(event)) {
      this.hide();
      return;
    }
    const box = barBox(this.axis, scroller);
    if (!box) {
      return;
    }
    const own = this.element.getBoundingClientRect();
    this.from = this.axis === 'vertical' ? own.top : own.left;
    const scrolled = scrolledOf(this.axis, scroller);
    const parts = this.partsIn(box, scroller, scrolled);
    const along = this.along(event);
    const part = partAt(parts, along);
    if (part === 'start' || part === 'end') {
      this.step(scroller, event, part);
    } else if (part === 'thumb') {
      const drag = draggedFrom(parts, scrolled, along);
      this.drag(
        scroller,
        event,
        (pointer) => {
          const liveBox = barBox(this.axis, scroller) ?? box;
          const liveScrolled = scrolledOf(this.axis, scroller);
          return drag(
            this.along(pointer),
            this.partsIn(liveBox, scroller, liveScrolled),
            liveScrolled,
          );
        },
        'thumb',
      );
    } else if (parts.thumb !== undefined) {
      const jump = (pointer: { clientX: number; clientY: number }) => {
        const liveBox = barBox(this.axis, scroller) ?? box;
        const liveScrolled = scrolledOf(this.axis, scroller);
        return jumpedTo(
          this.partsIn(liveBox, scroller, liveScrolled),
          liveScrolled,
          this.along(pointer),
        );
      };
      this.drag(scroller, event, jump, 'track');
    }
  };

  private step(scroller: Element, event: PointerEvent, part: Named): void {
    const steps = part === 'start' ? -1 : 1;
    const button = this.parts.get(part);
    let over = true;
    let held = true;
    const afterDrawn = (wait: number) => {
      requestAnimationFrame(() => {
        if (held) {
          setTimeout(again, wait);
        }
      });
    };
    const again = () => {
      if (!held) {
        return;
      }
      if (over) {
        stepBy(this.axis, scroller, steps);
      }
      afterDrawn(stepEvery);
    };
    this.element.setPointerCapture(event.pointerId);
    stepBy(this.axis, scroller, steps);
    afterDrawn(stepWait);
    this.stepping = {
      cancel: () => {
        held = false;
      },
    };
    this.hold(scroller, part);
    followDrag(
      this.element,
      (pointer: PointerEvent) => {
        const box = button?.getBoundingClientRect();
        over =
          box !== undefined &&
          pointer.clientX >= box.left &&
          pointer.clientX < box.right &&
          pointer.clientY >= box.top &&
          pointer.clientY < box.bottom;
      },
      () => {
        this.stepping?.cancel();
        this.stepping = undefined;
        this.hold(scroller, undefined);
        this.marked();
        this.placedAgain();
      },
    );
  }

  private drag(
    scroller: Element,
    event: PointerEvent,
    scrollAt: (pointer: PointerEvent) => number,
    kind: ScrollbarDrag,
  ): void {
    this.element.setPointerCapture(event.pointerId);
    this.element.classList.add('dragging');
    this.dragging = true;
    this.hold(scroller, 'thumb');
    scrollbarDrags.set(scroller, kind);
    if (kind === 'track') {
      scrollTo(this.axis, scroller, scrollAt(event));
    }
    const sizeOf = () =>
      this.axis === 'vertical' ? scroller.scrollHeight : scroller.scrollWidth;
    let lastPointer = event;
    let lastSize = sizeOf();
    const contentObserver = new ResizeObserver(() => {
      if (!this.dragging) {
        return;
      }
      const size = sizeOf();
      if (size !== lastSize) {
        lastSize = size;
        scrollTo(this.axis, scroller, scrollAt(lastPointer));
      }
    });
    for (const child of scroller.children) {
      contentObserver.observe(child);
    }
    followDrag(
      this.element,
      (pointer: PointerEvent) => {
        lastPointer = pointer;
        lastSize = sizeOf();
        scrollTo(this.axis, scroller, scrollAt(pointer));
      },
      () => {
        contentObserver.disconnect();
        this.dragging = false;
        heldOf(this.axis, scroller)?.dragEnd();
        scrollbarDrags.delete(scroller);
        this.hold(scroller, undefined);
        this.element.classList.remove('dragging');
        this.marked();
        this.placedAgain();
      },
    );
  }
}

function overBar(event: PointerEvent): boolean {
  const { target } = event;
  return (
    target instanceof Element &&
    (target.clientWidth > 0 || target.clientHeight > 0) &&
    (['vertical', 'horizontal'] as const).some((axis) => {
      const box = barBox(axis, target);
      return (
        box !== undefined &&
        event.clientX >= box.left &&
        event.clientX < box.left + box.width &&
        event.clientY >= box.top &&
        event.clientY < box.top + box.height
      );
    })
  );
}

export function installScrollbars(): void {
  const covers = [new Cover('vertical'), new Cover('horizontal')] as const;
  const showFor = (target: EventTarget | null) => {
    if (
      (target instanceof Node &&
        covers.some((cover) => cover.element.contains(target))) ||
      (target instanceof Element && !target.isConnected)
    ) {
      return;
    }
    const places = covers.map((cover) =>
      cover.placeFor(scrollerOf(target, cover.axis)),
    );
    covers.forEach((cover, index) => cover.put(places[index]));
  };
  let pointed: EventTarget | null = null;
  const pointing = afterPaint(() => showFor(pointed));
  const cameOver = (event: PointerEvent) => {
    const came = event.target !== pointed;
    pointed = event.target;
    return came && overBar(event);
  };
  const stillWithin = (target: EventTarget | null) =>
    target instanceof Node &&
    covers.some((cover) => cover.shown) &&
    covers.every(
      (cover) => !cover.shown || cover.scroller?.contains(target) === true,
    );
  document.addEventListener(
    'pointermove',
    (event) => {
      if (!released(event)) {
        return;
      }
      if (cameOver(event)) {
        showFor(pointed);
      } else {
        pointing.ask();
      }
    },
    { passive: true },
  );
  document.addEventListener(
    'pointerover',
    (event) => {
      if (released(event) && !stillWithin(event.target)) {
        pointed = event.target;
        pointing.ask();
      }
    },
    { passive: true },
  );
  const scrolled = new Set<EventTarget>();
  const scrolling = inNextFrame(() => {
    const dirty = new Set(scrolled);
    scrolled.clear();
    const places = covers.map((cover) =>
      cover.shown && cover.scroller !== null && dirty.has(cover.scroller)
        ? { cover, place: cover.placeFor(cover.scroller) }
        : undefined,
    );
    for (const entry of places) {
      if (entry !== undefined) {
        entry.cover.put(entry.place);
      }
    }
  });
  document.addEventListener(
    'scroll',
    ({ target }) => {
      if (
        target !== null &&
        covers.some((cover) => cover.shown && cover.scroller === target)
      ) {
        scrolled.add(target);
        scrolling.ask();
      }
    },
    { capture: true, passive: true },
  );
  window.addEventListener('resize', () =>
    covers.forEach((cover) => cover.hide()),
  );
}
