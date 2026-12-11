import { useRef, type RefObject } from 'react';
import { useRezoomed } from '../../../lib/page/zoomKeys';
import {
  imagePoint,
  imageZoomShown,
  scrolledToPoint,
  steppedImage,
  type ImagePoint,
} from '../../../components/viewer/page/imageZoom';
import { useViewer, useViewerActions } from './store';

function imageIn(viewer: Element | null) {
  const view = viewer?.querySelector('.viewer-preview');
  const image = view?.querySelector('.viewer-image :is(img, video)');
  return view && image ? { view, image } : undefined;
}

export function useImageZoom(
  viewer: RefObject<Element | null>,
  tab: string | undefined,
) {
  const zoom = useViewer((state) =>
    tab === undefined ? undefined : state.tabs.get(tab)?.imageZoom,
  );
  const { keepImageZoom } = useViewerActions();
  const held = useRef<ImagePoint>(undefined);
  const scale = zoom?.scale;
  useRezoomed(scale, () => {
    const point = held.current;
    const shown = imageIn(viewer.current);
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
    const shown = imageIn(viewer.current);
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
