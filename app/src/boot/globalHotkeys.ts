import { globalShortcut } from 'electron';
import type { GlobalHotkeyHub } from '../lib/main/globalHotkey';
import { unpackedKoffi } from '../lib/main/unpacked';
import { electronHotkeyHub, type ShortcutRegistrar } from './electronHotkeys';
import { macHotkeyHub } from './macHotkeys';
import { windowsHotkeyHub } from './windowsHotkeys';

export function globalHotkeyHub(
  platform: NodeJS.Platform,
  dist: string,
  registrar: ShortcutRegistrar = globalShortcut,
): GlobalHotkeyHub | undefined {
  if (platform === 'win32') {
    return windowsHotkeyHub(dist, unpackedKoffi());
  }
  if (platform === 'darwin') {
    try {
      return macHotkeyHub();
    } catch {
      return electronHotkeyHub(registrar, platform);
    }
  }
  return electronHotkeyHub(registrar, platform);
}
