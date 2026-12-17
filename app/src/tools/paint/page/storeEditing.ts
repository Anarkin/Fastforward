import {
  duplicateObject,
  moveObject,
  samePaintBox,
  withinObjectLimits,
  type BoxObject,
  type PaintObject,
} from '../shared/objects';
import {
  paintPrefsSchema,
  samePaintPrefs,
  type PaintPrefs,
} from '../shared/prefs';
import {
  commitHistory,
  redoHistory,
  replacePresent,
  undoHistory,
  type HistoryState,
} from './history';
import { fitBoxSize } from './render';
import { prefsOf, type Actions, type State, type TabEntry } from './state';
import { canvasSizeOf, historyOf } from './storeSelectors';
import {
  stateForColor,
  stateForFont,
  stateForFontSizeEm,
  stateForStrokeWidth,
} from './storePrefs';

const pasteOffsetPx = 16;

let nextObjectCounter = 1;

export function createPaintObjectId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return `obj-${globalThis.crypto.randomUUID()}`;
  }
  return `obj-${nextObjectCounter++}`;
}

function resizeBoxForText(box: BoxObject): BoxObject {
  if (box.borderWidth > 0 && box.text.length === 0) {
    return box;
  }
  const sized = fitBoxSize(box);
  if (sized.width === box.width && sized.height === box.height) {
    return box;
  }
  return { ...box, width: sized.width, height: sized.height };
}

function mapObjectById(
  objects: readonly PaintObject[],
  id: string,
  update: (object: PaintObject) => PaintObject,
): readonly PaintObject[] {
  let modified = false;
  const next = objects.map((each) => {
    if (each.id !== id) {
      return each;
    }
    const updated = update(each);
    if (updated !== each) {
      modified = true;
    }
    return updated;
  });
  return modified ? next : objects;
}

function finalizeEditingInEntry(
  entry: TabEntry,
  baseBeforeEdit: readonly PaintObject[] | undefined,
): { readonly entry: TabEntry; readonly changed: boolean } {
  const editingId = entry.editingTextId;
  if (editingId === undefined) {
    return { entry, changed: false };
  }
  const history = historyOf(entry);
  const current = history.present.objects;
  const target = current.find(
    (each): each is BoxObject => each.type === 'box' && each.id === editingId,
  );
  if (target === undefined) {
    return {
      entry: { ...entry, editingTextId: undefined, draftDirty: false },
      changed: false,
    };
  }
  const isEmptyBorderless =
    target.borderWidth === 0 && target.text.trim().length === 0;
  const finalized = isEmptyBorderless
    ? current.filter((each) => each.id !== editingId)
    : current;
  const base = baseBeforeEdit ?? current;
  const baseTarget = base.find((each) => each.id === editingId);
  if (isEmptyBorderless && baseTarget === undefined) {
    return {
      entry: {
        ...entry,
        history: replacePresent(history, base),
        selectedId: undefined,
        editingTextId: undefined,
        draftDirty: false,
      },
      changed: false,
    };
  }
  const sameAsBase =
    finalized.length === base.length &&
    finalized.every((each, i) => samePaintBox(each, base[i]));
  if (sameAsBase) {
    return {
      entry: {
        ...entry,
        history: replacePresent(history, base),
        editingTextId: undefined,
        draftDirty: false,
      },
      changed: false,
    };
  }
  const nextSelected = isEmptyBorderless ? undefined : editingId;
  return {
    entry: {
      ...entry,
      history: commitHistory(
        replacePresent(history, base),
        finalized,
        nextSelected,
      ),
      selectedId: nextSelected,
      editingTextId: undefined,
      draftDirty: false,
    },
    changed: true,
  };
}

export type PaintEditActions = Pick<
  Actions,
  | 'setTool'
  | 'setColor'
  | 'setStrokeWidth'
  | 'setFont'
  | 'setFontSizeEm'
  | 'selectObject'
  | 'beginEditText'
  | 'endEditText'
  | 'addObject'
  | 'updateObjectLive'
  | 'commitFromBase'
  | 'commitObjectChange'
  | 'updateEditingText'
  | 'deleteSelected'
  | 'copySelectedObject'
  | 'pasteObject'
  | 'nudgeSelected'
  | 'undo'
  | 'redo'
>;

export function createPaintEditingActions({
  set,
  get,
  updateTab,
  syncTab,
  onObjectCopied,
  onPrefsChanged,
  onLimitReached,
  editBases,
  endDrag,
}: {
  readonly set: (
    partial: Partial<State> | ((state: State) => Partial<State> | State),
  ) => void;
  readonly get: () => State;
  readonly updateTab: (
    tabs: ReadonlyMap<string, TabEntry>,
    tab: string,
    update: (existing: TabEntry) => TabEntry,
  ) => ReadonlyMap<string, TabEntry>;
  readonly syncTab: (
    tab: string,
    override?: {
      readonly objects: readonly PaintObject[];
      readonly revision: number;
    },
  ) => void;
  readonly onObjectCopied: (tab: string) => void;
  readonly onPrefsChanged: (prefs: PaintPrefs) => void;
  readonly onLimitReached: (tab: string) => void;
  readonly editBases: Map<string, readonly PaintObject[]>;
  readonly endDrag: (tab: string) => void;
}): {
  readonly finishEditing: (tab: string) => void;
  readonly commitMutation: (
    tab: string,
    mutate: (objects: readonly PaintObject[]) => readonly PaintObject[],
    selection?: {
      readonly selectedId?: string | undefined;
      readonly editingTextId?: string | undefined;
    },
    merges?: string,
  ) => boolean;
  readonly addPastedImage: (
    tab: string,
    assetId: string,
    width: number,
    height: number,
    x?: number,
    y?: number,
  ) => void;
  readonly actions: PaintEditActions;
} {
  const syncEditingDraft = (tab: string) => {
    const entry = get().tabs.get(tab);
    const editingId = entry?.editingTextId;
    if (entry === undefined || editingId === undefined) {
      return;
    }
    const history = historyOf(entry);
    const current = history.present.objects;
    const base = editBases.get(tab) ?? current;
    const target = current.find(
      (each): each is BoxObject => each.type === 'box' && each.id === editingId,
    );
    const isEmptyBorderless =
      target !== undefined &&
      target.borderWidth === 0 &&
      target.text.trim().length === 0;
    const baseTarget = base.find((each) => each.id === editingId);
    const effective =
      isEmptyBorderless && baseTarget === undefined
        ? base
        : isEmptyBorderless
          ? current.filter((each) => each.id !== editingId)
          : current;
    const sameAsBase =
      effective.length === base.length &&
      effective.every((each, index) => samePaintBox(each, base[index]));
    const nextDraftDirty = !sameAsBase;
    if (entry.draftDirty !== nextDraftDirty) {
      set((state) => ({
        tabs: updateTab(state.tabs, tab, (existing) => ({
          ...existing,
          draftDirty: nextDraftDirty,
        })),
      }));
    }
    if (sameAsBase) {
      syncTab(tab, { objects: base, revision: history.present.revision });
    } else {
      syncTab(tab, { objects: effective, revision: history.nextRevision });
    }
  };

  const finishEditing = (tab: string) => {
    endDrag(tab);
    const base = editBases.get(tab);
    editBases.delete(tab);
    let hadDraft = false;
    let didChange = false;
    set((state) => {
      const existing = state.tabs.get(tab);
      if (existing?.editingTextId === undefined) {
        return state;
      }
      hadDraft = existing.draftDirty === true;
      const result = finalizeEditingInEntry(existing, base);
      didChange = result.changed;
      return { tabs: new Map(state.tabs).set(tab, result.entry) };
    });
    if (didChange || hadDraft) {
      syncTab(tab);
    }
  };

  const commitMutation = (
    tab: string,
    mutate: (objects: readonly PaintObject[]) => readonly PaintObject[],
    selection?: {
      readonly selectedId?: string | undefined;
      readonly editingTextId?: string | undefined;
    },
    merges?: string,
  ): boolean => {
    endDrag(tab);
    let changed = false;
    let refused = false;
    set((state) => {
      const existing = state.tabs.get(tab) ?? {};
      const history = historyOf(existing);
      const nextObjects = mutate(history.present.objects);
      if (nextObjects === history.present.objects) {
        return state;
      }
      if (!withinObjectLimits(nextObjects)) {
        refused = true;
        return state;
      }
      changed = true;
      const nextSelected =
        selection !== undefined ? selection.selectedId : existing.selectedId;
      return {
        tabs: new Map(state.tabs).set(tab, {
          ...existing,
          history: commitHistory(history, nextObjects, nextSelected, merges),
          ...(selection !== undefined && {
            selectedId: selection.selectedId,
            editingTextId: selection.editingTextId,
          }),
        }),
      };
    });
    if (changed) {
      syncTab(tab);
    }
    if (refused) {
      onLimitReached(tab);
    }
    return changed;
  };

  const applyToSelected = (updateOne: (object: PaintObject) => PaintObject) => {
    const { tab, tabs } = get();
    if (tab === undefined) {
      return;
    }
    const entry = tabs.get(tab);
    const targetId = entry?.editingTextId ?? entry?.selectedId;
    if (targetId === undefined) {
      return;
    }
    if (entry?.editingTextId === targetId) {
      get().updateObjectLive(targetId, updateOne, tab);
      syncEditingDraft(tab);
      return;
    }
    commitMutation(tab, (objects) =>
      mapObjectById(objects, targetId, updateOne),
    );
  };

  const stepHistory = (
    step: (history: HistoryState) => HistoryState,
  ): boolean => {
    const { tab } = get();
    if (tab === undefined) {
      return false;
    }
    finishEditing(tab);
    const entry = get().tabs.get(tab);
    const history = historyOf(entry);
    const next = step(history);
    if (next === history) {
      return false;
    }
    const candidateId = next.present.selectedId ?? entry?.selectedId;
    const stillExists =
      candidateId !== undefined &&
      next.present.objects.some((each) => each.id === candidateId);
    set((state) => ({
      tabs: updateTab(state.tabs, tab, (current) => ({
        ...current,
        history: next,
        selectedId: stillExists ? candidateId : undefined,
        editingTextId: undefined,
      })),
    }));
    syncTab(tab);
    return true;
  };

  const postPrefsIfChanged = (before: PaintPrefs) => {
    const after = prefsOf(get());
    if (
      !samePaintPrefs(before, after) &&
      paintPrefsSchema.decode(after) !== undefined
    ) {
      onPrefsChanged(after);
    }
  };

  const actions: PaintEditActions = {
    setTool: (tool) => {
      const before = prefsOf(get());
      const { tab } = get();
      if (tab !== undefined) {
        finishEditing(tab);
      }
      set((state) => ({
        tool,
        ...(tab !== undefined &&
          tool !== 'select' && {
            tabs: updateTab(state.tabs, tab, (entry) =>
              entry.selectedId === undefined
                ? entry
                : { ...entry, selectedId: undefined },
            ),
          }),
      }));
      postPrefsIfChanged(before);
    },
    setColor: (rawColor) => {
      const color = rawColor.toLowerCase();
      const before = prefsOf(get());
      set((state) => ({ ...state, ...stateForColor(state, color) }));
      postPrefsIfChanged(before);
      applyToSelected((obj) =>
        obj.type === 'image' || obj.color.toLowerCase() === color
          ? obj
          : { ...obj, color },
      );
    },
    setStrokeWidth: (strokeWidth) => {
      const before = prefsOf(get());
      set((state) => ({
        ...state,
        ...stateForStrokeWidth(state, strokeWidth),
      }));
      postPrefsIfChanged(before);
      applyToSelected((obj) => {
        if (obj.type === 'pencil') {
          return obj.width === strokeWidth
            ? obj
            : { ...obj, width: strokeWidth };
        }
        return obj.type === 'box' &&
          obj.borderWidth > 0 &&
          obj.borderWidth !== strokeWidth
          ? resizeBoxForText({ ...obj, borderWidth: strokeWidth })
          : obj;
      });
    },
    setFont: (font) => {
      const before = prefsOf(get());
      set((state) => ({ ...state, ...stateForFont(state, font) }));
      postPrefsIfChanged(before);
      applyToSelected((obj) =>
        obj.type === 'box' && obj.font !== font
          ? resizeBoxForText({ ...obj, font })
          : obj,
      );
    },
    setFontSizeEm: (fontSizeEm) => {
      const before = prefsOf(get());
      set((state) => ({ ...state, ...stateForFontSizeEm(state, fontSizeEm) }));
      postPrefsIfChanged(before);
      applyToSelected((obj) =>
        obj.type === 'box' && obj.fontSizeEm !== fontSizeEm
          ? resizeBoxForText({ ...obj, fontSizeEm })
          : obj,
      );
    },
    selectObject: (id) => {
      const { tab } = get();
      if (tab === undefined) {
        return;
      }
      const currentEditing = get().tabs.get(tab)?.editingTextId;
      if (currentEditing !== undefined && currentEditing !== id) {
        finishEditing(tab);
      }
      set((state) => ({
        tabs: updateTab(state.tabs, tab, (entry) =>
          entry.selectedId === id ? entry : { ...entry, selectedId: id },
        ),
      }));
    },
    beginEditText: (id) => {
      const { tab } = get();
      if (tab === undefined) {
        return;
      }
      const existing = get().tabs.get(tab);
      if (existing?.editingTextId === id) {
        return;
      }
      if (existing?.editingTextId !== undefined) {
        finishEditing(tab);
      }
      const history = historyOf(get().tabs.get(tab));
      const target = history.present.objects.find(
        (each): each is BoxObject => each.type === 'box' && each.id === id,
      );
      if (target === undefined) {
        return;
      }
      editBases.set(tab, history.present.objects);
      set((state) => ({
        tabs: updateTab(state.tabs, tab, (current) => ({
          ...current,
          selectedId: id,
          editingTextId: id,
        })),
      }));
    },
    endEditText: () => {
      const { tab } = get();
      if (tab !== undefined) {
        finishEditing(tab);
      }
    },
    addObject: (object, options) => {
      const tab = options?.tab ?? get().tab;
      if (tab === undefined) {
        return;
      }
      if (options?.tab !== undefined && !get().tabs.has(tab)) {
        return;
      }
      finishEditing(tab);
      const withObject = [
        ...historyOf(get().tabs.get(tab)).present.objects,
        object,
      ];
      if (!withinObjectLimits(withObject)) {
        onLimitReached(tab);
        return;
      }
      if (options?.editText === true && object.type === 'box') {
        const history = historyOf(get().tabs.get(tab));
        editBases.set(tab, history.present.objects);
        set((state) => ({
          tabs: updateTab(state.tabs, tab, (current) => ({
            ...current,
            history: replacePresent(historyOf(current), [
              ...historyOf(current).present.objects,
              object,
            ]),
            selectedId: object.id,
            editingTextId: object.id,
            draftDirty: false,
          })),
        }));
        return;
      }
      commitMutation(tab, (objects) => [...objects, object], {
        selectedId: object.id,
        editingTextId: undefined,
      });
    },
    updateObjectLive: (id, update, targetTab) => {
      const tab = targetTab ?? get().tab;
      if (tab === undefined) {
        return;
      }
      let refused = false;
      set((state) => {
        if (targetTab !== undefined && !state.tabs.has(tab)) {
          return state;
        }
        return {
          tabs: updateTab(state.tabs, tab, (entry) => {
            const history = historyOf(entry);
            const nextObjects = mapObjectById(
              history.present.objects,
              id,
              update,
            );
            refused = !withinObjectLimits(nextObjects);
            return refused || nextObjects === history.present.objects
              ? entry
              : { ...entry, history: replacePresent(history, nextObjects) };
          }),
        };
      });
      if (refused) {
        onLimitReached(tab);
      }
    },
    commitFromBase: (baseObjects, nextObjects, options) => {
      const tab = options?.tab ?? get().tab;
      if (tab === undefined) {
        return;
      }
      if (options?.tab !== undefined && !get().tabs.has(tab)) {
        return;
      }
      const refused = !withinObjectLimits(nextObjects);
      const same =
        refused ||
        (baseObjects.length === nextObjects.length &&
          baseObjects.every((each, index) => each === nextObjects[index]));
      set((state) => ({
        tabs: updateTab(state.tabs, tab, (entry) => {
          const history = historyOf(entry);
          const nextSelected =
            options !== undefined ? options.selectedId : entry.selectedId;
          const updatedHistory = same
            ? replacePresent(history, baseObjects)
            : commitHistory(
                replacePresent(history, baseObjects),
                nextObjects,
                nextSelected,
              );
          return {
            ...entry,
            history: updatedHistory,
            ...(options !== undefined && {
              selectedId: options.selectedId,
              editingTextId: options.editingTextId,
            }),
          };
        }),
      }));
      if (!same) {
        syncTab(tab);
      }
      if (refused) {
        onLimitReached(tab);
      }
    },
    commitObjectChange: (id, update) => {
      const { tab } = get();
      if (tab !== undefined) {
        commitMutation(tab, (objects) => mapObjectById(objects, id, update));
      }
    },
    updateEditingText: (id, text) => {
      const { tab } = get();
      if (tab === undefined) {
        return;
      }
      get().updateObjectLive(
        id,
        (obj) =>
          obj.type === 'box' && obj.text !== text
            ? resizeBoxForText({ ...obj, text })
            : obj,
        tab,
      );
      syncEditingDraft(tab);
    },
    deleteSelected: () => {
      const { tab, tabs } = get();
      if (tab === undefined) {
        return;
      }
      const entry = tabs.get(tab);
      if (
        entry?.editingTextId !== undefined ||
        entry?.selectedId === undefined
      ) {
        return;
      }
      const targetId = entry.selectedId;
      commitMutation(
        tab,
        (objects) => {
          const next = objects.filter((each) => each.id !== targetId);
          return next.length === objects.length ? objects : next;
        },
        { selectedId: undefined, editingTextId: undefined },
      );
    },
    copySelectedObject: () => {
      const { tab, tabs } = get();
      if (tab === undefined) {
        return false;
      }
      const entry = tabs.get(tab);
      if (
        entry?.editingTextId !== undefined ||
        entry?.selectedId === undefined
      ) {
        return false;
      }
      const found = historyOf(entry).present.objects.find(
        (each) => each.id === entry.selectedId,
      );
      if (found === undefined) {
        return false;
      }
      set({ clipboardObject: found });
      onObjectCopied(tab);
      return true;
    },
    pasteObject: () => {
      const { tab, clipboardObject, tabs } = get();
      if (tab === undefined || clipboardObject === undefined) {
        return false;
      }
      const entry = tabs.get(tab);
      if (entry?.editingTextId !== undefined) {
        return false;
      }
      const cloned = duplicateObject(
        clipboardObject,
        createPaintObjectId(),
        pasteOffsetPx,
        canvasSizeOf(entry),
      );
      commitMutation(tab, (objects) => [...objects, cloned], {
        selectedId: cloned.id,
        editingTextId: undefined,
      });
      set({ clipboardObject: cloned });
      return true;
    },
    nudgeSelected: (dx, dy) => {
      const { tab, tabs } = get();
      if (tab === undefined) {
        return false;
      }
      const entry = tabs.get(tab);
      if (
        entry?.editingTextId !== undefined ||
        entry?.selectedId === undefined
      ) {
        return false;
      }
      const targetId = entry.selectedId;
      return commitMutation(
        tab,
        (objects) =>
          mapObjectById(objects, targetId, (each) => moveObject(each, dx, dy)),
        undefined,
        `nudge ${targetId}`,
      );
    },
    undo: () => stepHistory(undoHistory),
    redo: () => stepHistory(redoHistory),
  };

  const addPastedImage = (
    tab: string,
    assetId: string,
    width: number,
    height: number,
    x = 0,
    y = 0,
  ) => {
    finishEditing(tab);
    const size = canvasSizeOf(get().tabs.get(tab));
    const maxX = size === undefined ? x : Math.max(0, size.width - width);
    const maxY = size === undefined ? y : Math.max(0, size.height - height);
    const imageObject: PaintObject = {
      id: createPaintObjectId(),
      type: 'image',
      assetId,
      x: Math.max(0, Math.min(x, maxX)),
      y: Math.max(0, Math.min(y, maxY)),
      width,
      height,
    };
    commitMutation(tab, (objects) => [...objects, imageObject], {
      selectedId: imageObject.id,
      editingTextId: undefined,
    });
    set({ clipboardObject: imageObject });
  };

  return { finishEditing, commitMutation, addPastedImage, actions };
}
