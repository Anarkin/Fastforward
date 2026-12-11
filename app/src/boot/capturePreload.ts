import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type {
  HostToOverlay,
  OverlayToHost,
} from '../tools/capture/shared/protocol';

const channel = 'captureMessage';

contextBridge.exposeInMainWorld('captureBridge', {
  platform: process.platform,
  post: (message: OverlayToHost) => ipcRenderer.send(channel, message),
  listen: (handler: (message: HostToOverlay) => void) => {
    const listener = (_event: IpcRendererEvent, message: HostToOverlay) =>
      handler(message);
    ipcRenderer.on(channel, listener);
    return () => {
      ipcRenderer.off(channel, listener);
    };
  },
});
