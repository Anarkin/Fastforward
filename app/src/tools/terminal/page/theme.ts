import {
  filled,
  parsedColor,
  type Rgba,
} from '../../../components/cells/page/cellColors';
import { hexOf } from '../../../lib/shared/cssColor';
import type { ITheme } from '@xterm/xterm';

const themeColors = {
  background: 'var(--color-terminal-background)',
  foreground: 'var(--color-terminal-foreground)',
  cursor: 'var(--color-cursor)',
  cursorAccent: 'var(--color-cursor-text)',
  selectionBackground: 'var(--color-terminal-selection)',
  black: 'var(--color-terminal-normal-black)',
  red: 'var(--color-terminal-normal-red)',
  green: 'var(--color-terminal-normal-green)',
  yellow: 'var(--color-terminal-normal-yellow)',
  blue: 'var(--color-terminal-normal-blue)',
  magenta: 'var(--color-terminal-normal-magenta)',
  cyan: 'var(--color-terminal-normal-cyan)',
  white: 'var(--color-terminal-normal-white)',
  brightBlack: 'var(--color-terminal-bright-black)',
  brightRed: 'var(--color-terminal-bright-red)',
  brightGreen: 'var(--color-terminal-bright-green)',
  brightYellow: 'var(--color-terminal-bright-yellow)',
  brightBlue: 'var(--color-terminal-bright-blue)',
  brightMagenta: 'var(--color-terminal-bright-magenta)',
  brightCyan: 'var(--color-terminal-bright-cyan)',
  brightWhite: 'var(--color-terminal-bright-white)',
} as const satisfies Partial<Record<keyof ITheme, string>>;

export function terminalTheme(resolve: (color: string) => string): ITheme {
  return Object.fromEntries(
    Object.entries(themeColors).map(([name, color]) => [name, resolve(color)]),
  );
}

export function withHiddenCursor(theme: ITheme): ITheme {
  const { cursor: _was, ...rest } = theme;
  return {
    ...rest,
    ...(theme.background !== undefined && { cursor: theme.background }),
  };
}

const colorFunction = /^(?:rgba?|color)\(/;

export function opaqueHexOf(color: string, under: Rgba): string | undefined {
  if (!colorFunction.test(color)) {
    return undefined;
  }
  return hexOf(filled(under, parsedColor(color)));
}
