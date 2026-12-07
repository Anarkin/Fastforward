import { defaultTabSize } from '../../lib/shared/tabSize';
import type { Settings } from './settings';
import {
  cursorWidthBounds,
  lineHeightBounds,
  tabSizeBounds,
} from './settingsMerge';
import type { ToolId } from '../shared/tools';
import {
  cursorVariables,
  defaultCursorLook,
} from '../../lib/shared/cursorSettings';
import {
  fileColorClass,
  fileColorValue,
  type FileColor,
} from '../../lib/shared/fileColors';

const themedTools = [
  'terminal',
  'commander',
  'git',
] as const satisfies readonly ToolId[];

function declarations(
  values: Readonly<Record<string, string>>,
  prefix: string,
  indent: string,
): string[] {
  return Object.entries(values).map(
    ([name, value]) => `${indent}--${prefix}${name}: ${value};`,
  );
}

function fileColorRules(groups: readonly FileColor[]): string[] {
  return groups.length === 0
    ? []
    : [
        ...groups.map(
          (group, index) =>
            `.${fileColorClass(index)} { --file-color: ${fileColorValue(group)}; }`,
        ),
        '',
      ];
}

const defaultLineHeight = 1.5;

function clamped(
  value: number,
  [min, max]: readonly [number, number],
  fallback: number,
  rounded = false,
): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  const sized = rounded ? Math.round(value) : value;
  return Math.min(max, Math.max(min, sized));
}

function tabSizeOf(size: number): number {
  return clamped(size, tabSizeBounds, defaultTabSize, true);
}

function lineHeightOf(height: number): number {
  return clamped(height, lineHeightBounds, defaultLineHeight);
}

function cursorWidthOf(width: number): number {
  return clamped(width, cursorWidthBounds, defaultCursorLook.width, true);
}

export function themeCss({
  fonts,
  text,
  scrolling,
  cursor,
  colors,
  tools,
}: Settings): string {
  const themed = (theme: 'light' | 'dark', indent: string) => [
    ...declarations(colors[theme], 'color-', indent),
    ...themedTools.flatMap((tool) =>
      declarations(tools[tool].colors[theme], `color-${tool}-`, indent),
    ),
  ];
  return [
    ':root {',
    '  color-scheme: light;',
    `  --font-family: ${fonts.family};`,
    `  --font-size: ${fonts.size};`,
    `  --line-height: ${lineHeightOf(fonts.lineHeight)};`,
    `  --monospace-font-family: ${fonts.monospaceFamily};`,
    `  --monospace-font-size: ${fonts.monospaceSize};`,
    `  --monospace-line-height: ${lineHeightOf(fonts.monospaceLineHeight)};`,
    `  --tab-size: ${tabSizeOf(text.tabSize)};`,
    `  --scrollbar-setting: ${scrolling.scrollbarSize};`,
    `  --scrollbar-marked-setting: ${scrolling.scrollbarSizeWithMarkers};`,
    `  ${cursorVariables.style}: ${cursor.style};`,
    `  ${cursorVariables.width}: ${cursorWidthOf(cursor.width)};`,
    `  ${cursorVariables.blink}: ${cursor.blink ? 'on' : 'off'};`,
    ...themed('light', '  '),
    '}',
    '',
    '@media (prefers-color-scheme: dark) {',
    '  :root {',
    '    color-scheme: dark;',
    ...themed('dark', '    '),
    '  }',
    '}',
    '',
    ...fileColorRules(tools.commander.fileColors),
  ].join('\n');
}
