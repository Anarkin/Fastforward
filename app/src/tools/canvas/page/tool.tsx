import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import './style.css';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';
import type {
  CanvasDrop,
  CanvasToHost,
  CanvasToWebview,
} from '../shared/protocol';
import { BoardView } from './boardView';
import { ChangedPrompt } from './changedPrompt';
import { ColorPrompt } from './colorPrompt';
import { CanvasStore, createCanvasStore } from './store';

export function CanvasTool({
  active,
  post,
  listen,
  dropFiles,
  views = noViews,
}: {
  active: boolean;
  post: (message: CanvasToHost) => void;
  listen: (handler: (message: CanvasToWebview) => void) => () => void;
  dropFiles?: (files: readonly File[], message: CanvasDrop) => void;
  views?: ToolViews;
}) {
  const [store] = useState(() => createCanvasStore(post, {}, views, dropFiles));
  const tab = useStore(store, (state) => state.tab);

  useEffect(() => listen(store.getState().receive), [listen, store]);
  useEffect(() => views.onRelease(store.getState().releaseTab), [views, store]);
  useEffect(() => {
    const flush = () => store.getState().keepTabs();
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [store]);

  if (!active) {
    return null;
  }
  return (
    <CanvasStore value={store}>
      <div className="repository">
        <div className="columns bars-below board-columns">
          {tab === undefined ? (
            <section className="column board">
              <header className="column-title" />
            </section>
          ) : (
            <BoardView key={tab} />
          )}
        </div>
        <ColorPrompt />
        <ChangedPrompt />
      </div>
    </CanvasStore>
  );
}
