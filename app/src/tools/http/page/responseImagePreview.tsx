import { useCallback, useMemo, useRef } from 'react';
import { imageScrolled } from '../../../components/viewer/page/imageScroll';
import { viewedKeymap } from '../../../components/viewer/page/keymap';
import { followDrag } from '../../../lib/page/followDrag';
import { ImagePane } from '../../../lib/page/images';
import { keyPressed } from '../../../lib/page/shortcuts';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { clicked } from '../../../lib/shared/keymap';
import { useShell, useShellActions } from '../../../shell/page/store';

export interface ResponseImagePreviewProps {
  readonly url: string;
  readonly vector: boolean;
  readonly scale: number | undefined;
  readonly onShown: (shown: number) => void;
  readonly onResetScale: () => void;
  readonly onWheelZoom: (
    steps: number,
    pointer: { readonly clientX: number; readonly clientY: number },
  ) => void;
}

const overflows = (el: Element) =>
  el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;

export function ResponseImagePreview({
  url,
  vector,
  scale,
  onShown,
  onResetScale,
  onWheelZoom,
}: ResponseImagePreviewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const realSize = useShell((state) => state.imageView.realSize);
  const { changeImageView } = useShellActions();

  useZoomWheel(scroller, (steps, event) => onWheelZoom(steps, event));

  const centerImage = useCallback(() => {
    const el = scroller.current;
    if (el !== null) {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
    }
  }, []);

  const sizing = useMemo(
    () => ({
      vector,
      realSize,
      onRealSize: centerImage,
      scale,
      onShown: (shown: number) => {
        onShown(shown);
        const el = scroller.current;
        el?.toggleAttribute('data-pans', overflows(el));
      },
    }),
    [vector, realSize, centerImage, scale, onShown],
  );

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const el = scroller.current;
    if (
      el === null ||
      clicked(viewedKeymap.panImage, event) === undefined ||
      !(event.target instanceof Element) ||
      event.target.closest('.viewer-image') === null ||
      !overflows(el)
    ) {
      return;
    }
    event.preventDefault();
    el.focus({ preventScroll: true });
    const startX = event.clientX;
    const startY = event.clientY;
    const startLeft = el.scrollLeft;
    const startTop = el.scrollTop;
    el.setPointerCapture(event.pointerId);
    el.toggleAttribute('data-panning', true);
    followDrag(
      el,
      (move: PointerEvent) => {
        el.scrollLeft = startLeft + startX - move.clientX;
        el.scrollTop = startTop + startY - move.clientY;
      },
      () => {
        el.toggleAttribute('data-panning', false);
      },
    );
  };

  return (
    <div
      ref={scroller}
      className="http-image-scroller viewer-preview"
      tabIndex={0}
      onPointerDown={onPointerDown}
      onDoubleClick={() => {
        onResetScale();
        changeImageView({ realSize: !realSize });
      }}
      onKeyDown={(event) => {
        const el = scroller.current;
        if (el === null) {
          return;
        }
        const step =
          keyPressed(viewedKeymap.scroll, event) ??
          keyPressed(viewedKeymap.scrollSideways, event);
        if (step !== undefined) {
          event.preventDefault();
          const { top, left } = imageScrolled(el, step);
          el.scrollTo({ top, left });
        }
      }}
    >
      <div
        className={
          realSize || scale !== undefined
            ? 'viewer-image real-size'
            : 'viewer-image'
        }
      >
        <ImagePane key={url} url={url} sizing={sizing} />
      </div>
    </div>
  );
}
