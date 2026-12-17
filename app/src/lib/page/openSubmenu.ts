import { useSyncExternalStore } from 'react';

interface OpenSubmenu {
  readonly at: number | undefined;
  readonly byKey: boolean;
}

export const scrollRest = 50;

export interface OpenSubmenuStore {
  readonly get: () => OpenSubmenu;
  readonly open: (at: number | undefined, byKey: boolean) => void;
  readonly hover: (at: number | undefined) => void;
  readonly scrolled: () => void;
  readonly stop: () => void;
  readonly clear: () => void;
  readonly subscribe: (listener: () => void) => () => void;
}

export function openSubmenuStore(): OpenSubmenuStore {
  let state: OpenSubmenu = { at: undefined, byKey: false };
  const listeners = new Set<() => void>();
  let resting: ReturnType<typeof setTimeout> | undefined;
  let hovered: number | undefined;
  const open = (at: number | undefined, byKey: boolean) => {
    if (state.at === at && state.byKey === byKey) {
      return;
    }
    state = { at, byKey };
    for (const listener of listeners) {
      listener();
    }
  };
  const stop = () => {
    clearTimeout(resting);
    resting = undefined;
  };
  const clear = () => {
    stop();
    hovered = undefined;
    open(undefined, false);
  };
  return {
    get: () => state,
    open,
    hover: (at) => {
      hovered = at;
      if (resting === undefined && state.at !== at) {
        open(at, false);
      }
    },
    scrolled: () => {
      stop();
      resting = setTimeout(() => {
        resting = undefined;
        open(hovered, false);
      }, scrollRest);
    },
    stop,
    clear,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useSubmenuOpen(
  store: OpenSubmenuStore,
  index: number,
): { readonly open: boolean; readonly byKey: boolean } {
  const isOpen = () => store.get().at === index;
  const isByKey = () => isOpen() && store.get().byKey;
  const open = useSyncExternalStore(store.subscribe, isOpen, isOpen);
  const byKey = useSyncExternalStore(store.subscribe, isByKey, isByKey);
  return { open, byKey };
}
