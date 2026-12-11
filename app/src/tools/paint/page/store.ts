import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { TabLife } from '../../../lib/page/tabLife';
import { strings } from '../../../lib/shared/strings';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { PaintedView, PaintToHost } from '../shared/protocol';
import {
  defaults,
  type Actions,
  type Source,
  type State,
  type TabEntry,
} from './state';
import { viewSchema, type TabView } from './tabView';

const emptyView: TabView = {};

function without<T>(
  map: ReadonlyMap<string, T>,
  tab: string,
): ReadonlyMap<string, T> {
  if (!map.has(tab)) {
    return map;
  }
  const next = new Map(map);
  next.delete(tab);
  return next;
}

function updateTab(
  tabs: ReadonlyMap<string, TabEntry>,
  tab: string,
  update: (existing: TabEntry) => TabEntry,
): ReadonlyMap<string, TabEntry> {
  const existing = tabs.get(tab) ?? {};
  const next = update(existing);
  return next === existing ? tabs : new Map(tabs).set(tab, next);
}

function paintingOf(
  message: Extract<Parameters<Actions['receive']>[0], { type: 'painting' }>,
): PaintedView {
  const { type: _type, ...painting } = message;
  return painting;
}

export function createPaintStore(
  post: (message: PaintToHost) => void,
  initial: Partial<Source> = {},
  views: ToolViews = noViews,
): StoreApi<State> {
  return createStore<State>()((set, get) => {
    const tabs = new TabLife(
      views,
      viewSchema,
      {
        viewOf: (tab) => {
          const entry = get().tabs.get(tab);
          const view = entry?.tabView ?? emptyView;
          const scale = entry?.imageZoom?.scale ?? view.scale;
          return {
            ...(view.scroll !== undefined && { scroll: view.scroll }),
            ...(scale !== undefined && { scale }),
            ...(view.focus !== undefined && { focus: view.focus }),
          };
        },
        restore: (tab, restored) => {
          set((state) => ({
            tabs: updateTab(state.tabs, tab, (existing) => ({
              ...existing,
              ...(restored.scale !== undefined && {
                imageZoom: { ...existing.imageZoom, scale: restored.scale },
              }),
              tabView: {
                scroll: restored.scroll,
                scale: restored.scale,
                focus: restored.focus,
              },
            })),
          }));
        },
        forget: (tab) => {
          set((state) => ({ tabs: without(state.tabs, tab) }));
        },
      },
      () => get().tab,
    );
    const actions: Actions = {
      receive: (message) => {
        const leaving = get().tab;
        switch (message.type) {
          case 'settings':
            set({ realSize: message.realSize });
            break;
          case 'show':
            tabs.showing(message.tab, leaving);
            set((state) => {
              const held = state.tabs.get(message.tab)?.keptPainting;
              const reusable =
                held !== undefined &&
                held.file === message.file &&
                held.unsaved === message.unsaved
                  ? held
                  : undefined;
              return {
                tab: message.tab,
                file: message.file,
                unsaved: message.unsaved === true,
                painting:
                  state.tab === message.tab &&
                  state.file === message.file &&
                  state.unsaved === (message.unsaved === true)
                    ? state.painting
                    : reusable,
              };
            });
            break;
          case 'painting': {
            const painting = paintingOf(message);
            set((state) => {
              const previous = state.tabs.get(painting.tab)?.keptPainting;
              const clearDimensions =
                previous?.version !== painting.version ||
                painting.error !== undefined;
              return {
                ...(state.tab === painting.tab && {
                  painting,
                  file: painting.file,
                  unsaved: painting.unsaved === true,
                }),
                tabs: updateTab(state.tabs, painting.tab, (existing) => {
                  const { dimensions: _was, ...rest } = existing;
                  return {
                    ...(clearDimensions ? rest : existing),
                    keptPainting: painting,
                  };
                }),
              };
            });
            break;
          }
          case 'hide':
            set({
              tab: undefined,
              file: undefined,
              unsaved: false,
              painting: undefined,
            });
            break;
          case 'closed':
            if (get().tab === message.tab) {
              set({
                tab: undefined,
                file: undefined,
                unsaved: false,
                painting: undefined,
              });
            }
            tabs.closed(message.tab);
            break;
        }
        if (message.type === 'show' || message.type === 'hide') {
          tabs.settled(leaving, get().tab);
        }
      },
      setRealSize: (realSize) => {
        set({ realSize });
        post({ type: 'setRealSize', realSize });
      },
      saveToFolder: () => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'saveToFolder', tab });
        }
      },
      copyImage: (png, targetTab) => {
        const tab = targetTab ?? get().tab;
        if (tab !== undefined) {
          post({
            type: 'copyImage',
            tab,
            ...(png !== undefined && { png }),
          });
        }
      },
      refresh: () => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'refresh', tab });
        }
      },
      keepDimensions: (tab, size) =>
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) =>
            existing.dimensions?.width === size.width &&
            existing.dimensions.height === size.height
              ? existing
              : { ...existing, dimensions: size },
          ),
        })),
      keepImageZoom: (tab, change) => {
        let scaleChanged = false;
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => {
            const next = { ...existing.imageZoom, ...change };
            if (
              existing.imageZoom?.scale === next.scale &&
              existing.imageZoom?.shown === next.shown &&
              (!('scale' in change) || existing.tabView?.scale === change.scale)
            ) {
              return existing;
            }
            scaleChanged = 'scale' in change;
            return {
              ...existing,
              imageZoom: next,
              ...('scale' in change && {
                tabView: { ...existing.tabView, scale: change.scale },
              }),
            };
          }),
        }));
        if (scaleChanged) {
          tabs.changed(tab);
        }
      },
      keptView: (tab) => get().tabs.get(tab)?.tabView ?? emptyView,
      keepView: (tab, change) => {
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            tabView: { ...existing.tabView, ...change },
          })),
        }));
        tabs.changed(tab);
      },
      keepTabs: () => tabs.flush(),
      releaseTab: (tab) => tabs.release(tab, get().tab),
    };
    return { ...defaults, ...initial, ...actions };
  });
}

export const PaintStore = createContext<StoreApi<State> | undefined>(undefined);

function usePaintStore(): StoreApi<State> {
  const store = useContext(PaintStore);
  if (store === undefined) {
    throw new Error(strings.errors.storeOutsideProvider('paint'));
  }
  return store;
}

export function usePaint<T>(select: (state: State) => T): T {
  return useStore(usePaintStore(), select);
}

export function usePaintActions(): Actions {
  return usePaintStore().getState();
}
