import { createStore, useStore, type StoreApi } from 'zustand';
import type {
  HostToSizer,
  SizerPillUpdate,
  SizerPopupInit,
  SizerToHost,
} from '../shared/protocol';
import type { SizerUnit } from '../shared/settings';

type OverlayMode = 'hidden' | 'popup' | 'pill';

export interface SizerViewState {
  readonly mode: OverlayMode;
  readonly popup: SizerPopupInit | undefined;
  readonly pill: SizerPillUpdate | undefined;
  readonly receive: (message: HostToSizer) => void;
  readonly choose: (
    index: number,
    post: (message: SizerToHost) => void,
  ) => void;
  readonly setUnit: (
    unit: SizerUnit,
    post: (message: SizerToHost) => void,
  ) => void;
  readonly cancel: (post: (message: SizerToHost) => void) => void;
}

export function createOverlayStore(): StoreApi<SizerViewState> {
  return createStore<SizerViewState>()((set, get) => ({
    mode: 'hidden',
    popup: undefined,
    pill: undefined,
    receive: (message) => {
      if (message.type === 'popup') {
        set({ mode: 'popup', popup: message.data, pill: undefined });
        return;
      }
      if (message.type === 'pill') {
        set({ mode: 'pill', pill: message.data, popup: undefined });
        return;
      }
      set({ mode: 'hidden', popup: undefined, pill: undefined });
    },
    choose: (index, post) => {
      const { mode, popup } = get();
      if (mode !== 'popup' || popup === undefined) {
        return;
      }
      if (index < 0 || index >= popup.presets.length) {
        return;
      }
      set({ mode: 'hidden', popup: undefined });
      post({ type: 'choose', index });
    },
    setUnit: (unit, post) => {
      const { mode, popup } = get();
      if (mode !== 'popup' || popup === undefined || popup.unit === unit) {
        return;
      }
      post({ type: 'setUnit', unit });
    },
    cancel: (post) => {
      if (get().mode !== 'popup') {
        return;
      }
      set({ mode: 'hidden', popup: undefined });
      post({ type: 'cancel' });
    },
  }));
}

export function useOverlayState<T>(
  store: StoreApi<SizerViewState>,
  select: (state: SizerViewState) => T,
): T {
  return useStore(store, select);
}
