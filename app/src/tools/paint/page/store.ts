import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { TabLife } from '../../../lib/page/tabLife';
import { strings } from '../../../lib/shared/strings';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import { paintedImageUrl } from '../shared/images';
import type { PaintObject } from '../shared/objects';
import type { PaintedView, PaintToHost } from '../shared/protocol';
import { createHistory } from './history';
import { loadImageElement, renderSceneToBytes } from './render';
import {
  defaults,
  type Actions,
  type Source,
  type State,
  type TabEntry,
  type TabRenderer,
} from './state';
import {
  createPaintEditingActions,
  createPaintObjectId,
  currentTabObjects,
  currentTabRevision,
  emptyObjects,
  historyOf,
  isCurrentTabDirty,
} from './storeEditing';
import { viewSchema, type TabView } from './tabView';

export {
  createPaintObjectId,
  currentTabObjects,
  currentTabRevision,
  isCurrentTabDirty,
};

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
  const renderers = new Map<string, TabRenderer>();
  const editBases = new Map<string, readonly PaintObject[]>();

  return createStore<State>()((set, get) => {
    const syncTab = (
      tab: string,
      override?: {
        readonly objects: readonly PaintObject[];
        readonly revision: number;
      },
    ) => {
      const history = historyOf(get().tabs.get(tab));
      post({
        type: 'syncObjects',
        tab,
        objects: override?.objects ?? history.present.objects,
        revision: override?.revision ?? history.present.revision,
      });
    };

    const editing = createPaintEditingActions({
      set,
      get,
      updateTab,
      syncTab,
      onObjectCopied: (tab) => post({ type: 'objectCopied', tab }),
      onPrefsChanged: (prefs) => post({ type: 'setPrefs', prefs }),
      editBases,
    });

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
          editBases.delete(tab);
          renderers.delete(tab);
          set((state) => ({ tabs: without(state.tabs, tab) }));
        },
      },
      () => get().tab,
    );

    const actions: Actions = {
      ...editing.actions,
      receive: (message) => {
        const leaving = get().tab;
        switch (message.type) {
          case 'settings':
            set({ realSize: message.realSize });
            break;
          case 'prefs':
            set({
              tool: message.prefs.tool,
              pencil: message.prefs.pencil,
              text: message.prefs.text,
              rectangle: message.prefs.rectangle,
            });
            break;
          case 'show':
            if (leaving !== undefined && leaving !== message.tab) {
              editing.finishEditing(leaving);
            }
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
              const existing = state.tabs.get(painting.tab);
              const previous = existing?.keptPainting;
              const clearDimensions =
                previous?.version !== painting.version ||
                painting.error !== undefined;
              const incomingObjects = painting.objects ?? emptyObjects;
              const incomingRevision = painting.revision ?? 0;
              const incomingSavedRevision = painting.savedRevision ?? 0;
              const keepLocalHistory =
                painting.error === undefined &&
                existing?.history !== undefined &&
                previous?.version === painting.version &&
                existing.history.present.revision === incomingRevision;
              if (!keepLocalHistory && painting.error === undefined) {
                editBases.delete(painting.tab);
              }
              const nextHistory =
                painting.error !== undefined
                  ? existing?.history
                  : keepLocalHistory
                    ? existing.history
                    : createHistory(
                        incomingObjects,
                        incomingRevision,
                        incomingSavedRevision,
                      );
              return {
                ...(state.tab === painting.tab && {
                  painting,
                  file: painting.file,
                  unsaved: painting.unsaved === true,
                }),
                tabs: updateTab(state.tabs, painting.tab, (entry) => {
                  const { dimensions: _was, ...rest } = entry;
                  return {
                    ...(clearDimensions ? rest : entry),
                    keptPainting: painting,
                    ...(nextHistory !== undefined && { history: nextHistory }),
                    ...(painting.error === undefined && {
                      savedRevision: incomingSavedRevision,
                    }),
                    ...(!keepLocalHistory &&
                      painting.error === undefined && {
                        selectedId: undefined,
                        editingTextId: undefined,
                        draftDirty: false,
                      }),
                  };
                }),
              };
            });
            break;
          }
          case 'saved': {
            set((state) => {
              const existing = state.tabs.get(message.tab);
              const updatedPainting =
                existing?.keptPainting === undefined
                  ? undefined
                  : { ...existing.keptPainting, size: message.size };
              return {
                ...(state.tab === message.tab &&
                  state.painting !== undefined && {
                    painting: { ...state.painting, size: message.size },
                  }),
                tabs: updateTab(state.tabs, message.tab, (entry) => ({
                  ...entry,
                  savedRevision: message.savedRevision,
                  ...(updatedPainting !== undefined && {
                    keptPainting: updatedPainting,
                  }),
                })),
              };
            });
            break;
          }
          case 'requestRender': {
            const { tab, requestId, mimeType, version, objects } = message;
            const liveRenderer = renderers.get(tab);
            const run = async (): Promise<Uint8Array | undefined> => {
              if (liveRenderer !== undefined) {
                return liveRenderer(mimeType, objects);
              }
              const img = await loadImageElement(paintedImageUrl(tab, version));
              if (img === undefined) {
                return undefined;
              }
              return renderSceneToBytes(img, objects, mimeType, { tab });
            };
            void run().then(
              (bytes) => {
                post({
                  type: 'rendered',
                  tab,
                  requestId,
                  ...(bytes !== undefined && { bytes }),
                });
              },
              () => {
                post({ type: 'rendered', tab, requestId });
              },
            );
            break;
          }
          case 'pastedImage':
            editing.addPastedImage(
              message.tab,
              message.assetId,
              message.width,
              message.height,
              message.x,
              message.y,
            );
            break;
          case 'pasteObject':
            if (get().tab === message.tab) {
              get().pasteObject();
            }
            break;
          case 'hide':
            if (leaving !== undefined) {
              editing.finishEditing(leaving);
            }
            set({
              tab: undefined,
              file: undefined,
              unsaved: false,
              painting: undefined,
            });
            break;
          case 'closed':
            editBases.delete(message.tab);
            renderers.delete(message.tab);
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
      registerRenderer: (tab, renderer) => {
        renderers.set(tab, renderer);
        return () => {
          if (renderers.get(tab) === renderer) {
            renderers.delete(tab);
          }
        };
      },
      renderActive: async (mimeType) => {
        const { tab, painting } = get();
        if (tab === undefined) {
          return undefined;
        }
        editing.finishEditing(tab);
        const objects = currentTabObjects(get());
        const live = renderers.get(tab);
        if (live !== undefined) {
          return live(mimeType, objects);
        }
        if (painting?.version === undefined) {
          return undefined;
        }
        const img = await loadImageElement(
          paintedImageUrl(tab, painting.version),
        );
        return img === undefined
          ? undefined
          : renderSceneToBytes(img, objects, mimeType, { tab });
      },
      save: (bytes, revision, targetTab) => {
        const tab = targetTab ?? get().tab;
        if (tab !== undefined) {
          post({
            type: 'save',
            tab,
            ...(bytes !== undefined && { bytes }),
            ...(revision !== undefined && { revision }),
          });
        }
      },
      saveToFolder: (bytes, revision, targetTab) => {
        const tab = targetTab ?? get().tab;
        if (tab !== undefined) {
          post({
            type: 'saveToFolder',
            tab,
            ...(bytes !== undefined && { bytes }),
            ...(revision !== undefined && { revision }),
          });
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
      requestPaste: (x, y) => {
        const { tab, clipboardObject, tabs: tabMap } = get();
        if (tab === undefined || tabMap.get(tab)?.editingTextId !== undefined) {
          return;
        }
        post({
          type: 'paste',
          tab,
          hasObject: clipboardObject !== undefined,
          ...(clipboardObject?.type === 'image' && {
            assetId: clipboardObject.assetId,
          }),
          ...(x !== undefined && { x }),
          ...(y !== undefined && { y }),
        });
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
