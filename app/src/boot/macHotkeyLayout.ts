import {
  macAnsiGraveKeyCode,
  macIsoSectionKeyCode,
  macModShift,
  type MacHotkey,
} from '../lib/shared/keymap';

export interface ResolvedMacHotkey {
  readonly modifiers: number;
  readonly virtualKey: number;
}

export interface MacLayoutProbes<Layout = unknown> {
  readonly layouts: readonly Layout[];
  readonly isIsoKeyboard: () => boolean;
  readonly charOf: (
    virtualKey: number,
    shifted: boolean,
    layout: Layout,
  ) => number | undefined;
}

const maxMacVirtualKey = 127;

const macKeypadVirtualKeys = new Set([
  0x41, 0x43, 0x45, 0x47, 0x4b, 0x4c, 0x4e, 0x51, 0x52, 0x53, 0x54, 0x55, 0x56,
  0x57, 0x58, 0x59, 0x5b, 0x5c,
]);

function isMacModifierVirtualKey(virtualKey: number): boolean {
  return virtualKey >= 0x36 && virtualKey <= 0x3f;
}

export function resolveMacHotkey<Layout>(
  hotkey: MacHotkey,
  probes: MacLayoutProbes<Layout>,
): ResolvedMacHotkey | undefined {
  if (hotkey.virtualKey !== undefined) {
    return { modifiers: hotkey.modifiers, virtualKey: hotkey.virtualKey };
  }
  if (hotkey.isoSection) {
    return {
      modifiers: hotkey.modifiers,
      virtualKey: probes.isIsoKeyboard()
        ? macAnsiGraveKeyCode
        : macIsoSectionKeyCode,
    };
  }
  const target = hotkey.character;
  if (target === undefined) {
    return undefined;
  }
  for (const layout of probes.layouts) {
    let keypadFallback: number | undefined;
    for (let vkey = 0; vkey <= maxMacVirtualKey; vkey += 1) {
      if (
        isMacModifierVirtualKey(vkey) ||
        probes.charOf(vkey, false, layout) !== target
      ) {
        continue;
      }
      if (macKeypadVirtualKeys.has(vkey)) {
        keypadFallback ??= vkey;
      } else {
        return { modifiers: hotkey.modifiers, virtualKey: vkey };
      }
    }
    for (let vkey = 0; vkey <= maxMacVirtualKey; vkey += 1) {
      if (
        isMacModifierVirtualKey(vkey) ||
        macKeypadVirtualKeys.has(vkey) ||
        probes.charOf(vkey, true, layout) !== target
      ) {
        continue;
      }
      return { modifiers: hotkey.modifiers | macModShift, virtualKey: vkey };
    }
    if (keypadFallback !== undefined) {
      return { modifiers: hotkey.modifiers, virtualKey: keypadFallback };
    }
  }
  if (hotkey.fallbackVirtualKey !== undefined) {
    return {
      modifiers: hotkey.modifiers,
      virtualKey: hotkey.fallbackVirtualKey,
    };
  }
  return undefined;
}
