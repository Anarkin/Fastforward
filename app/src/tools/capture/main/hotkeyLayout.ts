import { winModShift, type WindowsHotkey } from '../../../lib/shared/keymap';

export interface ResolvedWindowsHotkey {
  readonly modifiers: number;
  readonly vk: number;
}

export interface LayoutProbes {
  readonly layouts: readonly bigint[];
  readonly unshiftedCharOf: (vk: number, layout: bigint) => number | undefined;
  readonly scanCharInLayout: (character: number, layout: bigint) => number;
}

const firstScannableVk = 0x08;
const lastScannableVk = 0xfe;

function isModifierVk(vk: number): boolean {
  return (
    (vk >= 0x10 && vk <= 0x12) ||
    (vk >= 0x5b && vk <= 0x5c) ||
    (vk >= 0xa0 && vk <= 0xa5)
  );
}

function isNumpadVk(vk: number): boolean {
  return vk >= 0x60 && vk <= 0x6f;
}

export function orderedLayouts(
  foreground: bigint,
  current: bigint,
  installed: readonly bigint[],
): bigint[] {
  const seen = new Set<bigint>();
  const ordered: bigint[] = [];
  for (const layout of [foreground, current, ...installed]) {
    if (layout !== 0n && !seen.has(layout)) {
      seen.add(layout);
      ordered.push(layout);
    }
  }
  return ordered;
}

export function resolveWindowsHotkey(
  hotkey: WindowsHotkey,
  probes: LayoutProbes,
): ResolvedWindowsHotkey | undefined {
  if (hotkey.vk !== undefined) {
    return { modifiers: hotkey.modifiers, vk: hotkey.vk };
  }
  const target = hotkey.character;
  if (target === undefined) {
    return undefined;
  }
  for (const layout of probes.layouts) {
    let numpadFallback: number | undefined;
    for (let vk = firstScannableVk; vk <= lastScannableVk; vk += 1) {
      if (isModifierVk(vk) || probes.unshiftedCharOf(vk, layout) !== target) {
        continue;
      }
      if (isNumpadVk(vk)) {
        numpadFallback ??= vk;
      } else {
        return { modifiers: hotkey.modifiers, vk };
      }
    }
    const scanned = probes.scanCharInLayout(target, layout);
    if (scanned !== -1) {
      const vk = scanned & 0xff;
      const shiftBits = (scanned >> 8) & 0xff;
      if (vk !== 0xff && (shiftBits & 0x06) === 0) {
        return {
          modifiers:
            hotkey.modifiers | ((shiftBits & 0x01) !== 0 ? winModShift : 0),
          vk,
        };
      }
    }
    if (numpadFallback !== undefined) {
      return { modifiers: hotkey.modifiers, vk: numpadFallback };
    }
  }
  if (hotkey.fallbackVk !== undefined) {
    return { modifiers: hotkey.modifiers, vk: hotkey.fallbackVk };
  }
  return undefined;
}
