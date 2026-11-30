import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react';
import { bind, controlled, pinches, wheeled } from '../shared/keymap';
import { strings } from '../shared/strings';
import { setWheeled } from './scrollbarLinks';
import { useBinding } from './shortcuts';
import { pinchTurn, zoomTurn, type Zooming } from './zoom';

export const zoomBindings = {
  wheelZoom: bind('Zooming', strings.actions.wheelZoom, {
    'Mod+Wheel': true,
  }),
  zoom: bind(
    'Zooming',
    strings.actions.zoom,
    { 'Mod+Plus': 1, 'Mod+Minus': -1 } as const,
    { repeats: true },
  ),
  resetZoom: bind('Zooming', strings.actions.resetZoom, { 'Mod+0': true }),
};

export function useZoomKeys(
  { zoomBy, resetZoom }: Pick<Zooming, 'zoomBy' | 'resetZoom'>,
  enabled = true,
): void {
  useBinding(zoomBindings.zoom, zoomBy, enabled);
  useBinding(zoomBindings.resetZoom, resetZoom, enabled);
}

export function useRezoomed(
  zoom: number | undefined,
  rezoomed: () => void,
): void {
  const before = useRef(zoom);
  const changed = useEffectEvent(rezoomed);
  useLayoutEffect(() => {
    if (before.current !== zoom) {
      before.current = zoom;
      changed();
    }
  }, [zoom]);
}

const turnsZoom = (event: WheelEvent) =>
  wheeled(zoomBindings.wheelZoom, event) !== undefined;

export function useZoomWheel(
  area: RefObject<HTMLElement | null>,
  zoomBy: (steps: number, event: WheelEvent) => void,
  takes: (event: WheelEvent) => boolean = turnsZoom,
  shown = true,
): void {
  const rest = useRef({ wheel: 0, pinch: 0 });
  const controlHeld = useRef(false);
  useEffect(() => {
    const keyed = (event: MouseEvent | KeyboardEvent) => {
      controlHeld.current = controlled(event);
    };
    const left = () => {
      controlHeld.current = false;
    };
    const told = ['keydown', 'keyup', 'pointermove', 'pointerdown'] as const;
    for (const name of told) {
      window.addEventListener(name, keyed, true);
    }
    window.addEventListener('blur', left);
    return () => {
      for (const name of told) {
        window.removeEventListener(name, keyed, true);
      }
      window.removeEventListener('blur', left);
    };
  }, []);
  const turned = useEffectEvent((event: WheelEvent) => {
    const by = pinches(event, controlHeld.current) ? 'pinch' : 'wheel';
    if (by === 'wheel' && !takes(event)) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const turn =
      by === 'pinch'
        ? pinchTurn(rest.current.pinch, event.deltaY)
        : zoomTurn(rest.current.wheel, event);
    rest.current[by] = turn.rest;
    if (turn.steps !== 0) {
      zoomBy(turn.steps, event);
    }
  });
  useEffect(() => {
    const element = area.current;
    if (!shown || element === null) {
      return undefined;
    }
    const onWheel = (event: WheelEvent) => turned(event);
    const options = { capture: true, passive: false };
    element.addEventListener('wheel', onWheel, options);
    setWheeled(element, 'zoom', onWheel);
    return () => {
      element.removeEventListener('wheel', onWheel, options);
      setWheeled(element, 'zoom', undefined);
    };
  }, [area, shown]);
}
