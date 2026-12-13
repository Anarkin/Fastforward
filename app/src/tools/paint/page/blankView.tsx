import { useLayoutEffect, useRef } from 'react';
import { usePixelRatio } from '../../../lib/page/imageSizes';
import { blankSize, viewSize } from './fitting';
import { usePaint, usePaintActions } from './store';

export function BlankView() {
  const view = useRef<HTMLDivElement>(null);
  const pixelRatio = usePixelRatio();
  const unsized = usePaint((state) => state.unsized);
  const { sizeBlank } = usePaintActions();
  useLayoutEffect(() => {
    if (unsized && view.current !== null) {
      const room = viewSize(view.current.getBoundingClientRect(), pixelRatio);
      sizeBlank(blankSize(room, pixelRatio));
    }
  }, [unsized, pixelRatio, sizeBlank]);
  return <div className="column-body viewer-preview" ref={view} />;
}
