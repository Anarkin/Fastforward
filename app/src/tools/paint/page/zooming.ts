import { useRef, type RefObject } from 'react';
import {
  imagePoint,
  imageZoomShown,
  scrolledToPoint,
  steppedImage,
  type ImagePoint,
} from '../../../components/viewer/page/imageZoom';
import { useRezoomed } from '../../../lib/page/zoomKeys';
import { usePaint, usePaintActions } from './store';

function imageIn(root: Element | null) {
  const view = root?.querySelector('.viewer-preview');
  const image = view?.querySelector(
    '.viewer-image .paint-canvas, .viewer-image img',
  );
  return view && image ? { view, image } : undefined;
}

export function useSurfaceZoom(
  root: RefObject<Element | null>,
  tab: string | undefined,
) {
  const zoom = usePaint((state) =>
    tab === undefined ? undefined : state.tabs.get(tab)?.imageZoom,
  );
  const { keepImageZoom } = usePaintActions();
  const held = useRef<ImagePoint>(undefined);
  const scale = zoom?.scale;
  useRezoomed(scale, () => {
    const point = held.current;
    const shown = imageIn(root.current);
    held.current = undefined;
    if (point !== undefined && shown !== undefined) {
      const by = scrolledToPoint(shown.image.getBoundingClientRect(), point);
      shown.view.scrollLeft += by.left;
      shown.view.scrollTop += by.top;
    }
  });
  const zoomTo = (
    next: number | undefined,
    pointer?: { readonly clientX: number; readonly clientY: number },
  ) => {
    if (tab === undefined || next === scale) {
      return;
    }
    const shown = imageIn(root.current);
    held.current =
      shown &&
      imagePoint(
        shown.image.getBoundingClientRect(),
        shown.view.getBoundingClientRect(),
        pointer,
      );
    keepImageZoom(tab, { scale: next });
  };
  return {
    ...imageZoomShown(zoom),
    zoomBy: (
      steps: number,
      pointer?: { readonly clientX: number; readonly clientY: number },
    ) => {
      const drawn = scale ?? zoom?.shown;
      if (drawn !== undefined) {
        const next = steppedImage(drawn, steps);
        if (next !== drawn) {
          zoomTo(next, pointer);
        }
      }
    },
    resetZoom: () => zoomTo(undefined),
  };
}
