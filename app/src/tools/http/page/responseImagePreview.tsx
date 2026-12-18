import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { imageScrolled } from '../../../components/viewer/page/imageScroll';
import { viewedKeymap } from '../../../components/viewer/page/keymap';
import { columnFocusAttribute } from '../../../lib/page/columnFocus';
import { followDrag } from '../../../lib/page/followDrag';
import { ImagePane } from '../../../lib/page/images';
import type { Size } from '../../../lib/shared/geometry';
import { keyPressed } from '../../../lib/page/shortcuts';
import { shortcutsEntryAttribute } from '../../../lib/page/shortcutsEntry';
import { focusNameAttribute } from '../../../lib/page/viewFocus';
import { useZoomWheel } from '../../../lib/page/zoomKeys';
import { clicked } from '../../../lib/shared/keymap';
import { useShell, useShellActions } from '../../../shell/page/store';
import { shownUiView } from './state';
import { useHttpActions, useHttpStore } from './store';

export interface ResponseImagePreviewProps {
  readonly url: string;
  readonly vector: boolean;
  readonly scale: number | undefined;
  readonly onShown: (shown: number) => void;
  readonly onLoadedSize?: (size: Size) => void;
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
  onLoadedSize,
  onResetScale,
  onWheelZoom,
}: ResponseImagePreviewProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const realSize = useShell((state) => state.imageView.realSize);
  const store = useHttpStore();
  const back = useRef(shownUiView(store.getState()).imageScroll);
  const prevUrl = useRef(url);
  const { updateUi } = useHttpActions();
  const { changeImageView } = useShellActions();

  useLayoutEffect(() => {
    if (prevUrl.current !== url) {
      prevUrl.current = url;
      back.current = undefined;
    } else if (!realSize && scale === undefined) {
      back.current = undefined;
    }
  }, [url, realSize, scale]);

  useZoomWheel(scroller, (steps, event) => onWheelZoom(steps, event));

  const centerImage = useCallback(() => {
    const el = scroller.current;
    const left = back.current;
    back.current = undefined;
    if (el !== null && left !== undefined) {
      el.scrollTo({ top: left.top, left: left.left });
    } else if (el !== null) {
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
      ...(onLoadedSize !== undefined && { onLoadedSize }),
    }),
    [vector, realSize, centerImage, scale, onShown, onLoadedSize],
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
      {...{
        [columnFocusAttribute]: '',
        [shortcutsEntryAttribute]: 'viewer',
        [focusNameAttribute]: 'response-image',
      }}
      onScroll={(event) => {
        if (back.current !== undefined) {
          return;
        }
        const el = event.currentTarget;
        if (realSize || scale !== undefined) {
          updateUi({
            imageScroll: { top: el.scrollTop, left: el.scrollLeft },
          });
        }
      }}
      onPointerDown={onPointerDown}
      onDoubleClick={() => {
        updateUi({ imageScroll: undefined });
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
