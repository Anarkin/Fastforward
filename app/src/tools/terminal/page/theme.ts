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

interface Disposable {
  dispose(): void;
}

interface ColorModifier {
  modifyColors(callback: (colors: ThemeColors) => void): void;
  onChangeColors?(listener: (colors: ThemeColors) => void): Disposable;
}

function colorModifierOf(terminal: unknown): ColorModifier | undefined {
  const service = propertyOf(propertyOf(terminal, '_core'), '_themeService');
  const modify = propertyOf(service, 'modifyColors');
  if (typeof modify !== 'function') {
    return undefined;
  }
  const onChange = propertyOf(service, 'onChangeColors');
  return {
    modifyColors: (callback) => {
      Reflect.apply(modify, service, [callback]);
    },
    ...(typeof onChange === 'function' && {
      onChangeColors: (listener: (colors: ThemeColors) => void): Disposable => {
        const result: unknown = Reflect.apply(onChange, service, [listener]);
        const dispose = propertyOf(result, 'dispose');
        return {
          dispose: () => {
            if (typeof dispose === 'function') {
              Reflect.apply(dispose, result, []);
            }
          },
        };
      },
    }),
  };
}

export class CursorThemeColor {
  private hidden = false;
  private saved: unknown;
  private masked: unknown;
  private syncing = false;
  private subscription: Disposable | undefined;

  constructor(private readonly terminal: unknown) {
    this.subscription = colorModifierOf(terminal)?.onChangeColors?.(
      (colors) => {
        if (!this.hidden || this.syncing) {
          return;
        }
        if (colors.cursor !== this.masked) {
          this.saved = colors.cursor;
        }
        if (colors.cursor !== colors.background) {
          this.applyMask();
        }
      },
    );
  }

  get available(): boolean {
    return colorModifierOf(this.terminal) !== undefined;
  }

  reset(): void {
    this.hidden = false;
    this.saved = undefined;
    this.masked = undefined;
  }

  dispose(): void {
    this.subscription?.dispose();
    this.subscription = undefined;
    this.reset();
  }

  private applyMask(): boolean {
    const modifier = colorModifierOf(this.terminal);
    if (modifier === undefined) {
      return false;
    }
    this.syncing = true;
    try {
      modifier.modifyColors((colors) => {
        if (this.saved === undefined) {
          this.saved = colors.cursor;
        }
        this.masked = colors.background;
        colors.cursor = colors.background;
      });
    } finally {
      this.syncing = false;
    }
    return true;
  }

  sync(hidden: boolean): boolean {
    const modifier = colorModifierOf(this.terminal);
    if (modifier === undefined) {
      return false;
    }
    this.hidden = hidden;
    if (hidden) {
      return this.applyMask();
    }
    if (this.saved !== undefined) {
      const cursor = this.saved;
      const masked = this.masked;
      this.reset();
      this.syncing = true;
      try {
        modifier.modifyColors((colors) => {
          if (colors.cursor === masked) {
            colors.cursor = cursor;
          }
        });
      } finally {
        this.syncing = false;
      }
    }
    return true;
  }
}
