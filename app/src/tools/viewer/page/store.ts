import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { strings } from '../../../lib/shared/strings';
import { TabLife } from '../../../lib/page/tabLife';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { ViewerToHost } from '../shared/protocol';
import { viewerActions } from './actions';
import { noSearch } from '../../../lib/shared/searchOptions';
import {
  cachesOf,
  maxCachedViewers,
  noKeptViewer,
  withoutCaches,
} from './tabParts';
import { viewerViewSchema } from './tabView';
import {
  choicesOf,
  viewerDefaults,
  type ViewerActions,
  type ViewerChoices,
  type ViewerSource,
  type ViewerState,
  type ViewerTab,
} from './state';
import { isViewerStream, sameViewing, viewingOf } from './viewing';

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
  tabs: ReadonlyMap<string, ViewerTab>,
  tab: string,
  update: (existing: ViewerTab) => ViewerTab,
): ReadonlyMap<string, ViewerTab> {
  const existing = tabs.get(tab) ?? {};
  const next = update(existing);
  return next === existing ? tabs : new Map(tabs).set(tab, next);
}

export function createViewerStore(
  post: (message: ViewerToHost) => void,
  initial: Partial<ViewerSource> = {},
  views: ToolViews = noViews,
): StoreApi<ViewerState> {
  return createStore<ViewerState>()((set, get) => {
    const viewer = viewerActions(post);
    const cachedTabs = new Set<string>(
      [...(initial.tabs ?? [])].flatMap(([tab, entry]) =>
        entry.cache !== undefined ? [tab] : [],
      ),
    );
    const tabs = new TabLife(
      views,
      viewerViewSchema,
      {
        viewOf: (tab) => {
          const entry = get().tabs.get(tab);
          const view = entry?.tabView ?? noKeptViewer;
          const place = entry?.place;
          const picked = entry?.choices;
          const encodedChoices =
            picked === undefined
              ? undefined
              : {
                  ...(picked.mode !== undefined && { mode: picked.mode }),
                  ...(picked.encoding !== undefined && {
                    encoding: picked.encoding,
                  }),
                  ...(picked.language !== undefined && {
                    language: picked.language,
                  }),
                };
          return {
            ...(place !== undefined && { place }),
            finding: view.finding,
            search: view.search,
            current: view.current,
            ...(view.focus !== undefined && { focus: view.focus }),
            ...(view.sideways !== undefined && { sideways: view.sideways }),
            ...(view.preview !== undefined && { preview: view.preview }),
            ...(view.pdfFind !== undefined && { pdfFind: view.pdfFind }),
            ...(view.markdownFind !== undefined && {
              markdownFind: view.markdownFind,
            }),
            ...(view.selected !== undefined && {
              selected: {
                body: view.selected.body,
                ...(view.selected.version !== undefined && {
                  version: view.selected.version,
                }),
                anchor: view.selected.anchor,
                focus: view.selected.focus,
                text: view.selected.text,
              },
            }),
            ...(encodedChoices !== undefined && { choices: encodedChoices }),
          };
        },
        restore: (tab, { choices, place, ...view }) => {
          set((state) => ({
            tabs: updateTab(state.tabs, tab, (existing) => {
              const {
                choices: _choices,
                place: _place,
                cache,
                ...rest
              } = existing;
              return {
                ...rest,
                ...(cache !== undefined && { cache: {} }),
                ...(choices !== undefined && { choices }),
                ...(place !== undefined && { place }),
                tabView: {
                  finding: view.finding ?? false,
                  search: view.search ?? noSearch,
                  current: view.current ?? 0,
                  focus: view.focus,
                  sideways: view.sideways,
                  preview: view.preview,
                  pdfFind: view.pdfFind,
                  markdownFind: view.markdownFind,
                  selected: view.selected,
                },
              };
            }),
          }));
        },
        forget: (tab) => {
          cachedTabs.delete(tab);
          set((state) => ({ tabs: without(state.tabs, tab) }));
        },
      },
      () => get().tab,
    );
    const changed = (tab: string) => tabs.changed(tab);
    const actions: ViewerActions = {
      ...viewer.actions,
      receive: (message) => {
        if (isViewerStream(message)) {
          viewer.heard(message);
          return;
        }
        const leaving = get().tab;
        switch (message.type) {
          case 'show': {
            tabs.showing(message.tab, leaving);
            viewer.awaitViewing(message.tab);
            cachedTabs.delete(message.tab);
            cachedTabs.add(message.tab);
            const evicted: string[] = [];
            for (const oldest of cachedTabs) {
              if (cachedTabs.size <= maxCachedViewers) {
                break;
              }
              cachedTabs.delete(oldest);
              evicted.push(oldest);
            }
            set((state) => {
              const existing = state.tabs.get(message.tab) ?? {};
              let nextTabs = state.tabs;
              const targetChanged =
                existing.keptFile !== undefined &&
                (existing.keptFile !== message.file ||
                  existing.keptVersion !== message.version);
              const targetRecorded =
                existing.keptFile === message.file &&
                existing.keptVersion === message.version;
              const searchChanged = existing.suggestedSearch !== message.search;
              if (
                existing.cache === undefined ||
                evicted.length > 0 ||
                searchChanged ||
                !targetRecorded
              ) {
                const updated = new Map(state.tabs);
                if (
                  existing.cache === undefined ||
                  searchChanged ||
                  !targetRecorded
                ) {
                  const {
                    suggestedSearch: _wasSearch,
                    keptViewed: _wasViewed,
                    imageDimensions: _wasDimensions,
                    imageZoom: _wasZoom,
                    ...kept
                  } = existing;
                  const base = targetChanged
                    ? kept
                    : (() => {
                        const { suggestedSearch: _was, ...rest } = existing;
                        return rest;
                      })();
                  updated.set(message.tab, {
                    ...base,
                    keptFile: message.file,
                    keptVersion: message.version,
                    ...((existing.cache === undefined || targetChanged) && {
                      cache: {},
                    }),
                    ...(message.search !== undefined && {
                      suggestedSearch: message.search,
                    }),
                  });
                }
                for (const oldest of evicted) {
                  const held = updated.get(oldest);
                  if (held?.cache !== undefined) {
                    const { cache: _was, ...rest } = held;
                    updated.set(oldest, rest);
                  }
                }
                nextTabs = updated;
              }
              return {
                tab: message.tab,
                file: message.file,
                version: message.version,
                tabs: nextTabs,
                viewed:
                  state.tab !== message.tab
                    ? nextTabs.get(message.tab)?.keptViewed
                    : state.file === message.file &&
                        state.version === message.version
                      ? state.viewed
                      : undefined,
              };
            });
            const { at, encoding } = message;
            if (at !== undefined) {
              set((state) => ({
                tabs: updateTab(state.tabs, message.tab, (existing) => ({
                  ...existing,
                  place: at,
                  ...(encoding !== undefined && {
                    choices: { ...existing.choices, encoding },
                  }),
                })),
              }));
              changed(message.tab);
            }
            break;
          }
          case 'hide':
            viewer.awaitViewing(undefined);
            set({
              tab: undefined,
              file: undefined,
              version: undefined,
              viewed: undefined,
            });
            break;
          case 'closed':
            if (get().tab === message.tab) {
              set({
                tab: undefined,
                file: undefined,
                version: undefined,
                viewed: undefined,
              });
            }
            tabs.closed(message.tab);
            break;
          case 'versions': {
            set((state) => ({
              tabs: updateTab(state.tabs, message.tab, (existing) => {
                if (message.versions.length === 0) {
                  if (existing.versions === undefined) {
                    return existing;
                  }
                  const { versions: _was, ...rest } = existing;
                  return rest;
                }
                return {
                  ...existing,
                  versions: {
                    versions: message.versions,
                    staged: message.staged,
                    changed: message.changed,
                    onDisk: message.onDisk,
                  },
                };
              }),
            }));
            break;
          }
          case 'tabSize':
            set((state) => ({
              tabs: updateTab(state.tabs, message.tab, (existing) => ({
                ...existing,
                fileTabSize: message.tabSize,
              })),
            }));
            break;
          case 'viewing': {
            const viewed = viewingOf(message);
            if (!sameViewing(get().viewed, viewed)) {
              set((state) => ({
                viewed,
                tabs: updateTab(state.tabs, viewed.tab, (existing) => {
                  const clearDimensions =
                    existing.keptViewed?.version !== viewed.version ||
                    viewed.error !== undefined;
                  const { imageDimensions: _was, ...rest } = existing;
                  return {
                    ...(clearDimensions ? rest : existing),
                    keptViewed: viewed,
                  };
                }),
              }));
            }
            viewer.viewingCame(message.tab);
            break;
          }
        }
        if (message.type === 'show' || message.type === 'hide') {
          tabs.settled(leaving, get().tab);
        }
      },
      choose: (choices: Partial<ViewerChoices>) => {
        const { tab } = get();
        if (tab === undefined) {
          return;
        }
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            choices: { ...choicesOf(state), ...choices },
          })),
        }));
        changed(tab);
      },
      editTabSizeSource: () => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'editTabSizeSource', tab });
        }
      },
      chooseVersion: (rev) => {
        const { tab } = get();
        if (tab !== undefined) {
          post({
            type: 'chooseVersion',
            tab,
            ...(rev !== undefined && { rev }),
          });
        }
      },
      selectAll: () => set((state) => ({ allAsked: state.allAsked + 1 })),
      copyWhole: (as, encoding) => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'copyWhole', tab, as, encoding });
        }
      },
      compareVersions: () => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'compareVersions', tab });
        }
      },
      refresh: () => {
        const { tab } = get();
        if (tab !== undefined) {
          post({ type: 'refresh', tab });
        }
      },
      editViewed: (tab, at, encoding) =>
        post({
          type: 'editViewed',
          tab,
          at,
          ...(encoding !== undefined && { encoding }),
        }),
      keepPdfZoom: (tab, zoom) =>
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            pdfZoom: zoom,
          })),
        })),
      keepImageZoom: (tab, change) =>
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => {
            const next = { ...existing.imageZoom, ...change };
            return existing.imageZoom?.scale === next.scale &&
              existing.imageZoom?.shown === next.shown
              ? existing
              : { ...existing, imageZoom: next };
          }),
        })),
      keepImageDimensions: (tab, size) =>
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) =>
            existing.imageDimensions?.width === size.width &&
            existing.imageDimensions.height === size.height
              ? existing
              : { ...existing, imageDimensions: size },
          ),
        })),
      placeOf: (tab) => get().tabs.get(tab)?.place ?? 0,
      keepPlace: (tab, byte) => {
        if (get().tabs.get(tab)?.place !== byte) {
          set((state) => ({
            tabs: updateTab(state.tabs, tab, (existing) => ({
              ...existing,
              place: byte,
            })),
          }));
        }
        changed(tab);
      },
      keptViewer: (tab) => {
        const entry = get().tabs.get(tab);
        return {
          ...noKeptViewer,
          ...entry?.tabView,
          ...entry?.cache,
        };
      },
      keepViewer: (tab, change) => {
        const view = withoutCaches(change);
        const cached = cachesOf(change);
        const hasView = Object.keys(view).length > 0;
        const hasCached = Object.keys(cached).length > 0;
        if (hasView || hasCached) {
          set((state) => ({
            tabs: updateTab(state.tabs, tab, (existing) => {
              const nextView = hasView
                ? { ...noKeptViewer, ...existing.tabView, ...view }
                : existing.tabView;
              const nextCache =
                hasCached && existing.cache !== undefined
                  ? { ...existing.cache, ...cached }
                  : existing.cache;
              if (
                nextView === existing.tabView &&
                nextCache === existing.cache
              ) {
                return existing;
              }
              return {
                ...existing,
                ...(nextView !== undefined && { tabView: nextView }),
                ...(nextCache !== undefined && { cache: nextCache }),
              };
            }),
          }));
        }
        if (hasView) {
          changed(tab);
        }
      },
      consumeSuggestedSearch: (tab) => {
        const suggested = get().tabs.get(tab)?.suggestedSearch;
        if (suggested !== undefined) {
          set((state) => ({
            tabs: updateTab(state.tabs, tab, (existing) => {
              if (existing.suggestedSearch === undefined) {
                return existing;
              }
              const { suggestedSearch: _was, ...rest } = existing;
              return rest;
            }),
          }));
        }
        return suggested;
      },
      keepTabs: () => {
        viewer.actions.flushPdfPlace();
        tabs.flush();
      },
      releaseTab: (tab) => {
        viewer.actions.flushPdfPlace();
        return tabs.release(tab, get().tab);
      },
      aimAt: (document, anchor) =>
        set((state) => ({
          anchors: new Map(state.anchors).set(documentKey(document), anchor),
        })),
      anchored: (document) =>
        set((state) => ({
          anchors: without(state.anchors, documentKey(document)),
        })),
    };
    return { ...viewerDefaults, ...initial, ...actions };
  });
}

export const documentKey = (document: string): string =>
  document.replaceAll('\\', '/');

export const ViewerStore = createContext<StoreApi<ViewerState> | undefined>(
  undefined,
);

function useViewerStore(): StoreApi<ViewerState> {
  const store = useContext(ViewerStore);
  if (store === undefined) {
    throw new Error(strings.errors.storeOutsideProvider('viewer'));
  }
  return store;
}

export function useViewer<T>(select: (state: ViewerState) => T): T {
  return useStore(useViewerStore(), select);
}

export function useViewerActions(): ViewerActions {
  return useViewerStore().getState();
}
