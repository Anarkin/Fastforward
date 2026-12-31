import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { TabLife } from '../../../lib/page/tabLife';
import { paintImageType } from '../../../lib/shared/paintFiles';
import { strings } from '../../../lib/shared/strings';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import { hasEdits, paintCanvasSchema, resizeScene } from '../shared/canvas';
import { paintedImageUrl } from '../shared/images';
import { withinObjectLimits, type PaintObject } from '../shared/objects';
import type { PaintedView, PaintToHost } from '../shared/protocol';
import { breakMerge, commitScene, createHistory } from './history';
import { reordered } from './layerOrder';
import {
  loadImageElement,
  needsPngTranscode,
  renderSceneToBytes,
} from './render';
import {
  defaults,
  type Actions,
  type ObjectDrag,
  type Source,
  type State,
  type TabEntry,
  type TabRenderer,
} from './state';
import { createPaintEditingActions, createPaintObjectId } from './storeEditing';
import {
  currentTabArea,
  currentTabAssetKey,
  currentTabCanvasSize,
  currentTabObjects,
  currentTabRevision,
  currentTabScene,
  emptyObjects,
  historyOf,
  isCurrentTabDirty,
} from './storeSelectors';
import { viewSchema, type TabView } from './tabView';

export {
  createPaintObjectId,
  currentTabArea,
  currentTabAssetKey,
  currentTabCanvasSize,
  currentTabObjects,
  currentTabScene,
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

function targetMimeType(file: string | undefined, unsaved: boolean): string {
  if (unsaved || file === undefined) {
    return 'image/png';
  }
  return paintImageType(file) ?? 'image/png';
}

export function createPaintStore(
  post: (message: PaintToHost) => void,
  initial: Partial<Source> = {},
  views: ToolViews = noViews,
): StoreApi<State> {
  const renderers = new Map<string, TabRenderer>();
  const editBases = new Map<string, readonly PaintObject[]>();
  const drags = new Map<string, ObjectDrag>();
  const maxSyncedRevisions = new Map<string, number>();
  let nextGeneration = 0;
  const sessionGenerations = new Map<string, number>();
  const saveGenerations = new Map<string, number>();
  let copyGeneration = 0;
  const bumpSession = (tab: string): number => {
    const next = ++nextGeneration;
    sessionGenerations.set(tab, next);
    return next;
  };
  const bumpSave = (tab: string): number => {
    const next = ++nextGeneration;
    saveGenerations.set(tab, next);
    return next;
  };
  const bumpCopy = (): number => ++copyGeneration;

  return createStore<State>()((set, get) => {
    const syncTab = (
      tab: string,
      override?: {
        readonly objects: readonly PaintObject[];
        readonly revision: number;
      },
    ) => {
      const { objects, canvas, revision } = historyOf(
        get().tabs.get(tab),
      ).present;
      const sentRevision = override?.revision ?? revision;
      maxSyncedRevisions.set(
        tab,
        Math.max(maxSyncedRevisions.get(tab) ?? 0, sentRevision),
      );
      post({
        type: 'syncObjects',
        tab,
        objects: override?.objects ?? objects,
        ...(canvas !== undefined && { canvas }),
        revision: sentRevision,
      });
    };

    const editing = createPaintEditingActions({
      set,
      get,
      updateTab,
      syncTab,
      onObjectCopied: (tab) => {
        bumpCopy();
        post({ type: 'objectCopied', tab });
      },
      onPrefsChanged: (prefs) => post({ type: 'setPrefs', prefs }),
      onLimitReached: (tab) => post({ type: 'limitReached', tab }),
      editBases,
      endDrag: (tab) => drags.get(tab)?.end(),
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
          drags.delete(tab);
          renderers.delete(tab);
          maxSyncedRevisions.delete(tab);
          sessionGenerations.delete(tab);
          saveGenerations.delete(tab);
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
              text: message.prefs.text,
              pencil: message.prefs.pencil,
              rectangle: message.prefs.rectangle,
              fill: message.prefs.fill,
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
                unsized: message.unsized === true,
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
              const sameVersion =
                painting.error === undefined &&
                existing?.history !== undefined &&
                previous?.version === painting.version;
              const maxKnownRevision = Math.max(
                existing?.history === undefined
                  ? -1
                  : existing.history.nextRevision - 1,
                maxSyncedRevisions.get(painting.tab) ?? -1,
              );
              const matchesDraft =
                existing?.editingTextId !== undefined &&
                incomingRevision === existing.history?.nextRevision;
              const keepLocalHistory =
                painting.reset !== true &&
                sameVersion &&
                (incomingRevision <= maxKnownRevision || matchesDraft);
              if (!keepLocalHistory) {
                bumpSession(painting.tab);
                if (painting.error === undefined) {
                  editBases.delete(painting.tab);
                  drags.delete(painting.tab);
                  maxSyncedRevisions.delete(painting.tab);
                }
              }
              const savedAdvanced =
                keepLocalHistory &&
                ((existing.savedRevision ?? 0) !== incomingSavedRevision ||
                  (previous?.unsaved === true && painting.unsaved !== true));
              const nextHistory =
                painting.error !== undefined
                  ? existing?.history
                  : keepLocalHistory
                    ? savedAdvanced
                      ? breakMerge(existing.history)
                      : existing.history
                    : createHistory(
                        incomingObjects,
                        incomingRevision,
                        incomingSavedRevision,
                        painting.canvas,
                      );
              return {
                ...(state.tab === painting.tab && {
                  painting,
                  file: painting.file,
                  unsaved: painting.unsaved === true,
                  unsized: false,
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
                  ...(entry.history !== undefined && {
                    history: breakMerge(entry.history),
                  }),
                  ...(updatedPainting !== undefined && {
                    keptPainting: updatedPainting,
                  }),
                })),
              };
            });
            break;
          }
          case 'requestRender': {
            const { tab, requestId, mimeType, version, objects, canvas } =
              message;
            const scene = { objects, ...(canvas !== undefined && { canvas }) };
            const liveRenderer = renderers.get(tab);
            const run = async (): Promise<Uint8Array | undefined> => {
              if (liveRenderer !== undefined) {
                return liveRenderer(mimeType, scene);
              }
              const img = await loadImageElement(paintedImageUrl(tab, version));
              if (img === undefined) {
                return undefined;
              }
              return renderSceneToBytes(img, scene, mimeType, { tab });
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
          case 'askChangedOnDisk':
            set((state) => ({
              tabs: updateTab(state.tabs, message.tab, (entry) => ({
                ...entry,
                askingChanged: true,
              })),
            }));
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
            drags.delete(message.tab);
            renderers.delete(message.tab);
            maxSyncedRevisions.delete(message.tab);
            sessionGenerations.delete(message.tab);
            saveGenerations.delete(message.tab);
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
        const scene = currentTabScene(get());
        try {
          const live = renderers.get(tab);
          if (live !== undefined) {
            return await live(mimeType, scene);
          }
          if (painting?.version === undefined) {
            return undefined;
          }
          const img = await loadImageElement(
            paintedImageUrl(tab, painting.version),
          );
          return img === undefined
            ? undefined
            : await renderSceneToBytes(img, scene, mimeType, { tab });
        } catch {
          return undefined;
        }
      },
      dragObject: (tab, id) => {
        editing.finishEditing(tab);
        const base = historyOf(get().tabs.get(tab)).present.objects;
        let latest: readonly PaintObject[] | undefined;
        const drag: ObjectDrag = {
          move: (next) => {
            if (drags.get(tab) === drag) {
              latest = base.map((each) => (each.id === id ? next : each));
              get().updateObjectLive(id, () => next, tab);
            }
          },
          end: () => {
            if (drags.get(tab) === drag) {
              drags.delete(tab);
              if (latest !== undefined) {
                get().commitFromBase(base, latest, { selectedId: id, tab });
              }
            }
          },
        };
        drags.set(tab, drag);
        return drag;
      },
      placeObject: (id, index) => {
        const { tab } = get();
        if (tab !== undefined) {
          editing.finishEditing(tab);
          editing.commitMutation(
            tab,
            (objects) => reordered(objects, id, index),
            { selectedId: id },
          );
        }
      },
      deleteObject: (id) => {
        const { tab } = get();
        if (tab === undefined) {
          return;
        }
        editing.finishEditing(tab);
        const selectedId = get().tabs.get(tab)?.selectedId;
        editing.commitMutation(
          tab,
          (objects) => {
            const kept = objects.filter((each) => each.id !== id);
            return kept.length === objects.length ? objects : kept;
          },
          { selectedId: selectedId === id ? undefined : selectedId },
        );
      },
      resizeCanvas: (tab, area, background) => {
        editing.finishEditing(tab);
        const entry = get().tabs.get(tab);
        if (entry?.dimensions === undefined) {
          return;
        }
        const history = historyOf(entry);
        const scene = resizeScene(
          history.present,
          entry.dimensions,
          area,
          background,
        );
        if (scene === history.present) {
          return;
        }
        if (
          (scene.canvas !== undefined &&
            paintCanvasSchema.decode(scene.canvas) === undefined) ||
          !withinObjectLimits(scene.objects)
        ) {
          post({ type: 'limitReached', tab });
          return;
        }
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (existing) => ({
            ...existing,
            history: commitScene(history, scene, existing.selectedId),
          })),
        }));
        syncTab(tab);
      },
      save: (bytes, revision, targetTab, overwrite) => {
        const tab = targetTab ?? get().tab;
        if (tab !== undefined) {
          bumpSave(tab);
          post({
            type: 'save',
            tab,
            ...(bytes !== undefined && { bytes }),
            ...(revision !== undefined && { revision }),
            ...(overwrite === true && { overwrite }),
          });
        }
      },
      saveActive: (overwrite = false) => {
        get().endEditText();
        const state = get();
        const targetTab = state.tab;
        if (targetTab === undefined || !isCurrentTabDirty(state)) {
          return;
        }
        const revision = currentTabRevision(state);
        if (!hasEdits(currentTabScene(state))) {
          state.save(undefined, revision, targetTab, overwrite);
          return;
        }
        const saveGen = bumpSave(targetTab);
        const sessionGen = sessionGenerations.get(targetTab);
        void state
          .renderActive(targetMimeType(state.file, state.unsaved))
          .then((bytes) => {
            if (
              saveGenerations.get(targetTab) === saveGen &&
              sessionGenerations.get(targetTab) === sessionGen
            ) {
              post({
                type: 'save',
                tab: targetTab,
                ...(bytes !== undefined && { bytes }),
                revision,
                ...(overwrite && { overwrite }),
              });
            }
          });
      },
      answerChanged: (tab) =>
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (entry) => ({
            ...entry,
            askingChanged: false,
          })),
        })),
      readAgain: (tab) => {
        bumpSession(tab);
        post({ type: 'readAgain', tab });
      },
      saveToFolder: (bytes, revision, targetTab) => {
        const tab = targetTab ?? get().tab;
        if (tab !== undefined) {
          bumpSave(tab);
          post({
            type: 'saveToFolder',
            tab,
            ...(bytes !== undefined && { bytes }),
            ...(revision !== undefined && { revision }),
          });
        }
      },
      saveActiveToFolder: () => {
        get().endEditText();
        const state = get();
        const targetTab = state.tab;
        if (targetTab === undefined) {
          return;
        }
        const revision = currentTabRevision(state);
        if (!hasEdits(currentTabScene(state))) {
          state.saveToFolder(undefined, revision, targetTab);
          return;
        }
        const saveGen = bumpSave(targetTab);
        const sessionGen = sessionGenerations.get(targetTab);
        void state
          .renderActive(targetMimeType(state.file, state.unsaved))
          .then((bytes) => {
            if (
              saveGenerations.get(targetTab) === saveGen &&
              sessionGenerations.get(targetTab) === sessionGen
            ) {
              post({
                type: 'saveToFolder',
                tab: targetTab,
                ...(bytes !== undefined && { bytes }),
                revision,
              });
            }
          });
      },
      copyImage: (png, targetTab) => {
        const tab = targetTab ?? get().tab;
        if (tab !== undefined) {
          bumpCopy();
          post({
            type: 'copyImage',
            tab,
            ...(png !== undefined && { png }),
          });
        }
      },
      copyActiveImage: () => {
        const state = get();
        if (state.copySelectedObject()) {
          return;
        }
        const targetTab = state.tab;
        if (targetTab === undefined) {
          return;
        }
        if (
          !hasEdits(currentTabScene(state)) &&
          !needsPngTranscode(state.file, state.unsaved)
        ) {
          state.copyImage(undefined, targetTab);
          return;
        }
        const copyGen = bumpCopy();
        const sessionGen = sessionGenerations.get(targetTab);
        void state.renderActive('image/png').then((png) => {
          if (
            copyGeneration !== copyGen ||
            !get().tabs.has(targetTab) ||
            sessionGenerations.get(targetTab) !== sessionGen
          ) {
            return;
          }
          post({
            type: 'copyImage',
            tab: targetTab,
            ...(png !== undefined && { png }),
          });
        });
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
          bumpSession(tab);
          post({ type: 'refresh', tab });
        }
      },
      sizeBlank: ({ width, height }) => {
        const { tab, unsized } = get();
        if (tab !== undefined && unsized) {
          post({ type: 'sizeBlank', tab, width, height });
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
      releaseTab: (tab) => {
        editing.finishEditing(tab);
        return tabs.release(tab, get().tab);
      },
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
