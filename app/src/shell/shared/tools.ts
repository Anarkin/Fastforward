import type { Sentence } from '../../lib/shared/sentences';
import {
  count,
  dictionary,
  flag,
  list,
  oneOf,
  record,
  text,
  type Schema,
} from '../../lib/shared/schema';
import type { GitToHost, GitToWebview } from '../../tools/git/shared/protocol';
import { diffLayouts } from '../../components/diff/shared/protocol';
import {
  autoFetchMinutesBounds,
  isColumnWidths as isGitColumnWidths,
  type GitSettings,
} from '../../tools/git/shared/settings';
import type { DiffSettings } from '../../components/diff/shared/settings';
import {
  editorCharsets,
  editorEndings,
  indentSizeBounds,
  indentStyles,
  type EditorSettings,
} from '../../tools/editor/shared/settings';
import type { ImageView } from './views';
import type {
  CommanderDrop,
  CommanderToHost,
  CommanderToWebview,
} from '../../tools/commander/shared/protocol';
import { maxColumnWidth } from '../../tools/commander/shared/columnWidths';
import {
  normalizePreset,
  renamePresetListSchema,
  type RenamePreset,
} from '../../tools/commander/shared/changeFiles';
import { type CommanderSettings } from '../../tools/commander/shared/settings';
import { fileColorProblems } from '../../tools/commander/shared/fileColors';
import {
  groupStandIns,
  type FileColor,
  type GroupStandIn,
} from '../../lib/shared/fileColors';
import { sortColumns } from '../../tools/commander/shared/sorts';
import type {
  EditorToHost,
  EditorToWebview,
} from '../../tools/editor/shared/protocol';
import type {
  DiffToHost,
  DiffToWebview,
} from '../../tools/diff/shared/protocol';
import type {
  CanvasDrop,
  CanvasToHost,
  CanvasToWebview,
} from '../../tools/canvas/shared/protocol';
import type { CanvasSettings } from '../../tools/canvas/shared/settings';
import type {
  ViewerToHost,
  ViewerToWebview,
} from '../../tools/viewer/shared/protocol';
import type {
  TerminalToHost,
  TerminalToWebview,
} from '../../tools/terminal/shared/protocol';
import {
  contrastRatioBounds,
  scrollbackBounds,
  type TerminalSettings,
} from '../../tools/terminal/shared/settings';

export const tools = [
  'terminal',
  'commander',
  'git',
  'viewer',
  'editor',
  'canvas',
  'diff',
] as const;

export type ToolId = (typeof tools)[number];

export const folderTools = [
  'terminal',
  'commander',
  'git',
] as const satisfies readonly ToolId[];

export const toolSections = [
  'terminal',
  'commander',
  'git',
  'viewer',
  'diff',
  'editor',
  'canvas',
] as const;

export type ToolSection = (typeof toolSections)[number];

export const confirmsClose: Readonly<Record<ToolId, boolean>> = {
  terminal: true,
  commander: false,
  git: false,
  viewer: false,
  editor: false,
  canvas: false,
  diff: false,
};

export function isTool(value: unknown): value is ToolId {
  return tools.some((tool) => tool === value);
}

interface ToolMessages {
  readonly terminal: {
    readonly toHost: TerminalToHost;
    readonly toWebview: TerminalToWebview;
  };
  readonly commander: {
    readonly toHost: CommanderToHost;
    readonly toWebview: CommanderToWebview;
  };
  readonly git: {
    readonly toHost: GitToHost;
    readonly toWebview: GitToWebview;
  };
  readonly viewer: {
    readonly toHost: ViewerToHost;
    readonly toWebview: ViewerToWebview;
  };
  readonly editor: {
    readonly toHost: EditorToHost;
    readonly toWebview: EditorToWebview;
  };
  readonly canvas: {
    readonly toHost: CanvasToHost;
    readonly toWebview: CanvasToWebview;
  };
  readonly diff: {
    readonly toHost: DiffToHost;
    readonly toWebview: DiffToWebview;
  };
}

export type ToolToHost = {
  readonly [K in ToolId]: {
    readonly type: 'tool';
    readonly tool: K;
    readonly message: ToolMessages[K]['toHost'];
  };
}[ToolId];

export type ToolToWebview = {
  readonly [K in ToolId]: {
    readonly type: 'tool';
    readonly tool: K;
    readonly message: ToolMessages[K]['toWebview'];
  };
}[ToolId];

export type ToHostOf<K extends ToolId> = ToolMessages[K]['toHost'];

export type ToWebviewOfTool<K extends ToolId> = ToolMessages[K]['toWebview'];

interface DropMessages {
  readonly commander: CommanderDrop;
  readonly canvas: CanvasDrop;
}

export type DropToolId = keyof DropMessages;

export type DropMessageOf<K extends DropToolId> = DropMessages[K];

export type DropFiles<DroppedFile = unknown> = <K extends DropToolId>(
  files: readonly DroppedFile[],
  tool: K,
  message: DropMessageOf<K>,
) => void;

export interface ThemeColors {
  readonly light: Readonly<Record<string, string>>;
  readonly dark: Readonly<Record<string, string>>;
}

interface Themed {
  readonly colors: ThemeColors;
}

export interface ToolSettings {
  readonly commander: CommanderSettings & Themed;
  readonly viewer: ImageView;
  readonly diff: DiffSettings;
  readonly editor: EditorSettings;
  readonly canvas: CanvasSettings;
  readonly git: GitSettings & Themed;
  readonly terminal: TerminalSettings & Themed;
}

export type SettingPath<T> = T extends readonly (infer Item)[]
  ? Item extends object
    ? `[]` | `[].${SettingPath<Item>}`
    : never
  : T extends object
    ? string extends keyof T
      ? never
      : {
          [K in keyof T & string]:
            | K
            | (T[K] extends readonly (infer Item)[]
                ? Item extends object
                  ? `${K}[].${SettingPath<Item>}`
                  : never
                : T[K] extends object
                  ? string extends keyof T[K]
                    ? never
                    : `${K}.${SettingPath<T[K]>}`
                  : never);
        }[keyof T & string]
    : never;

type ToolSettingPath = `tools.${SettingPath<ToolSettings>}`;

export const toolSettingChoices: ReadonlyMap<string, readonly string[]> =
  new Map<string, readonly string[]>([
    ['tools.diff.diffLayout', diffLayouts],
    ['tools.editor.endOfLine', editorEndings],
    ['tools.editor.charset', editorCharsets],
    ['tools.editor.indentStyle', indentStyles],
    ['tools.commander.sort.left.column', sortColumns],
    ['tools.commander.sort.right.column', sortColumns],
  ] satisfies readonly (readonly [ToolSettingPath, readonly string[]])[]);

export const toolSettingListKinds: ReadonlyMap<string, 'string'> = new Map([
  ['tools.terminal.shellArgs', 'string'],
  ['tools.commander.bookmarks', 'string'],
] satisfies readonly (readonly [ToolSettingPath, 'string'])[]);

export const toolSettingStandIns: ReadonlyMap<string, readonly string[]> =
  new Map<string, readonly string[]>([
    ['tools.commander.fileColors[].extensions', groupStandIns],
  ] satisfies readonly (readonly [ToolSettingPath, readonly string[]])[]);

export const toolSettingBounds: ReadonlyMap<string, readonly [number, number]> =
  new Map<string, readonly [number, number]>([
    ['tools.editor.indentSize', indentSizeBounds],
    ['tools.terminal.scrollback', scrollbackBounds],
    ['tools.terminal.minimumContrastRatio', contrastRatioBounds],
    ['tools.git.autoFetchMinutes', autoFetchMinutesBounds],
  ] satisfies readonly (readonly [
    ToolSettingPath,
    readonly [number, number],
  ])[]);

const bounded = ([min, max]: readonly [number, number]): Schema<number> =>
  count({ min, max });

const stringList = list(text(), { whole: true });

const groupStandInSchema = oneOf(groupStandIns);

const fileColorExtensionsSchema: Schema<readonly string[] | GroupStandIn> = {
  decode: (value) =>
    groupStandInSchema.decode(value) ?? stringList.decode(value),
  encode: (value) =>
    typeof value === 'string'
      ? groupStandInSchema.encode(value)
      : stringList.encode(value),
};

const gitColumnWidthsSchema: Schema<readonly number[]> = {
  decode: (value) => (isGitColumnWidths(value) ? [...value] : undefined),
  encode: (value) => (isGitColumnWidths(value) ? [...value] : undefined),
};

const editorEndingSchema = oneOf(editorEndings);

const editorFileEndingSchema: Schema<string> = {
  decode: (value) => editorEndingSchema.decode(value),
  encode: (value) => editorEndingSchema.decode(value),
};

const sortSchema = record(
  {
    column: oneOf(sortColumns),
    descending: flag(),
    groupByColor: flag(),
  },
  { strict: true },
);

const columnWidthSchema = count({
  min: 1,
  max: maxColumnWidth,
  integer: true,
});

const isPaletteKey = (key: string): boolean => /^[a-z0-9-]+$/i.test(key);

export function themeColorsSchema(
  cssValue: Schema<string>,
): Schema<ThemeColors> {
  const palette = dictionary(cssValue, { keys: isPaletteKey });
  return record({ light: palette, dark: palette }, { strict: true });
}

const renamePresetsSettingSchema: Schema<readonly RenamePreset[]> = {
  decode: (value) => renamePresetListSchema.decode(value)?.map(normalizePreset),
  encode: (value) => renamePresetListSchema.encode(value),
};

export function toolSettingsSchema(
  cssValue: Schema<string>,
): Schema<ToolSettings> {
  const colors = themeColorsSchema(cssValue);
  const fileColorSchema: Schema<FileColor> = record(
    {
      extensions: fileColorExtensionsSchema,
      colors: record({ light: cssValue, dark: cssValue }, { strict: true }),
    },
    { strict: true },
  );
  return record(
    {
      terminal: record(
        {
          shell: text(),
          shellArgs: stringList,
          scrollback: bounded(scrollbackBounds),
          minimumContrastRatio: bounded(contrastRatioBounds),
          colors,
        },
        { strict: true },
      ),
      commander: record(
        {
          showHidden: flag(),
          sort: record(
            { left: sortSchema, right: sortSchema },
            { strict: true },
          ),
          columns: record(
            {
              extension: columnWidthSchema,
              size: columnWidthSchema,
              date: columnWidthSchema,
            },
            { strict: true },
          ),
          thumbnailSize: count({ min: 1 }),
          thumbnailCacheMegabytes: count({ min: 0 }),
          fileColors: list(fileColorSchema, { whole: true }),
          bookmarks: stringList,
          renamePresets: renamePresetsSettingSchema,
          colors,
        },
        { strict: true },
      ),
      git: record(
        {
          collapseMerges: flag(),
          showAllFiles: flag(),
          solo: flag(),
          autoFetch: flag(),
          autoFetchMinutes: bounded(autoFetchMinutesBounds),
          keepGitRunning: flag(),
          columnWidths: gitColumnWidthsSchema,
          colors,
        },
        { strict: true },
      ),
      viewer: record({ realSize: flag() }, { strict: true }),
      diff: record(
        {
          diffLayout: oneOf(diffLayouts),
          ignoreWhitespace: flag(),
          showEntireFile: flag(),
        },
        { strict: true },
      ),
      editor: record(
        {
          endOfLine: oneOf(editorEndings),
          charset: oneOf(editorCharsets),
          indentStyle: oneOf(indentStyles),
          indentSize: bounded(indentSizeBounds),
          files: list(
            record(
              {
                extensions: stringList,
                endOfLine: editorFileEndingSchema,
              },
              { strict: true },
            ),
            { whole: true },
          ),
          closeBrackets: flag(),
        },
        { strict: true },
      ),
      canvas: record({ showGrid: flag() }, { strict: true }),
    },
    { strict: true },
  );
}

export function toolSettingProblems(settings: ToolSettings): Sentence[] {
  return fileColorProblems(settings.commander.fileColors);
}
