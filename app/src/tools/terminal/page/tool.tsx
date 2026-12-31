import { findKeyDown } from '../../../lib/page/findKeys';
import { dialogHoldsFocus } from '../../../lib/page/modalDialog';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import '@xterm/xterm/css/xterm.css';
import './style.css';
import { folderMenuItems } from './folderMenu';
import { loadXterm, TerminalView } from './view';
import { useShell, useShellActions } from '../../../shell/page/store';
import { useStore } from 'zustand';
import type { TerminalToHost, TerminalToWebview } from '../shared/protocol';
import { createTerminalStore } from './store';
import { pageCursorLook } from '../../../lib/page/cursor';
import { FloatingSearch } from '../../../lib/page/floatingSearch';
import { SearchBar } from '../../../lib/page/searchBar';
import { terminalKeymap } from './keymap';
import { Toolbar } from '../../../lib/page/toolbar';
import { fontZoomed } from '../../../lib/page/zoom';
import { ZoomControl } from '../../../lib/page/zoomControl';
import { PathMenuButton } from '../../../shell/page/pathMenuButton';
import {
  useRezoomed,
  useZoomKeys,
  useZoomWheel,
} from '../../../lib/page/zoomKeys';
import { useTabZoom } from '../../../shell/page/tabZoom';
import { noViews, type ToolViews } from '../../../shell/page/toolViews';

export function TerminalTool({
  active,
  post,
  listen,
  views = noViews,
}: {
  active: boolean;
  post: (message: TerminalToHost) => void;
  listen: (handler: (message: TerminalToWebview) => void) => () => void;
  views?: ToolViews;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const view = useRef<TerminalView>(undefined);
  const [store] = useState(() => createTerminalStore(post, views));
  const shown = useStore(store, (state) => state.shown);
  const settings = useStore(store, (state) => state.settings);
  const folders = useStore(store, (state) => state.folders);
  const find = useStore(store, (state) =>
    state.shown === undefined ? undefined : state.finds.get(state.shown),
  );
  const panel = useRef<HTMLDivElement>(null);
  const zoom = useTabZoom(shown);
  const { fontSize } = zoom;
  const zoomedNow = useEffectEvent(() => fontSize !== undefined);
  useRezoomed(fontSize, () => view.current?.refit());
  useZoomKeys(zoom, active && shown !== undefined);
  useZoomWheel(
    panel,
    zoom.zoomBy,
    (event) => view.current?.zooms(event) === true,
    active,
  );
  const findInput = useRef<HTMLInputElement>(null);
  const asked = find?.asked;
  const answered = useRef<{
    readonly tab: string | undefined;
    readonly asked: number | undefined;
  }>({ tab: shown, asked });
  useLayoutEffect(() => {
    const input = findInput.current;
    if (
      asked !== undefined &&
      asked > 0 &&
      answered.current.tab === shown &&
      asked !== answered.current.asked &&
      input !== null &&
      !dialogHoldsFocus(input.ownerDocument)
    ) {
      input.focus();
      input.select();
    }
    answered.current = { tab: shown, asked };
  }, [shown, asked]);
  const {
    receive,
    listenScreen,
    send,
    newTab,
    browseFolders,
    openFolder,
    forgetFolder,
    openFind,
    findFor,
    foundFor,
    closeFind,
    keepTabs,
    releaseTab,
  } = store.getState();
  const scrolling = useShell((state) => state.scrolling);
  const { copyText: onCopy, setToolItems } = useShellActions();
  const scrollingOf = useEffectEvent(() => scrolling);

  useEffect(
    () =>
      setToolItems(
        'terminal',
        folderMenuItems(folders, {
          onNew: newTab,
          onBrowse: browseFolders,
          onOpen: openFolder,
          onForget: forgetFolder,
        }),
      ),
    [folders, newTab, browseFolders, openFolder, forgetFolder, setToolItems],
  );

  useEffect(
    () =>
      listen((message) => {
        if (message.type === 'show') {
          void loadXterm().catch(() => undefined);
        }
        receive(message);
      }),
    [listen, receive],
  );
  useEffect(() => views.onRelease(releaseTab), [views, releaseTab]);
  useEffect(() => {
    window.addEventListener('pagehide', keepTabs);
    return () => window.removeEventListener('pagehide', keepTabs);
  }, [keepTabs]);
  useEffect(
    () => listenScreen((message) => view.current?.receive(message)),
    [listenScreen],
  );

  useEffect(() => {
    const element = screen.current;
    if (!active || shown === undefined || settings === undefined || !element) {
      return undefined;
    }
    let disposed = false;
    void loadXterm().then((xterm) => {
      if (!disposed) {
        view.current = new TerminalView(xterm, element, {
          tab: shown,
          ...settings,
          post: send,
          onCopy,
          scrolling: scrollingOf,
          zoomed: zoomedNow,
          cursor: pageCursorLook(),
          onFind: (selected) => openFind(shown, selected),
          onFound: (found) => foundFor(shown, found),
        });
        const kept = store.getState().finds.get(shown);
        if (kept !== undefined) {
          view.current.find(kept.query, kept.options, 0);
        }
      }
    });
    return () => {
      disposed = true;
      view.current?.dispose();
      view.current = undefined;
    };
  }, [active, shown, settings, send, onCopy, openFind, foundFor, store]);

  const query = find?.query;
  const options = find?.options;
  useEffect(() => {
    if (query !== undefined && options !== undefined) {
      view.current?.find(query, options, 0);
    }
  }, [query, options]);

  const stopFinding = () => {
    if (shown !== undefined) {
      closeFind(shown);
    }
    view.current?.stopFinding();
    view.current?.focus();
  };

  useEffect(() => {
    view.current?.glide(scrolling.smooth);
  }, [scrolling.smooth]);

  return active ? (
    <div className="repository">
      <div className="columns bars-below terminal-columns">
        <section className="column terminal search-scope">
          <div
            className="column-body terminal-panel search-area"
            ref={panel}
            {...fontZoomed(zoom)}
          >
            <div className="terminal-screen" ref={screen} />
          </div>
          <header className="column-title">
            <Toolbar className="column-actions">
              <ZoomControl zoom={zoom} />
              <PathMenuButton />
            </Toolbar>
          </header>
          {find !== undefined && shown !== undefined && (
            <FloatingSearch>
              <SearchBar
                font="monospace"
                query={find.query}
                options={find.options}
                found={find.found}
                input={findInput}
                onQuery={(next) => findFor(shown, next, find.options)}
                onOptions={(next) => findFor(shown, find.query, next)}
                onStep={(step) =>
                  view.current?.find(find.query, find.options, step)
                }
                onClose={stopFinding}
                onKeyDown={(event) =>
                  findKeyDown(
                    terminalKeymap,
                    (step) =>
                      view.current?.find(find.query, find.options, step),
                    stopFinding,
                  )(event)
                }
              />
            </FloatingSearch>
          )}
        </section>
      </div>
    </div>
  ) : null;
}
