export interface Binding<Value> {
  readonly group: string | undefined;
  readonly action: string;
  readonly keys: Readonly<Record<string, Value>>;
  readonly repeats: boolean;
  readonly fields: boolean;
  readonly dialogs: boolean;
}

export function bind<const Value>(
  group: string | undefined,
  action: string,
  keys: Readonly<Record<string, Value>>,
  { repeats = false, fields = false, dialogs = false } = {},
): Binding<Value> {
  return { group, action, keys, repeats, fields, dialogs };
}

export interface Modifiers {
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
}

export interface KeyPress extends Modifiers {
  readonly key: string;
  readonly code?: string;
  readonly repeat?: boolean;
  readonly defaultPrevented?: boolean;
  readonly isComposing?: boolean;
  readonly nativeEvent?: { readonly isComposing?: boolean };
  readonly keyCode?: number;
}

export interface Click extends Modifiers {
  readonly button: number;
}

interface Combo {
  readonly key: string;
  readonly mod: boolean;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
}

export function comboOf(keys: string): Combo {
  const parts = keys.endsWith('++')
    ? [...keys.slice(0, -2).split('+'), 'Plus']
    : keys.split('+');
  const key = parts.pop() ?? '';
  return {
    key,
    mod: parts.includes('Mod'),
    ctrl: parts.includes('Ctrl'),
    meta: parts.includes('Meta'),
    alt: parts.includes('Alt'),
    shift: parts.includes('Shift'),
  };
}

const buttons: Readonly<Record<string, number>> = {
  Click: 0,
  Drag: 0,
  MiddleClick: 1,
  MiddleDrag: 1,
  RightClick: 2,
  BackButton: 3,
  ForwardButton: 4,
};

const pointerKeys = new Set(['Wheel', 'Hover']);

const modifierKeys = new Set(['Alt', 'AltGraph', 'Control', 'Shift', 'Meta']);

const signs: Readonly<Record<string, string>> = {
  Plus: '+',
  Minus: '-',
  Asterisk: '*',
};

const named: Readonly<Record<string, string>> = { Space: ' ', ...signs };

const caretKeys = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
  'Backspace',
  'Delete',
]);

function isLetter(key: string): boolean {
  return /^[A-Z]$/.test(key);
}

function letterOf(press: KeyPress): string {
  return /^[a-z]$/i.test(press.key) || !/^Key[A-Z]$/.test(press.code ?? '')
    ? press.key.toUpperCase()
    : (press.code ?? '').slice(3);
}

function shiftMatters(key: string): boolean {
  return (
    isLetter(key) || (key.length > 1 && !(key in signs) && key !== anyDigit)
  );
}

let macKeys = false;
let windowsKeys = false;

export function setKeyPlatform(platform: string): void {
  macKeys = platform === 'darwin';
  windowsKeys = platform === 'win32';
}

export function usesMacKeys(): boolean {
  return macKeys;
}

export function usesWindowsKeys(): boolean {
  return windowsKeys;
}

function modifiersMatch(combo: Combo, held: Modifiers): boolean {
  const wantCtrl = combo.ctrl || (combo.mod && !macKeys);
  const wantMeta = combo.meta || (combo.mod && macKeys);
  return (
    held.ctrlKey === wantCtrl &&
    held.metaKey === wantMeta &&
    held.altKey === combo.alt &&
    (combo.shift ? held.shiftKey : !shiftMatters(combo.key) || !held.shiftKey)
  );
}

const anyLetter = 'Letter';

const anyDigit = 'Digit';

export function letterTyped(press: KeyPress): string | undefined {
  const letter = letterOf(press);
  return isLetter(letter) ? letter.toLowerCase() : undefined;
}

export function digitTyped(press: KeyPress): number | undefined {
  return /^[0-9]$/.test(press.key) ? Number(press.key) : undefined;
}

interface SignKeys {
  readonly typed: readonly string[];
  readonly windows: readonly number[];
  readonly codes: readonly string[];
}

const heldSigns: Readonly<Record<string, SignKeys>> = {
  Plus: {
    typed: ['+', '='],
    windows: [187, 107],
    codes: ['Equal', 'NumpadAdd'],
  },
  Minus: {
    typed: ['-'],
    windows: [189, 109],
    codes: ['Minus', 'NumpadSubtract'],
  },
};

function signPressed(
  { typed, windows, codes }: SignKeys,
  press: KeyPress,
): boolean {
  if (windowsKeys && press.keyCode) {
    return windows.includes(press.keyCode);
  }
  return (
    typed.includes(press.key) ||
    (macKeys && press.altKey && codes.includes(press.code ?? ''))
  );
}

function keyMatches(combo: Combo, press: KeyPress): boolean {
  if (combo.key === anyLetter) {
    return letterTyped(press) !== undefined;
  }
  if (combo.key === anyDigit) {
    return digitTyped(press) !== undefined;
  }
  const held = combo.mod || combo.alt ? heldSigns[combo.key] : undefined;
  if (held !== undefined) {
    return (
      signPressed(held, press) &&
      !(combo.key === 'Minus' && !combo.shift && press.shiftKey)
    );
  }
  return isLetter(combo.key)
    ? letterOf(press) === combo.key
    : press.key === (named[combo.key] ?? combo.key);
}

const fieldShortcuts = new Set(['A', 'C', 'X', 'V', 'Z', 'Y']);

const fieldShortcut = ({ key, mod, ctrl, meta, alt, shift }: Combo) =>
  mod &&
  !ctrl &&
  !meta &&
  !alt &&
  fieldShortcuts.has(key.toUpperCase()) &&
  (!shift || key.toUpperCase() === 'Z');

function editsField(combo: Combo): boolean {
  if (fieldShortcut(combo)) {
    return true;
  }
  return (
    !combo.ctrl &&
    !combo.meta &&
    (caretKeys.has(combo.key) ||
      (!combo.mod &&
        (isLetter(combo.key) ||
          combo.key === anyLetter ||
          combo.key === anyDigit ||
          combo.key.length === 1 ||
          combo.key === 'Space')))
  );
}

export function pressed<Value>(
  binding: Binding<Value>,
  press: KeyPress,
  inField: boolean,
): Value | undefined {
  if (
    press.defaultPrevented === true ||
    press.isComposing === true ||
    press.nativeEvent?.isComposing === true ||
    press.key === composingKey ||
    press.keyCode === 229 ||
    (press.repeat === true && !binding.repeats)
  ) {
    return undefined;
  }
  for (const [keys, value] of Object.entries(binding.keys)) {
    const combo = comboOf(keys);
    if (
      !(combo.key in buttons) &&
      !pointerKeys.has(combo.key) &&
      keyMatches(combo, press) &&
      modifiersMatch(combo, press) &&
      !(inField && !binding.fields && editsField(combo))
    ) {
      return value;
    }
  }
  return undefined;
}

export function releasedKey<Value>(
  binding: Binding<Value>,
  press: KeyPress,
): Value | undefined {
  for (const [keys, value] of Object.entries(binding.keys)) {
    const combo = comboOf(keys);
    if (
      !(combo.key in buttons) &&
      !pointerKeys.has(combo.key) &&
      keyMatches(combo, press)
    ) {
      return value;
    }
  }
  return undefined;
}

export function clicked<Value>(
  binding: Binding<Value>,
  click: Click,
): Value | undefined {
  for (const [keys, value] of Object.entries(binding.keys)) {
    const combo = comboOf(keys);
    if (buttons[combo.key] === click.button && modifiersMatch(combo, click)) {
      return value;
    }
  }
  return undefined;
}

function pointed<Value>(
  binding: Binding<Value>,
  key: string,
  held: Modifiers,
): Value | undefined {
  for (const [keys, value] of Object.entries(binding.keys)) {
    const combo = comboOf(keys);
    if (combo.key === key && modifiersMatch(combo, held)) {
      return value;
    }
  }
  return undefined;
}

export function wheeled<Value>(
  binding: Binding<Value>,
  wheel: Modifiers,
): Value | undefined {
  return pointed(binding, 'Wheel', wheel);
}

export function hovered<Value>(
  binding: Binding<Value>,
  pointer: Modifiers,
): Value | undefined {
  return pointed(binding, 'Hover', pointer);
}

export function shortcutOf(
  binding: Binding<unknown>,
  by: 'pointer' | 'keyboard',
): string | undefined {
  return Object.keys(binding.keys).find((keys) => {
    const { key } = comboOf(keys);
    return (key in buttons || pointerKeys.has(key)) === (by === 'pointer');
  });
}

export function isPointerKey(key: string): boolean {
  return key in buttons || pointerKeys.has(key);
}

export function keysOf<Value>(
  binding: Binding<Value>,
  way?: Value,
): string | undefined {
  const keys = Object.entries(binding.keys)
    .filter(([, bound]) => way === undefined || bound === way)
    .map(([key]) => key);
  return keys.length > 0 ? keys.join(' ') : undefined;
}

export function modifierKey(press: KeyPress): boolean {
  return modifierKeys.has(press.key);
}

const composingKey = 'Process';

export function composes(event: object): boolean {
  return (
    ('isComposing' in event && event.isComposing === true) ||
    ('key' in event && event.key === composingKey)
  );
}

const rightButton = 2;

export function menuFromKeyboard(event: {
  readonly button: number;
  readonly ctrlKey?: boolean;
  readonly pointerType?: string;
}): boolean {
  if (event.button === rightButton) {
    return false;
  }
  if (event.pointerType !== undefined && event.pointerType !== '') {
    return false;
  }
  return event.ctrlKey !== true;
}

export function pressedAlone(press: Modifiers): boolean {
  return !press.ctrlKey && !press.metaKey && !press.altKey;
}

export function wheeledAlone(wheel: Modifiers): boolean {
  return pressedAlone(wheel) && !wheel.shiftKey;
}

export function controlled(held: Pick<Modifiers, 'ctrlKey'>): boolean {
  return held.ctrlKey;
}

const mostPinched = 30;

export function pinches(
  wheel: Pick<Modifiers, 'ctrlKey'> & { readonly deltaY: number },
  controlHeld: boolean,
): boolean {
  return (
    controlled(wheel) && !controlHeld && Math.abs(wheel.deltaY) < mostPinched
  );
}

export function released(pointer: { readonly buttons: number }): boolean {
  return pointer.buttons === 0;
}

export function pressOfInput(input: {
  readonly key: string;
  readonly code: string;
  readonly control: boolean;
  readonly meta: boolean;
  readonly alt: boolean;
  readonly shift: boolean;
  readonly isAutoRepeat: boolean;
  readonly isComposing?: boolean;
}): KeyPress {
  return {
    key: input.key,
    code: input.code,
    ctrlKey: input.control,
    metaKey: input.meta,
    altKey: input.alt,
    shiftKey: input.shift,
    repeat: input.isAutoRepeat,
    ...(input.isComposing !== undefined && { isComposing: input.isComposing }),
  };
}

export const winModAlt = 0x0001;
export const winModControl = 0x0002;
export const winModShift = 0x0004;
const winModWin = 0x0008;

export const macModCmd = 0x0100;
export const macModShift = 0x0200;
export const macModOption = 0x0800;
export const macModControl = 0x1000;
export const macIsoSectionKeyCode = 0x0a;
export const macAnsiGraveKeyCode = 0x32;

export interface WindowsHotkey {
  readonly modifiers: number;
  readonly vk?: number;
  readonly character?: number;
  readonly fallbackVk?: number;
}

export interface MacHotkey {
  readonly modifiers: number;
  readonly virtualKey?: number;
  readonly isoSection?: true;
  readonly character?: number;
  readonly fallbackVirtualKey?: number;
}

const modifierAliases: Readonly<
  Record<string, 'Mod' | 'Ctrl' | 'Meta' | 'Alt' | 'Shift'>
> = {
  mod: 'Mod',
  cmdorctrl: 'Mod',
  commandorcontrol: 'Mod',
  ctrl: 'Ctrl',
  control: 'Ctrl',
  meta: 'Meta',
  cmd: 'Meta',
  command: 'Meta',
  super: 'Meta',
  win: 'Meta',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
};

const keyAliases: Readonly<Record<string, string>> = {
  esc: 'Escape',
  escape: 'Escape',
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  space: 'Space',
  backspace: 'Backspace',
  del: 'Delete',
  delete: 'Delete',
  ins: 'Insert',
  insert: 'Insert',
  home: 'Home',
  end: 'End',
  pgup: 'PageUp',
  pageup: 'PageUp',
  pgdn: 'PageDown',
  pagedown: 'PageDown',
  up: 'ArrowUp',
  arrowup: 'ArrowUp',
  down: 'ArrowDown',
  arrowdown: 'ArrowDown',
  left: 'ArrowLeft',
  arrowleft: 'ArrowLeft',
  right: 'ArrowRight',
  arrowright: 'ArrowRight',
  prtsc: 'PrintScreen',
  printscreen: 'PrintScreen',
  intlbackslash: 'Oem102',
  oem102: 'Oem102',
  oem_102: 'Oem102',
  plus: 'Plus',
  '+': 'Plus',
  minus: 'Minus',
  '-': 'Minus',
  asterisk: 'Asterisk',
  '*': 'Asterisk',
};

function normalizeKeyToken(raw: string): string | undefined {
  const token = raw.trim();
  if (token === '' || token.toLowerCase() in modifierAliases) {
    return undefined;
  }
  const alias = keyAliases[token.toLowerCase()];
  if (alias !== undefined) {
    return alias;
  }
  const fnMatch = /^f([1-9]|1\d|2[0-4])$/i.exec(token);
  if (fnMatch !== null) {
    return `F${fnMatch[1]}`;
  }
  if (token.length === 1) {
    const upper = token.toUpperCase();
    return upper.length === 1 ? upper : token;
  }
  return undefined;
}

export function normalizedShortcut(raw: string): string | undefined {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return undefined;
  }
  const tokens = /\+\s*\+$/.test(trimmed)
    ? [...trimmed.replace(/\+\s*\+$/, '').split('+'), '+']
    : trimmed.split('+');
  const key = normalizeKeyToken(tokens.pop() ?? '');
  if (key === undefined) {
    return undefined;
  }
  const seen = new Set<'Mod' | 'Ctrl' | 'Meta' | 'Alt' | 'Shift'>();
  for (const part of tokens) {
    const mapped = modifierAliases[part.trim().toLowerCase()];
    if (mapped === undefined) {
      return undefined;
    }
    seen.add(mapped);
  }
  return [
    ...(seen.has('Mod') ? ['Mod'] : []),
    ...(seen.has('Ctrl') ? ['Ctrl'] : []),
    ...(seen.has('Meta') ? ['Meta'] : []),
    ...(seen.has('Alt') ? ['Alt'] : []),
    ...(seen.has('Shift') ? ['Shift'] : []),
    key,
  ].join('+');
}

const windowsNamedVks: Readonly<Record<string, number>> = {
  Backspace: 0x08,
  Tab: 0x09,
  Enter: 0x0d,
  Escape: 0x1b,
  Space: 0x20,
  PageUp: 0x21,
  PageDown: 0x22,
  End: 0x23,
  Home: 0x24,
  ArrowLeft: 0x25,
  ArrowUp: 0x26,
  ArrowRight: 0x27,
  ArrowDown: 0x28,
  PrintScreen: 0x2c,
  Insert: 0x2d,
  Delete: 0x2e,
  Oem102: 0xe2,
};

const windowsPunctuationFallbacks: Readonly<
  Record<string, { readonly character: number; readonly fallbackVk: number }>
> = {
  Plus: { character: '+'.charCodeAt(0), fallbackVk: 0xbb },
  '=': { character: '='.charCodeAt(0), fallbackVk: 0xbb },
  ',': { character: ','.charCodeAt(0), fallbackVk: 0xbc },
  Minus: { character: '-'.charCodeAt(0), fallbackVk: 0xbd },
  '.': { character: '.'.charCodeAt(0), fallbackVk: 0xbe },
  '/': { character: '/'.charCodeAt(0), fallbackVk: 0xbf },
  '`': { character: '`'.charCodeAt(0), fallbackVk: 0xc0 },
  '[': { character: '['.charCodeAt(0), fallbackVk: 0xdb },
  '\\': { character: '\\'.charCodeAt(0), fallbackVk: 0xdc },
  ']': { character: ']'.charCodeAt(0), fallbackVk: 0xdd },
  "'": { character: "'".charCodeAt(0), fallbackVk: 0xde },
  ';': { character: ';'.charCodeAt(0), fallbackVk: 0xba },
  Asterisk: { character: '*'.charCodeAt(0), fallbackVk: 0x6a },
};

export function windowsHotkeyOf(raw: string): WindowsHotkey | undefined {
  const canonical = normalizedShortcut(raw);
  if (canonical === undefined) {
    return undefined;
  }
  const combo = comboOf(canonical);
  const modifiers =
    (combo.mod || combo.ctrl ? winModControl : 0) |
    (combo.alt ? winModAlt : 0) |
    (combo.shift ? winModShift : 0) |
    (combo.meta ? winModWin : 0);
  const namedVk = windowsNamedVks[combo.key];
  if (namedVk !== undefined) {
    return { modifiers, vk: namedVk };
  }
  const punctuation = windowsPunctuationFallbacks[combo.key];
  if (punctuation !== undefined) {
    return {
      modifiers,
      character: punctuation.character,
      fallbackVk: punctuation.fallbackVk,
    };
  }
  if (/^[A-Z0-9]$/.test(combo.key)) {
    return { modifiers, vk: combo.key.charCodeAt(0) };
  }
  const fnMatch = /^F([1-9]|1\d|2[0-4])$/.exec(combo.key);
  if (fnMatch !== null) {
    return { modifiers, vk: 0x70 + Number(fnMatch[1]) - 1 };
  }
  if (combo.key.length === 1) {
    return { modifiers, character: combo.key.toLowerCase().charCodeAt(0) };
  }
  return undefined;
}

const macNamedKeyCodes: Readonly<Record<string, number>> = {
  Backspace: 0x33,
  Tab: 0x30,
  Enter: 0x24,
  Escape: 0x35,
  Space: 0x31,
  PageUp: 0x74,
  PageDown: 0x79,
  End: 0x77,
  Home: 0x73,
  ArrowLeft: 0x7b,
  ArrowUp: 0x7e,
  ArrowRight: 0x7c,
  ArrowDown: 0x7d,
  Delete: 0x75,
  F1: 0x7a,
  F2: 0x78,
  F3: 0x63,
  F4: 0x76,
  F5: 0x60,
  F6: 0x61,
  F7: 0x62,
  F8: 0x64,
  F9: 0x65,
  F10: 0x6d,
  F11: 0x67,
  F12: 0x6f,
  F13: 0x69,
  F14: 0x6b,
  F15: 0x71,
  F16: 0x6a,
  F17: 0x40,
  F18: 0x4f,
  F19: 0x50,
  F20: 0x5a,
};

const macAnsiCharFallbacks: Readonly<
  Record<
    string,
    { readonly character: number; readonly fallbackKeyCode: number }
  >
> = {
  A: { character: 'a'.charCodeAt(0), fallbackKeyCode: 0x00 },
  S: { character: 's'.charCodeAt(0), fallbackKeyCode: 0x01 },
  D: { character: 'd'.charCodeAt(0), fallbackKeyCode: 0x02 },
  F: { character: 'f'.charCodeAt(0), fallbackKeyCode: 0x03 },
  H: { character: 'h'.charCodeAt(0), fallbackKeyCode: 0x04 },
  G: { character: 'g'.charCodeAt(0), fallbackKeyCode: 0x05 },
  Z: { character: 'z'.charCodeAt(0), fallbackKeyCode: 0x06 },
  X: { character: 'x'.charCodeAt(0), fallbackKeyCode: 0x07 },
  C: { character: 'c'.charCodeAt(0), fallbackKeyCode: 0x08 },
  V: { character: 'v'.charCodeAt(0), fallbackKeyCode: 0x09 },
  B: { character: 'b'.charCodeAt(0), fallbackKeyCode: 0x0b },
  Q: { character: 'q'.charCodeAt(0), fallbackKeyCode: 0x0c },
  W: { character: 'w'.charCodeAt(0), fallbackKeyCode: 0x0d },
  E: { character: 'e'.charCodeAt(0), fallbackKeyCode: 0x0e },
  R: { character: 'r'.charCodeAt(0), fallbackKeyCode: 0x0f },
  Y: { character: 'y'.charCodeAt(0), fallbackKeyCode: 0x10 },
  T: { character: 't'.charCodeAt(0), fallbackKeyCode: 0x11 },
  '1': { character: '1'.charCodeAt(0), fallbackKeyCode: 0x12 },
  '2': { character: '2'.charCodeAt(0), fallbackKeyCode: 0x13 },
  '3': { character: '3'.charCodeAt(0), fallbackKeyCode: 0x14 },
  '4': { character: '4'.charCodeAt(0), fallbackKeyCode: 0x15 },
  '6': { character: '6'.charCodeAt(0), fallbackKeyCode: 0x16 },
  '5': { character: '5'.charCodeAt(0), fallbackKeyCode: 0x17 },
  '=': { character: '='.charCodeAt(0), fallbackKeyCode: 0x18 },
  Plus: { character: '+'.charCodeAt(0), fallbackKeyCode: 0x18 },
  '9': { character: '9'.charCodeAt(0), fallbackKeyCode: 0x19 },
  '7': { character: '7'.charCodeAt(0), fallbackKeyCode: 0x1a },
  Minus: { character: '-'.charCodeAt(0), fallbackKeyCode: 0x1b },
  '8': { character: '8'.charCodeAt(0), fallbackKeyCode: 0x1c },
  '0': { character: '0'.charCodeAt(0), fallbackKeyCode: 0x1d },
  ']': { character: ']'.charCodeAt(0), fallbackKeyCode: 0x1e },
  O: { character: 'o'.charCodeAt(0), fallbackKeyCode: 0x1f },
  U: { character: 'u'.charCodeAt(0), fallbackKeyCode: 0x20 },
  '[': { character: '['.charCodeAt(0), fallbackKeyCode: 0x21 },
  I: { character: 'i'.charCodeAt(0), fallbackKeyCode: 0x22 },
  P: { character: 'p'.charCodeAt(0), fallbackKeyCode: 0x23 },
  L: { character: 'l'.charCodeAt(0), fallbackKeyCode: 0x25 },
  J: { character: 'j'.charCodeAt(0), fallbackKeyCode: 0x26 },
  "'": { character: "'".charCodeAt(0), fallbackKeyCode: 0x27 },
  K: { character: 'k'.charCodeAt(0), fallbackKeyCode: 0x28 },
  ';': { character: ';'.charCodeAt(0), fallbackKeyCode: 0x29 },
  '\\': { character: '\\'.charCodeAt(0), fallbackKeyCode: 0x2a },
  ',': { character: ','.charCodeAt(0), fallbackKeyCode: 0x2b },
  '/': { character: '/'.charCodeAt(0), fallbackKeyCode: 0x2c },
  N: { character: 'n'.charCodeAt(0), fallbackKeyCode: 0x2d },
  M: { character: 'm'.charCodeAt(0), fallbackKeyCode: 0x2e },
  '.': { character: '.'.charCodeAt(0), fallbackKeyCode: 0x2f },
  '`': { character: '`'.charCodeAt(0), fallbackKeyCode: macAnsiGraveKeyCode },
  Asterisk: { character: '*'.charCodeAt(0), fallbackKeyCode: 0x43 },
};

export function macHotkeyOf(raw: string): MacHotkey | undefined {
  const canonical = normalizedShortcut(raw);
  if (canonical === undefined) {
    return undefined;
  }
  const combo = comboOf(canonical);
  const modifiers =
    (combo.mod || combo.meta ? macModCmd : 0) |
    (combo.ctrl ? macModControl : 0) |
    (combo.alt ? macModOption : 0) |
    (combo.shift ? macModShift : 0);
  if (combo.key === 'Oem102') {
    return { modifiers, isoSection: true };
  }
  const namedKeyCode = macNamedKeyCodes[combo.key];
  if (namedKeyCode !== undefined) {
    return { modifiers, virtualKey: namedKeyCode };
  }
  const mapped = macAnsiCharFallbacks[combo.key];
  if (mapped !== undefined) {
    return {
      modifiers,
      character: mapped.character,
      fallbackVirtualKey: mapped.fallbackKeyCode,
    };
  }
  if (combo.key.length === 1) {
    return { modifiers, character: combo.key.toLowerCase().charCodeAt(0) };
  }
  return undefined;
}

const electronKeyNames: Readonly<Record<string, string>> = {
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Plus: 'Plus',
  Minus: '-',
  Asterisk: 'nummult',
  Space: 'Space',
};

export function electronAcceleratorOf(
  raw: string,
  platform: string,
): string | undefined {
  const canonical = normalizedShortcut(raw);
  if (canonical === undefined) {
    return undefined;
  }
  const combo = comboOf(canonical);
  const key = electronKeyNames[combo.key] ?? combo.key;
  if (combo.key === 'Oem102' || !/^[\x20-\x7e]+$/.test(key)) {
    return undefined;
  }
  return [
    ...(combo.mod ? ['CommandOrControl'] : []),
    ...(combo.ctrl ? ['Control'] : []),
    ...(combo.meta ? [platform === 'darwin' ? 'Command' : 'Super'] : []),
    ...(combo.alt ? ['Alt'] : []),
    ...(combo.shift ? ['Shift'] : []),
    key,
  ].join('+');
}
