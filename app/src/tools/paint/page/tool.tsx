import { useEffect, useState } from 'react';
import { useStore, type StoreApi } from 'zustand';
import './style.css';
import { useBinding } from '../../../lib/page/shortcuts';
import { paintImageType } from '../../../lib/shared/paintFiles';
import { useShellActions } from '../../../shell/page/store';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import { hasEdits } from '../shared/canvas';
import type { PaintToHost, PaintToWebview } from '../shared/protocol';
import { paintKeymap } from './keymap';
import { ChangedPrompt } from './changedPrompt';
import { needsPngTranscode } from './render';
import type { State } from './state';
import {
  createPaintStore,
  currentTabRevision,
  currentTabScene,
  isCurrentTabDirty,
  PaintStore,
} from './store';
import { Surface } from './surface';

function visibleOriginOf(): { readonly x: number; readonly y: number } {
  if (typeof document === 'undefined') {
    return { x: 0, y: 0 };
  }
  const view = document.querySelector<HTMLElement>(
    '.paint-columns .viewer-preview',
  );
  const canvas = view?.querySelector<HTMLCanvasElement>('.paint-canvas');
  if (view === null || canvas === null || canvas === undefined) {
    return { x: 0, y: 0 };
  }
  const viewRect = view.getBoundingClientRect();
  const canvasRect = canvas.getBoundingClientRect();
  if (canvasRect.width <= 0 || canvasRect.height <= 0) {
    return { x: 0, y: 0 };
  }
  const x = Math.max(
    0,
    Math.round(
      ((viewRect.left - canvasRect.left) / canvasRect.width) * canvas.width,
    ),
  );
  const y = Math.max(
    0,
    Math.round(
      ((viewRect.top - canvasRect.top) / canvasRect.height) * canvas.height,
    ),
  );
  return { x, y };
}

function targetMimeType(file: string | undefined, unsaved: boolean): string {
  if (unsaved || file === undefined) {
    return 'image/png';
  }
  return paintImageType(file) ?? 'image/png';
}

function saveShown(store: StoreApi<State>, overwrite = false): void {
  store.getState().endEditText();
  const state = store.getState();
  const targetTab = state.tab;
  if (targetTab === undefined || !isCurrentTabDirty(state)) {
    return;
  }
  const revision = currentTabRevision(state);
  if (!hasEdits(currentTabScene(state))) {
    state.save(undefined, revision, targetTab, overwrite);
    return;
  }
  const mimeType = targetMimeType(state.file, state.unsaved);
  void state.renderActive(mimeType).then((bytes) => {
    store.getState().save(bytes, revision, targetTab, overwrite);
  });
}

export function PaintTool({
  active,
  post,
  listen,
  views = noViews,
}: {
  active: boolean;
  post: (message: PaintToHost) => void;
  listen: (handler: (message: PaintToWebview) => void) => () => void;
  views?: ToolViews;
}) {
  const [store] = useState(() => createPaintStore(post, {}, views));
  const tab = useStore(store, (state) => state.tab);
  const tool = useStore(store, (state) => state.tool);
  const hasImage = useStore(
    store,
    (state) =>
      state.tab !== undefined &&
      state.painting !== undefined &&
      state.painting.tab === state.tab &&
      state.painting.error === undefined &&
      state.painting.version !== undefined,
  );
  const selectedId = useStore(store, (state) =>
    state.tab === undefined ? undefined : state.tabs.get(state.tab)?.selectedId,
  );
  const editingTextId = useStore(store, (state) =>
    state.tab === undefined
      ? undefined
      : state.tabs.get(state.tab)?.editingTextId,
  );
  const { closeTab } = useShellActions();

  useEffect(() => listen(store.getState().receive), [listen, store]);
  useEffect(() => views.onRelease(store.getState().releaseTab), [views, store]);
  useEffect(() => {
    const flush = () => {
      store.getState().endEditText();
      store.getState().keepTabs();
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [store]);

  const shown = active && tab !== undefined;
  const editable = shown && hasImage;
  const hasSelected =
    editable && selectedId !== undefined && editingTextId === undefined;
  const canLeave =
    shown &&
    editingTextId === undefined &&
    (selectedId !== undefined || tool !== 'select');

  useBinding(
    paintKeymap.selectTool,
    () => store.getState().setTool('select'),
    editable,
  );
  useBinding(
    paintKeymap.textTool,
    () => store.getState().setTool('text'),
    editable,
  );
  useBinding(
    paintKeymap.pencilTool,
    () => store.getState().setTool('pencil'),
    editable,
  );
  useBinding(
    paintKeymap.rectangleTool,
    () => store.getState().setTool('rectangle'),
    editable,
  );
  useBinding(
    paintKeymap.fillTool,
    () => store.getState().setTool('fill'),
    editable,
  );
  useBinding(
    paintKeymap.save,
    () => {
      saveShown(store);
    },
    editable,
  );
  useBinding(
    paintKeymap.saveToFolder,
    () => {
      store.getState().endEditText();
      const state = store.getState();
      const targetTab = state.tab;
      if (targetTab === undefined) {
        return;
      }
      const revision = currentTabRevision(state);
      if (!hasEdits(currentTabScene(state))) {
        state.saveToFolder(undefined, revision, targetTab);
        return;
      }
      const mimeType = targetMimeType(state.file, state.unsaved);
      void state.renderActive(mimeType).then((bytes) => {
        store.getState().saveToFolder(bytes, revision, targetTab);
      });
    },
    editable,
  );
  useBinding(
    paintKeymap.undo,
    () => {
      store.getState().undo();
    },
    editable,
  );
  useBinding(
    paintKeymap.redo,
    () => {
      store.getState().redo();
    },
    editable,
  );
  useBinding(
    paintKeymap.copyImage,
    () => {
      const state = store.getState();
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
      void state.renderActive('image/png').then((png) => {
        store.getState().copyImage(png, targetTab);
      });
    },
    editable,
  );
  useBinding(
    paintKeymap.pasteObject,
    () => {
      const { x, y } = visibleOriginOf();
      store.getState().requestPaste(x, y);
    },
    editable,
  );
  useBinding(
    paintKeymap.deleteObject,
    () => store.getState().deleteSelected(),
    hasSelected,
  );
  useBinding(
    paintKeymap.nudgeObject,
    ([dx, dy]) => {
      store.getState().nudgeSelected(dx, dy);
    },
    hasSelected,
  );
  useBinding(paintKeymap.refresh, () => store.getState().refresh(), shown);
  useBinding(
    paintKeymap.leavePaint,
    () => {
      const state = store.getState();
      const currentTab = state.tab;
      if (
        currentTab !== undefined &&
        state.tabs.get(currentTab)?.selectedId !== undefined
      ) {
        state.selectObject(undefined);
        return;
      }
      state.setTool('select');
    },
    canLeave,
  );
  useBinding(
    paintKeymap.closePaint,
    () => {
      if (tab !== undefined) {
        closeTab(tab);
      }
    },
    shown && !canLeave && editingTextId === undefined,
  );

  if (!active) {
    return null;
  }
  return (
    <PaintStore value={store}>
      <div className="repository">
        <div className="columns bars-below paint-columns">
          {tab === undefined ? (
            <section className="column" />
          ) : (
            <Surface key={tab} />
          )}
        </div>
        <ChangedPrompt onSaveOver={() => saveShown(store, true)} />
      </div>
    </PaintStore>
  );
}
