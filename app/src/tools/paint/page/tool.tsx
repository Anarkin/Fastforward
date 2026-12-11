import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import './style.css';
import { useBinding } from '../../../lib/page/shortcuts';
import { useShellActions } from '../../../shell/page/store';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type { PaintToHost, PaintToWebview } from '../shared/protocol';
import { paintKeymap } from './keymap';
import { encodeShownImageToPng, needsPngTranscode } from './pngCopy';
import { createPaintStore, PaintStore } from './store';
import { Surface } from './surface';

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
  const { closeTab } = useShellActions();

  useEffect(() => listen(store.getState().receive), [listen, store]);
  useEffect(() => views.onRelease(store.getState().releaseTab), [views, store]);
  useEffect(() => {
    const flush = () => store.getState().keepTabs();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [store]);

  const shown = active && tab !== undefined;
  useBinding(
    paintKeymap.saveToFolder,
    () => store.getState().saveToFolder(),
    shown,
  );
  useBinding(
    paintKeymap.copyImage,
    () => {
      const state = store.getState();
      const targetTab = state.tab;
      if (
        targetTab === undefined ||
        state.painting === undefined ||
        state.painting.error !== undefined ||
        state.painting.version === undefined
      ) {
        return;
      }
      if (!needsPngTranscode(state.file, state.unsaved)) {
        state.copyImage(undefined, targetTab);
        return;
      }
      void encodeShownImageToPng().then((png) => {
        store.getState().copyImage(png, targetTab);
      });
    },
    shown,
  );
  useBinding(paintKeymap.refresh, () => store.getState().refresh(), shown);
  useBinding(
    paintKeymap.closePaint,
    () => {
      if (tab !== undefined) {
        closeTab(tab);
      }
    },
    shown,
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
      </div>
    </PaintStore>
  );
}
