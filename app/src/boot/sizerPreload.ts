import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { HostToSizer, SizerToHost } from '../tools/sizer/shared/protocol';

const channel = 'sizerMessage';

contextBridge.exposeInMainWorld('sizerBridge', {
  platform: process.platform,
  post: (message: SizerToHost) => ipcRenderer.send(channel, message),
  listen: (handler: (message: HostToSizer) => void) => {
    const listener = (_event: IpcRendererEvent, message: HostToSizer) =>
      handler(message);
    ipcRenderer.on(channel, listener);
    return () => {
      ipcRenderer.off(channel, listener);
    };
  },
});
