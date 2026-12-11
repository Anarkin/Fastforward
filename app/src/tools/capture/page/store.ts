import { createStore, useStore, type StoreApi } from 'zustand';
import type { Box, Point, Size } from '../../../lib/shared/geometry';
import {
  boxFromPoints,
  isClickSelection,
  selectionFromPointer,
} from '../shared/geometry';
import type {
  HostToOverlay,
  ImageCaptureTarget,
  OverlayInit,
  OverlayToHost,
} from '../shared/protocol';

type OverlayPhase =
  | 'loading'
  | 'idle'
  | 'dragging'
  | 'choosing'
  | 'capturing'
  | 'shutter'
  | 'recording';

export interface OverlayState {
  readonly phase: OverlayPhase;
  readonly init: OverlayInit | undefined;
  readonly anchor: Point | undefined;
  readonly current: Point | undefined;
  readonly dragged: boolean;
  readonly menuAt: Point | undefined;
  readonly rect: Box | undefined;
  readonly receive: (
    message: HostToOverlay,
    onStopVideo: () => void,
    onCancelVideo?: () => void,
  ) => void;
  readonly beginPointer: (at: Point) => void;
  readonly movePointer: (at: Point, viewport?: Size) => void;
  readonly endPointer: (at: Point, viewport?: Size) => void;
  readonly cancelPointer: () => void;
  readonly cancel: (post: (message: OverlayToHost) => void) => void;
  readonly chooseImage: (
    target: ImageCaptureTarget,
    post: (message: OverlayToHost) => void,
    viewport?: Size,
  ) => void;
  readonly beginRecording: (
    post: (message: OverlayToHost) => void,
  ) => Box | undefined;
}

function activeViewport(init: OverlayInit, viewport?: Size): Size {
  return viewport !== undefined && viewport.width > 0 && viewport.height > 0
    ? viewport
    : { width: init.width, height: init.height };
}

export function createOverlayStore(): StoreApi<OverlayState> {
  return createStore<OverlayState>()((set, get) => ({
    phase: 'loading',
    init: undefined,
    anchor: undefined,
    current: undefined,
    dragged: false,
    menuAt: undefined,
    rect: undefined,
    receive: (message, onStopVideo, onCancelVideo) => {
      if (message.type === 'init') {
        onCancelVideo?.();
        const { type: _type, ...init } = message;
        set({
          phase: 'idle',
          init,
          anchor: undefined,
          current: undefined,
          dragged: false,
          menuAt: undefined,
          rect: undefined,
        });
        return;
      }
      if (message.type === 'reset') {
        onCancelVideo?.();
        set({
          phase: 'loading',
          init: undefined,
          anchor: undefined,
          current: undefined,
          dragged: false,
          menuAt: undefined,
          rect: undefined,
        });
        return;
      }
      if (message.type === 'shutter') {
        if (get().rect !== undefined) {
          set({ phase: 'shutter', menuAt: undefined });
        }
        return;
      }
      if (get().phase === 'recording') {
        onStopVideo();
      }
    },
    beginPointer: (at) => {
      const { phase } = get();
      if (phase !== 'idle' && phase !== 'choosing') {
        return;
      }
      set({
        phase: 'dragging',
        anchor: at,
        current: at,
        dragged: false,
        menuAt: undefined,
        rect: undefined,
      });
    },
    movePointer: (at, viewport) => {
      const { phase, anchor, init, dragged } = get();
      if (phase !== 'dragging' || anchor === undefined || init === undefined) {
        return;
      }
      const moved = dragged || !isClickSelection(anchor, at);
      set({
        current: at,
        dragged: moved,
        rect: moved
          ? boxFromPoints(anchor, at, activeViewport(init, viewport))
          : undefined,
      });
    },
    endPointer: (at, viewport) => {
      const { phase, anchor, init, dragged } = get();
      if (phase !== 'dragging' || anchor === undefined || init === undefined) {
        return;
      }
      const display = activeViewport(init, viewport);
      const clickedWhole = !dragged && isClickSelection(anchor, at);
      const rect = clickedWhole
        ? selectionFromPointer(anchor, at, display)
        : boxFromPoints(anchor, at, display);
      set({
        phase: 'choosing',
        current: at,
        menuAt: clickedWhole ? at : undefined,
        rect,
      });
    },
    cancelPointer: () => {
      if (get().phase !== 'dragging') {
        return;
      }
      set({
        phase: 'idle',
        anchor: undefined,
        current: undefined,
        dragged: false,
        menuAt: undefined,
        rect: undefined,
      });
    },
    cancel: (post) => {
      const { phase } = get();
      if (
        phase === 'recording' ||
        phase === 'capturing' ||
        phase === 'shutter'
      ) {
        return;
      }
      post({ type: 'cancel' });
    },
    chooseImage: (target, post, viewport) => {
      const { phase, rect, init } = get();
      if (phase !== 'choosing' || rect === undefined || init === undefined) {
        return;
      }
      set({ phase: 'capturing', menuAt: undefined });
      post({
        type: 'chooseImage',
        target,
        rect,
        viewport: activeViewport(init, viewport),
      });
    },
    beginRecording: (post) => {
      const { phase, rect } = get();
      if (phase !== 'choosing' || rect === undefined) {
        return undefined;
      }
      set({ phase: 'recording' });
      post({ type: 'startVideo', rect });
      return rect;
    },
  }));
}

export function useOverlayState<T>(
  store: StoreApi<OverlayState>,
  select: (state: OverlayState) => T,
): T {
  return useStore(store, select);
}
