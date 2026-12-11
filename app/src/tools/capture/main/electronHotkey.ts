import { electronAcceleratorOf } from '../../../lib/shared/keymap';
import type { GlobalHotkey } from './windowsHotkey';

export interface ShortcutRegistrar {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

export function electronHotkey(
  registrar: ShortcutRegistrar,
  platform: string = process.platform,
): GlobalHotkey {
  let activeAccelerator: string | undefined;

  const clear = (): void => {
    if (activeAccelerator !== undefined) {
      const previous = activeAccelerator;
      activeAccelerator = undefined;
      try {
        registrar.unregister(previous);
      } catch {}
    }
  };

  return {
    bind: (shortcut, onPress) => {
      clear();
      const accelerator = electronAcceleratorOf(shortcut, platform);
      if (accelerator === undefined) {
        return Promise.resolve(false);
      }
      try {
        const ok = registrar.register(accelerator, onPress);
        if (ok) {
          activeAccelerator = accelerator;
        }
        return Promise.resolve(ok);
      } catch {
        return Promise.resolve(false);
      }
    },
    unbind: () => {
      clear();
      return Promise.resolve();
    },
    close: () => {
      clear();
    },
  };
}
