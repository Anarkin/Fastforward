import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { tellMaximized } from '../../../boot/maximized';

suite('Maximized', () => {
  test('tells the page whether the window fills the screen as it loads and whenever it is maximized, restored or made fullscreen or left', () => {
    const listeners = new Map<string, () => void>();
    const shown = { maximized: false, fullScreen: false };
    const told: boolean[] = [];
    tellMaximized(
      {
        on: (event: string, listener: () => void) => {
          listeners.set(event, listener);
        },
        isDestroyed: () => false,
        isMaximized: () => shown.maximized,
        isFullScreen: () => shown.fullScreen,
        webContents: {
          on: (event: string, listener: () => void) => {
            listeners.set(event, listener);
          },
        },
      },
      (maximized) => told.push(maximized),
    );
    const happen = (event: string) => listeners.get(event)?.();
    happen('did-finish-load');
    shown.maximized = true;
    happen('maximize');
    shown.maximized = false;
    happen('unmaximize');
    shown.fullScreen = true;
    happen('enter-full-screen');
    shown.fullScreen = false;
    happen('leave-full-screen');
    assert.deepStrictEqual(told, [false, true, false, true, false]);
  });

  test('ignores events fired after the window has been destroyed', () => {
    const listeners = new Map<string, () => void>();
    let destroyed = false;
    const told: boolean[] = [];
    tellMaximized(
      {
        on: (event: string, listener: () => void) => {
          listeners.set(event, listener);
        },
        isDestroyed: () => destroyed,
        isMaximized: () => {
          if (destroyed) {
            throw new TypeError('Object has been destroyed');
          }
          return false;
        },
        isFullScreen: () => false,
        webContents: {
          on: (event: string, listener: () => void) => {
            listeners.set(event, listener);
          },
        },
      },
      (maximized) => told.push(maximized),
    );
    destroyed = true;
    listeners.get('did-finish-load')?.();
    listeners.get('maximize')?.();
    assert.deepStrictEqual(told, []);
  });
});
