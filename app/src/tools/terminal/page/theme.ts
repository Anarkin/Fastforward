import {
  filled,
  parsedColor,
  type Rgba,
} from '../../../components/cells/page/cellColors';
import { hexOf } from '../../../lib/shared/cssColor';
import { propertyOf } from '../../../lib/shared/objects';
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

interface ThemeColors {
  cursor: unknown;
  background: unknown;
}

interface ColorModifier {
  modifyColors(callback: (colors: ThemeColors) => void): void;
}

function colorModifierOf(terminal: unknown): ColorModifier | undefined {
  const service = propertyOf(propertyOf(terminal, '_core'), '_themeService');
  const modify = propertyOf(service, 'modifyColors');
  if (typeof modify !== 'function') {
    return undefined;
  }
  return {
    modifyColors: (callback) => {
      Reflect.apply(modify, service, [callback]);
    },
  };
}

export class CursorThemeColor {
  private saved: unknown;
  private masked: unknown;

  constructor(private readonly terminal: unknown) {}

  get available(): boolean {
    return colorModifierOf(this.terminal) !== undefined;
  }

  reset(): void {
    this.saved = undefined;
    this.masked = undefined;
  }

  sync(hidden: boolean): boolean {
    const modifier = colorModifierOf(this.terminal);
    if (modifier === undefined) {
      return false;
    }
    if (hidden) {
      modifier.modifyColors((colors) => {
        if (this.saved === undefined) {
          this.saved = colors.cursor;
        }
        this.masked = colors.background;
        colors.cursor = colors.background;
      });
      return true;
    }
    if (this.saved !== undefined) {
      const cursor = this.saved;
      const masked = this.masked;
      this.reset();
      modifier.modifyColors((colors) => {
        if (colors.cursor === masked) {
          colors.cursor = cursor;
        }
      });
    }
    return true;
  }
}
