import {
  contextBridge,
  ipcRenderer,
  webUtils,
  type IpcRendererEvent,
} from 'electron';
import { appNameSwitch, type Bridge } from '../shell/shared/bridge';
import type { ToWebview } from '../shell/shared/protocol';
import { brand } from '../lib/shared/brand';
import { droppedFilePaths } from './droppedFiles';

contextBridge.exposeInMainWorld('bridge', {
  platform: process.platform,
  name:
    process.argv
      .find((arg) => arg.startsWith(appNameSwitch))
      ?.slice(appNameSwitch.length) ?? brand.name,
  post: (message) => ipcRenderer.send('message', message),
  dropFiles: (files, tool, message) => {
    const paths = droppedFilePaths(
      files,
      (value): value is File => value instanceof File,
      (file) => webUtils.getPathForFile(file),
    );
    if (paths.length > 0) {
      ipcRenderer.send('dropFiles', paths, tool, message);
    }
  },
  listen: (handler) => {
    const listener = (_event: IpcRendererEvent, message: ToWebview) =>
      handler(message);
    ipcRenderer.on('message', listener);
    return () => ipcRenderer.off('message', listener);
  },
  windowAction: (action) => ipcRenderer.send('windowAction', action),
  setCellGrid: (grid) => ipcRenderer.send('cellGrid', grid ?? null),
  showWindow: () => ipcRenderer.send('showWindow'),
  listenMaximized: (handler) => {
    const listener = (_event: IpcRendererEvent, maximized: boolean) =>
      handler(maximized);
    ipcRenderer.on('maximized', listener);
    return () => ipcRenderer.off('maximized', listener);
  },
} satisfies Bridge<File>);
