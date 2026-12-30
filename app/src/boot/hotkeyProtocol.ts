import type { WindowsHotkey } from '../lib/shared/keymap';
import { isRecord, ownPropertyOf } from '../lib/shared/objects';

export const hotkeySharedBytes = 16;
export const hotkeyCloseAskedAt = 0;
export const hotkeyThreadIdAt = 1;
export const wmHotkeyCode = 0x0312;
export const hotkeyWakeCode = 0x8009;
export const hotkeyCloseCode = 0x800a;
export const winModNoRepeat = 0x4000;
export const winPmNoRemove = 0x0000;

export type HotkeyAsk =
  | {
      readonly type: 'bind';
      readonly id: number;
      readonly slot: number;
      readonly hotkey: WindowsHotkey;
    }
  | { readonly type: 'unbind'; readonly id: number; readonly slot: number };

export type HotkeyAnswer =
  | { readonly type: 'ready' }
  | { readonly type: 'bound'; readonly id: number; readonly ok: boolean }
  | { readonly type: 'pressed'; readonly slot: number };

function windowsHotkeyFrom(value: unknown): WindowsHotkey | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const modifiers = ownPropertyOf(value, 'modifiers');
  const vk = ownPropertyOf(value, 'vk');
  const character = ownPropertyOf(value, 'character');
  const fallbackVk = ownPropertyOf(value, 'fallbackVk');
  if (typeof modifiers !== 'number') {
    return undefined;
  }
  if (typeof vk === 'number') {
    return { modifiers, vk };
  }
  if (typeof character === 'number') {
    return {
      modifiers,
      character,
      ...(typeof fallbackVk === 'number' && { fallbackVk }),
    };
  }
  return undefined;
}

export function hotkeyAskOf(value: unknown): HotkeyAsk | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const kind = ownPropertyOf(value, 'type');
  const id = ownPropertyOf(value, 'id');
  const slot = ownPropertyOf(value, 'slot');
  if (typeof id !== 'number' || typeof slot !== 'number') {
    return undefined;
  }
  if (kind === 'unbind') {
    return { type: 'unbind', id, slot };
  }
  if (kind === 'bind') {
    const hotkey = windowsHotkeyFrom(ownPropertyOf(value, 'hotkey'));
    return hotkey === undefined
      ? undefined
      : { type: 'bind', id, slot, hotkey };
  }
  return undefined;
}

export function hotkeyAnswerOf(value: unknown): HotkeyAnswer | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const kind = ownPropertyOf(value, 'type');
  if (kind === 'ready') {
    return { type: 'ready' };
  }
  if (kind === 'pressed') {
    const slot = ownPropertyOf(value, 'slot');
    return typeof slot === 'number' ? { type: 'pressed', slot } : undefined;
  }
  if (kind === 'bound') {
    const id = ownPropertyOf(value, 'id');
    const ok = ownPropertyOf(value, 'ok');
    return typeof id === 'number' && typeof ok === 'boolean'
      ? { type: 'bound', id, ok }
      : undefined;
  }
  return undefined;
}
