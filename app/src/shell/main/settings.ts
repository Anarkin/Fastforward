import { appFs as fs } from '../../lib/main/appFiles';
import {
  themeColorsSchema,
  toolSettingsSchema,
  type ThemeColors,
  type ToolSettings,
} from '../shared/tools';
import { strings } from '../../lib/shared/strings';
import type { TextView } from '../shared/views';
import {
  cursorStyles,
  cursorWidthBounds,
  type CursorLook,
} from '../../lib/shared/cursorSettings';
import { isRecord } from '../../lib/shared/objects';
import { leavesOf, type Leaf } from '../../lib/shared/shapes';
import {
  count,
  flag,
  oneOf,
  record,
  text,
  type Schema,
} from '../../lib/shared/schema';

export const themes = ['auto', 'light', 'dark'] as const;

export type Theme = (typeof themes)[number];

export const lineHeightBounds = [0.5, 10] as const;

export const tabSizeBounds = [1, 16] as const;

export const wheelRowsBounds = [1, 50] as const;

export const recentFoldersBounds = [0, 50] as const;

export const tipDelayBounds = [0, 10_000] as const;

export const noticeSecondsBounds = [1, 3600] as const;

const closers: Readonly<Record<string, string>> = { '(': ')', '[': ']' };

const readsPastValue = /[\\\p{Cc}]|\/\*/u;

export function isCssValue(value: string): boolean {
  if (readsPastValue.test(value)) {
    return false;
  }
  const open: string[] = [];
  let quote: string | undefined;
  for (const character of value) {
    if (quote !== undefined) {
      quote = character === quote ? undefined : quote;
    } else if (character === '"' || character === "'") {
      quote = character;
    } else if (character in closers) {
      open.push(closers[character]);
    } else if (character === ')' || character === ']') {
      if (open.pop() !== character) {
        return false;
      }
    } else if (character === ';' || character === '{' || character === '}') {
      return false;
    }
  }
  return quote === undefined && open.length === 0;
}

interface NoticeSeconds {
  readonly leastSeconds: number;
  readonly mostSeconds: number;
}

export interface Settings {
  readonly tabs: {
    readonly recentFolders: number;
  };
  readonly windows: {
    readonly openingAnimation: boolean;
    readonly taskbarButtonPerWindow: boolean;
  };
  readonly theme: Theme;
  readonly radius: string;
  readonly dateFormat: string;
  readonly saveFolder: string;
  readonly scrolling: {
    readonly wheelRows: number;
    readonly smooth: boolean;
    readonly smoothSnap: boolean;
    readonly scrollbarSize: string;
    readonly scrollbarSizeWithMarkers: string;
  };
  readonly tooltips: {
    readonly delayMilliseconds: number;
    readonly characterDelayMilliseconds: number;
  };
  readonly notices: {
    readonly info: NoticeSeconds;
    readonly error: NoticeSeconds;
  };
  readonly cursor: CursorLook;
  readonly text: TextView & { readonly tabSize: number };
  readonly tools: ToolSettings;
  readonly fonts: {
    readonly family: string;
    readonly size: string;
    readonly lineHeight: number;
    readonly monospaceFamily: string;
    readonly monospaceSize: string;
    readonly monospaceLineHeight: number;
  };
  readonly colors: ThemeColors;
}

const bounded = ([min, max]: readonly [number, number]): Schema<number> =>
  count({ min, max });

const boundedInt = ([min, max]: readonly [number, number]): Schema<number> =>
  count({ min, max, integer: true });

const cssValueSchema: Schema<string> = {
  decode: (value) =>
    typeof value === 'string' && isCssValue(value) ? value : undefined,
  encode: (value) => (isCssValue(value) ? value : undefined),
  shape: { kind: 'text' },
};

const noticeSecondsSchema: Schema<NoticeSeconds> = record(
  {
    leastSeconds: bounded(noticeSecondsBounds),
    mostSeconds: bounded(noticeSecondsBounds),
  },
  { strict: true },
);

const settingsSchema: Schema<Settings> = record(
  {
    tabs: record(
      { recentFolders: boundedInt(recentFoldersBounds) },
      { strict: true },
    ),
    windows: record(
      {
        openingAnimation: flag(),
        taskbarButtonPerWindow: flag(),
      },
      { strict: true },
    ),
    theme: oneOf(themes),
    radius: cssValueSchema,
    dateFormat: text(),
    saveFolder: text(),
    scrolling: record(
      {
        wheelRows: boundedInt(wheelRowsBounds),
        smooth: flag(),
        smoothSnap: flag(),
        scrollbarSize: cssValueSchema,
        scrollbarSizeWithMarkers: cssValueSchema,
      },
      { strict: true },
    ),
    tooltips: record(
      {
        delayMilliseconds: boundedInt(tipDelayBounds),
        characterDelayMilliseconds: boundedInt(tipDelayBounds),
      },
      { strict: true },
    ),
    notices: record(
      {
        info: noticeSecondsSchema,
        error: noticeSecondsSchema,
      },
      { strict: true },
    ),
    cursor: record(
      {
        style: oneOf(cursorStyles),
        width: boundedInt(cursorWidthBounds),
        blink: flag(),
      },
      { strict: true },
    ),
    text: record(
      {
        wordWrap: flag(),
        showWhitespace: flag(),
        highlightSyntax: flag(),
        highlightOccurrences: flag(),
        tabSize: boundedInt(tabSizeBounds),
      },
      { strict: true },
    ),
    tools: toolSettingsSchema(cssValueSchema),
    fonts: record(
      {
        family: cssValueSchema,
        size: cssValueSchema,
        lineHeight: bounded(lineHeightBounds),
        monospaceFamily: cssValueSchema,
        monospaceSize: cssValueSchema,
        monospaceLineHeight: bounded(lineHeightBounds),
      },
      { strict: true },
    ),
    colors: themeColorsSchema(cssValueSchema),
  },
  { strict: true },
);

export function settingLeaves(defaults: Settings): readonly Leaf[] {
  return settingsSchema.shape === undefined
    ? []
    : leavesOf(settingsSchema.shape, defaults);
}

export function readDefaults(file: string): Settings {
  const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!isRecord(parsed)) {
    throw new Error(strings.errors.notObject(file));
  }
  const settings = settingsSchema.decode(parsed);
  if (settings === undefined) {
    throw new Error(strings.errors.invalidSettings(file));
  }
  return settings;
}
