import { useEffect, useLayoutEffect, useRef } from 'react';
import type { StoreApi } from 'zustand';
import './style.css';
import { Card } from '../../../lib/page/card';
import { snapOffset } from '../../../lib/page/devicePixels';
import { onMenuKeyDown, useMenuFocus } from '../../../lib/page/menuControls';
import { MenuItems } from '../../../lib/page/menuItems';
import { defaultScrolling } from '../../../lib/page/scrollSettings';
import { keyPressed } from '../../../lib/page/shortcuts';
import type { Size } from '../../../lib/shared/geometry';
import { clicked } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import {
  mappedPhysicalCrop,
  popupPlacement,
  sizeTipPlacement,
} from '../shared/geometry';
import type { OverlayBridge } from './bridge';
import { captureKeymap } from './keymap';
import {
  createRecorderSlot,
  startDesktopRecording,
  type RecorderSlot,
} from './recorder';
import { useOverlayState, type OverlayState } from './store';

const estimatedPopupSize = { width: 224, height: 96 };
const estimatedTipSize = { width: 80, height: 24 };
const recordingFrameGapPx = 4;

function currentViewport(fallback?: Size): Size {
  if (
    typeof window !== 'undefined' &&
    window.innerWidth > 0 &&
    window.innerHeight > 0
  ) {
    return {
      width: Math.round(window.innerWidth),
      height: Math.round(window.innerHeight),
    };
  }
  return fallback ?? { width: 1, height: 1 };
}

function placeFloating(
  element: HTMLElement | null,
  place: (size: Size) => { readonly x: number; readonly y: number },
  fallbackRatio: number,
): void {
  if (element === null) {
    return;
  }
  const measured = element.getBoundingClientRect();
  if (measured.width <= 0 || measured.height <= 0) {
    return;
  }
  const placed = place({ width: measured.width, height: measured.height });
  const ratio =
    typeof window !== 'undefined' && window.devicePixelRatio > 0
      ? window.devicePixelRatio
      : fallbackRatio;
  element.style.left = `${placed.x + snapOffset(placed.x, ratio)}px`;
  element.style.top = `${placed.y + snapOffset(placed.y, ratio)}px`;
}

export function OverlayView({
  store,
  bridge,
}: {
  readonly store: StoreApi<OverlayState>;
  readonly bridge: OverlayBridge;
}) {
  const phase = useOverlayState(store, (state) => state.phase);
  const init = useOverlayState(store, (state) => state.init);
  const menuAt = useOverlayState(store, (state) => state.menuAt);
  const rect = useOverlayState(store, (state) => state.rect);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const sizeTip = useRef<HTMLDivElement>(null);
  const recorder = useRef<RecorderSlot | undefined>(undefined);

  useEffect(() => {
    const slot = (recorder.current ??= createRecorderSlot());
    const stop = bridge.listen((message) => {
      store.getState().receive(
        message,
        () => {
          slot.stop();
        },
        () => {
          slot.cancel();
        },
      );
    });
    bridge.post({ type: 'ready' });
    root.current?.focus();
    return () => {
      stop();
      slot.cancel();
    };
  }, [bridge, store]);

  useEffect(() => {
    if (phase === 'idle') {
      root.current?.focus();
    }
  }, [phase]);

  const recording = phase === 'recording';
  const capturing = phase === 'capturing';
  const shutter = phase === 'shutter';
  const passive = recording || capturing || shutter;
  const frameInset = recording ? recordingFrameGapPx : 0;
  const viewport =
    init === undefined
      ? undefined
      : currentViewport({ width: init.width, height: init.height });

  const physicalDimensions =
    init !== undefined && rect !== undefined && viewport !== undefined
      ? (() => {
          const fullMonitor = {
            left: 0,
            top: 0,
            width: init.physicalWidth,
            height: init.physicalHeight,
          };
          return mappedPhysicalCrop(
            rect,
            viewport,
            init.clientScreen ?? fullMonitor,
            init.monitorScreen ?? fullMonitor,
            {
              width: init.physicalWidth,
              height: init.physicalHeight,
            },
          );
        })()
      : undefined;

  const popupShown =
    phase === 'choosing' && viewport !== undefined && rect !== undefined;
  const popupAt = popupShown
    ? popupPlacement(rect, estimatedPopupSize, viewport, menuAt)
    : undefined;
  const sizeTipShown =
    !passive &&
    viewport !== undefined &&
    rect !== undefined &&
    physicalDimensions !== undefined;
  const sizeTipAt = sizeTipShown
    ? sizeTipPlacement(rect, estimatedTipSize, viewport)
    : undefined;

  useMenuFocus(menu, popupShown);

  useLayoutEffect(() => {
    if (sizeTipShown && rect !== undefined && sizeTip.current !== null) {
      const liveViewport = currentViewport(viewport);
      placeFloating(
        sizeTip.current,
        (measured) => sizeTipPlacement(rect, measured, liveViewport),
        init?.scaleFactor ?? 1,
      );
    }
  }, [sizeTip, sizeTipShown, rect, viewport, init]);

  useLayoutEffect(() => {
    if (popupShown && rect !== undefined && menu.current !== null) {
      const liveViewport = currentViewport(viewport);
      placeFloating(
        menu.current,
        (measured) => popupPlacement(rect, measured, liveViewport, menuAt),
        init?.scaleFactor ?? 1,
      );
    }
  }, [popupShown, rect, menuAt, viewport, init]);

  const menuItems = [
    {
      label: strings.capture.captureToClipboard,
      onClick: () =>
        store
          .getState()
          .chooseImage('clipboard', bridge.post, currentViewport()),
    },
    {
      label: strings.capture.captureToPaint,
      onClick: () =>
        store.getState().chooseImage('paint', bridge.post, currentViewport()),
    },
    {
      label: strings.capture.captureVideo,
      onClick: () => {
        const chosenViewport = currentViewport();
        const targetRect = store.getState().beginRecording(bridge.post);
        if (targetRect !== undefined && init !== undefined) {
          const slot = (recorder.current ??= createRecorderSlot());
          slot.start((signal) =>
            startDesktopRecording(
              init,
              targetRect,
              chosenViewport,
              bridge.post,
              signal,
            ),
          );
        }
      },
    },
  ];

  return (
    <div
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={(event) => {
        if (!passive && keyPressed(captureKeymap.cancel, event) !== undefined) {
          event.preventDefault();
          store.getState().cancel(bridge.post);
        }
      }}
    >
      <div
        ref={root}
        tabIndex={0}
        className={`capture-surface${recording ? ' recording' : capturing ? ' capturing' : shutter ? ' shutter' : ''}`}
        onPointerDown={(event) => {
          if (passive || phase === 'loading') {
            return;
          }
          if (clicked(captureKeymap.cancel, event) !== undefined) {
            event.preventDefault();
            store.getState().cancel(bridge.post);
            return;
          }
          if (clicked(captureKeymap.selectArea, event) === undefined) {
            return;
          }
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          store.getState().beginPointer({ x: event.clientX, y: event.clientY });
        }}
        onPointerMove={(event) => {
          if (store.getState().phase === 'dragging') {
            store
              .getState()
              .movePointer(
                { x: event.clientX, y: event.clientY },
                currentViewport(),
              );
          }
        }}
        onPointerUp={(event) => {
          if (store.getState().phase === 'dragging') {
            store
              .getState()
              .endPointer(
                { x: event.clientX, y: event.clientY },
                currentViewport(),
              );
          }
        }}
      >
        {!passive && phase !== 'loading' && rect === undefined && (
          <div className="capture-veil" />
        )}
        {rect !== undefined && (
          <div
            className={`capture-selection${recording ? ' recording' : capturing ? ' capturing' : shutter ? ' shutter' : ''}`}
            style={{
              left: rect.left - frameInset,
              top: rect.top - frameInset,
              width: rect.width + frameInset * 2,
              height: rect.height + frameInset * 2,
            }}
          />
        )}
        {sizeTipAt !== undefined && physicalDimensions !== undefined && (
          <Card
            ref={sizeTip}
            kind="tip"
            className="capture-size"
            style={{ left: sizeTipAt.x, top: sizeTipAt.y }}
            said={strings.common.dimensions(
              physicalDimensions.width,
              physicalDimensions.height,
            )}
          />
        )}
      </div>
      {popupAt !== undefined && (
        <div
          ref={menu}
          className="menu context-menu"
          role="menu"
          style={{ left: popupAt.x, top: popupAt.y }}
          onKeyDown={onMenuKeyDown}
          onPointerDown={(event) => {
            if (clicked(captureKeymap.cancel, event) !== undefined) {
              event.preventDefault();
              store.getState().cancel(bridge.post);
            }
          }}
        >
          <MenuItems
            items={menuItems}
            scrolling={defaultScrolling}
            onClose={() => undefined}
          />
        </div>
      )}
    </div>
  );
}
