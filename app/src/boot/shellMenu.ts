import { app, type BrowserWindow, screen } from 'electron';
import { unpackedKoffi } from '../lib/main/unpacked';
import type { ShellMenuThread } from '../tools/commander/main/shellMenuThread';

let running: Promise<ShellMenuThread | undefined> | undefined;

function threadIn(dist: string): Promise<ShellMenuThread | undefined> {
  running ??= import('../tools/commander/main/shellMenuThread.js')
    .then(({ shellMenuThread }) => {
      const thread = shellMenuThread(dist, unpackedKoffi());
      if (thread !== undefined) {
        app.once('will-quit', () => thread.close());
        process.once('exit', () => thread.close());
      }
      return thread;
    })
    .catch((error: unknown) => {
      running = undefined;
      throw error;
    });
  return running;
}

export function shellMenuIn(
  windows: {
    focusedWindow(): BrowserWindow | undefined;
  },
  dist: string,
): (
  files: readonly string[],
  at: { readonly x: number; readonly y: number },
  extended: boolean,
) => Promise<void> {
  return async (files, at, extended) => {
    const thread = await threadIn(dist);
    const window = windows.focusedWindow();
    if (thread === undefined || window === undefined || window.isDestroyed()) {
      return;
    }
    const content = window.getContentBounds();
    const zoom = window.webContents.getZoomFactor();
    await thread.show(
      window.getNativeWindowHandle(),
      files,
      screen.dipToScreenPoint({
        x: content.x + at.x * zoom,
        y: content.y + at.y * zoom,
      }),
      extended,
    );
  };
}
