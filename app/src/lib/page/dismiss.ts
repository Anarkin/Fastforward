import { useEffect, useEffectEvent } from 'react';
import { keymap } from './keymap';
import { scrollbarCovered } from './scrollbarLinks';
import { scrollbarCoverClass } from './scrollbars';
import { isKeyPress, keyPressed } from './shortcuts';

export interface DismissOptions {
  readonly onScroll?: boolean;
  readonly ignore?: string | undefined;
  readonly byKeyOnly?: boolean;
}

const layers: object[] = [];

function isNode(target: object | null | undefined): target is Node {
  return target !== null && target !== undefined && 'nodeType' in target;
}

function isElement(target: object | null | undefined): target is Element {
  return isNode(target) && 'closest' in target;
}

export function listenForDismiss(
  target: EventTarget,
  element: { readonly current: Pick<Node, 'contains'> | null },
  onClose: () => void,
  { onScroll = false, ignore, byKeyOnly = false }: DismissOptions = {},
): () => void {
  const layer = {};
  layers.push(layer);
  const onPointerDown = (event: Event) => {
    const clicked = event.target;
    const cover = isElement(clicked)
      ? clicked.closest(`.${scrollbarCoverClass}`)
      : null;
    const hit = (cover && scrollbarCovered.get(cover)) ?? clicked;
    const inside =
      (isNode(hit) && element.current?.contains(hit)) ||
      (ignore !== undefined && isElement(hit) && hit.closest(ignore) !== null);
    if (!inside) {
      onClose();
    }
  };
  const onWheel = (event: Event) => {
    const cover = isElement(event.target)
      ? event.target.closest(`.${scrollbarCoverClass}`)
      : null;
    const scrolled = (cover && scrollbarCovered.get(cover)) ?? event.target;
    if (!(isNode(scrolled) && element.current?.contains(scrolled))) {
      onClose();
    }
  };
  const onKeyDown = (event: Event) => {
    if (
      isKeyPress(event) &&
      keyPressed(keymap.close, event) &&
      layers.at(-1) === layer
    ) {
      event.stopPropagation();
      onClose();
    }
  };
  target.addEventListener('keydown', onKeyDown, { capture: true });
  if (!byKeyOnly) {
    target.addEventListener('pointerdown', onPointerDown, { capture: true });
    target.addEventListener('blur', onClose);
  }
  if (onScroll) {
    target.addEventListener('wheel', onWheel, { capture: true });
  }
  return () => {
    const index = layers.indexOf(layer);
    if (index !== -1) {
      layers.splice(index, 1);
    }
    target.removeEventListener('pointerdown', onPointerDown, { capture: true });
    target.removeEventListener('keydown', onKeyDown, { capture: true });
    target.removeEventListener('blur', onClose);
    target.removeEventListener('wheel', onWheel, { capture: true });
  };
}

export function useDismiss(
  element: React.RefObject<HTMLElement | null>,
  onClose: () => void,
  { onScroll = false, ignore, byKeyOnly = false }: DismissOptions = {},
): void {
  const close = useEffectEvent(onClose);
  useEffect(
    () =>
      listenForDismiss(window, element, () => close(), {
        onScroll,
        ignore,
        byKeyOnly,
      }),
    [element, onScroll, ignore, byKeyOnly],
  );
}
