import type { GlobalHotkey, GlobalHotkeyHub } from '../lib/main/globalHotkey';
import { electronAcceleratorOf } from '../lib/shared/keymap';

export interface ShortcutRegistrar {
  register(accelerator: string, callback: () => void): boolean;
  unregister(accelerator: string): void;
}

export function electronHotkeyHub(
  registrar: ShortcutRegistrar,
  platform: string = process.platform,
): GlobalHotkeyHub {
  const slots = new Set<GlobalHotkey>();
  return {
    slot: (): GlobalHotkey => {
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
      const handle: GlobalHotkey = {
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
          slots.delete(handle);
        },
      };
      slots.add(handle);
      return handle;
    },
    close: () => {
      const open = Array.from(slots);
      slots.clear();
      for (const handle of open) {
        handle.close();
      }
    },
  };
}
