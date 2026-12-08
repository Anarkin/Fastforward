import { FollowPathContext } from '../../lib/page/pathMenu';
import { PathMenuContext, pathMenuClass } from '../../lib/page/pathMenu';
import { useEffect, useLayoutEffect, useState } from 'react';
import { PathLooksContext } from '../../lib/page/pathLooks';
import { shellPathLooks } from './pathLooks';
import { shellKeymap } from '../shared/keymap';
import type { ToHost, ToWebview } from '../shared/protocol';
import type { DropFiles } from '../shared/tools';
import { AboutPopup } from './aboutPopup';
import { ShellConfirm } from './confirmPopup';
import { AppMenu } from './appMenu';
import { ContextMenu } from './contextMenu';
import { Notices } from './notices';
import { Tooltip } from './tooltip';
import { OpenWithPopup } from './openWithPopup';
import { useBinding } from '../../lib/page/shortcuts';
import { ShortcutsPopup } from './shortcutsPopup';
import { activeTabOf } from './selectors';
import {
  createShellStore,
  ShellStore,
  useShell,
  useShellActions,
} from './store';
import { newTabItems, newTabTrigger } from './tabMenus';
import { TabBar } from './tabBar';
import { useWindowTitle, windowTitle } from './windowTitle';
import { ToolViews } from './tools';
import { watchZoomBase } from './zoomBase';
import { CellGridProbe } from './cellGridProbe';
import type { CellReport } from '../shared/cellGrid';

function ShellMenu() {
  const opened = useShell((state) => state.menu);
  const toolItems = useShell((state) => state.toolItems);
  const { closeMenu, newTab } = useShellActions();
  if (opened === undefined) {
    return null;
  }
  const { menu } = opened;
  return (
    <ContextMenu
      key={opened.id}
      menu={
        menu.trigger === newTabTrigger
          ? { ...menu, items: newTabItems(toolItems, newTab) }
          : menu
      }
      onClose={closeMenu}
    />
  );
}

interface Props {
  name: string;
  post: (message: ToHost) => void;
  listen: (handler: (message: ToWebview) => void) => () => void;
  dropFiles?: DropFiles<File>;
}

function WindowTitle({ name }: { name: string }) {
  const title = useShell((state) => {
    const tab = activeTabOf(state);
    return windowTitle((tab && state.toolTitles[tab.tool]) ?? tab?.root, name);
  });
  useWindowTitle(title);
  return null;
}

function Popups() {
  const aboutKnown = useShell((state) => state.about !== undefined);
  const popups = useShell((state) => state.popups);
  const confirming = useShell((state) => state.confirming);
  const { confirm, dontSave, cancel } = useShellActions();
  return (
    <>
      {popups.map((popup) => {
        switch (popup) {
          case 'shortcuts':
            return <ShortcutsPopup key={popup} />;
          case 'about':
            return aboutKnown && <AboutPopup key={popup} />;
          case 'openWith':
            return <OpenWithPopup key={popup} />;
          case 'confirm':
            return (
              confirming && (
                <ShellConfirm
                  key={popup}
                  confirming={confirming}
                  onConfirm={confirm}
                  onDontSave={dontSave}
                  onCancel={cancel}
                />
              )
            );
          default:
            return popup satisfies never;
        }
      })}
    </>
  );
}

function PathMenu() {
  const opened = useShell((state) => state.pathMenu);
  const { closePathMenu } = useShellActions();
  return opened === undefined ? null : (
    <ContextMenu
      key={opened.id}
      menu={opened.menu}
      onClose={closePathMenu}
      className={pathMenuClass}
    />
  );
}

function NoticeKey() {
  const newest = useShell((state) => state.notices.at(-1)?.id);
  const { dismissNotice } = useShellActions();
  useBinding(
    shellKeymap.dismissNotice,
    () => {
      if (newest !== undefined) {
        dismissNotice(newest);
      }
    },
    newest !== undefined,
    { fallback: true },
  );
  return null;
}

export function App({ name, post, listen, dropFiles }: Props) {
  const [store] = useState(() => createShellStore(post, {}, dropFiles));
  const [looks] = useState(() => shellPathLooks(store));
  const {
    togglePopup,
    closeTab,
    ready,
    openIn,
    newWindow,
    quit,
    openPathMenu,
    followPath,
    measureZoom,
  } = store.getState();

  useLayoutEffect(() => watchZoomBase(measureZoom), [measureZoom]);

  useEffect(() => {
    const stop = listen(store.getState().receive);
    ready();
    return stop;
  }, [listen, store, ready]);

  useBinding(shellKeymap.shortcuts, () => togglePopup('shortcuts'));
  useBinding(shellKeymap.about, () => togglePopup('about'));
  useBinding(shellKeymap.openIn, () => openIn());
  useBinding(shellKeymap.newWindow, newWindow);
  useBinding(shellKeymap.quit, quit);
  useBinding(shellKeymap.closeTab, () => {
    const { active } = store.getState();
    if (active !== undefined) {
      closeTab(active);
    }
  });

  return (
    <ShellStore value={store}>
      <PathLooksContext value={looks}>
        <PathMenuContext value={openPathMenu}>
          <FollowPathContext value={followPath}>
            <div className="app">
              <WindowTitle name={name} />
              <TabBar menu={<AppMenu />} />
              <ShellMenu />
              <PathMenu />
              <Notices />
              <Tooltip />
              <div className="tool-area">
                <ToolViews />
                <CellGridProbe onGrid={tellCellGrid} />
              </div>
              <Popups />
              <NoticeKey />
            </div>
          </FollowPathContext>
        </PathMenuContext>
      </PathLooksContext>
    </ShellStore>
  );
}

const tellCellGrid = (grid: CellReport) => window.bridge.setCellGrid(grid);
