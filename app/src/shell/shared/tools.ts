import { normalizedShortcut } from '../../lib/shared/keymap';
import type { Sentence } from '../../lib/shared/sentences';
import { isRecord, isUnknownArray } from '../../lib/shared/objects';
import { strings } from '../../lib/shared/strings';
import {
  count,
  dictionary,
  flag,
  list,
  oneOf,
  record,
  shaped,
  text,
  type Schema,
} from '../../lib/shared/schema';
import type { GitToHost, GitToWebview } from '../../tools/git/shared/protocol';
import { diffLayouts } from '../../components/diff/shared/protocol';
import {
  autoFetchMinutesBounds,
  columnWidthsShape as gitColumnWidthsShape,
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
  smallestThumbnailCacheMegabytes,
  thumbnailSizeBounds,
} from '../../tools/commander/shared/thumbnails';
import {
  normalizePreset,
  renamePresetListSchema,
  storedPresetSchema,
  type RenamePreset,
} from '../../tools/commander/shared/changeFiles';
import {
  imagePresetListSchema,
  normalizeImagePreset,
  storedImagePresetSchema,
  type ImagePreset,
} from '../../tools/commander/shared/imagePlan';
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
  HttpToHost,
  HttpToWebview,
} from '../../tools/http/shared/protocol';
import {
  timeoutSecondsBounds,
  type HttpSettings,
} from '../../tools/http/shared/settings';
import type {
  PaintToHost,
  PaintToWebview,
} from '../../tools/paint/shared/protocol';
import type { PaintSettings } from '../../tools/paint/shared/settings';
import type {
  SettingsToHost,
  SettingsToWebview,
} from '../../tools/settings/shared/protocol';
import type { AwakeSettings } from '../../tools/awake/shared/settings';
import type { CaptureSettings } from '../../tools/capture/shared/settings';
import {
  normalizeSizePreset,
  sizerSizeBounds,
  sizerUnits,
  type SizerSettings,
} from '../../tools/sizer/shared/settings';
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
  'diff',
  'editor',
  'canvas',
  'http',
  'paint',
  'settings',
] as const;

export type ToolId = (typeof tools)[number];

export const backgroundTools = ['awake', 'capture', 'sizer'] as const;

export type BackgroundToolId = (typeof backgroundTools)[number];

export const toolOrder = [...backgroundTools, ...tools] as const;

export const folderTools = [
  'terminal',
  'commander',
  'git',
] as const satisfies readonly ToolId[];

export const confirmsClose: Readonly<Record<ToolId, boolean>> = {
  terminal: true,
  commander: false,
  git: false,
  viewer: false,
  editor: false,
  canvas: false,
  http: false,
  paint: false,
  diff: false,
  settings: false,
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
  readonly http: {
    readonly toHost: HttpToHost;
    readonly toWebview: HttpToWebview;
  };
  readonly paint: {
    readonly toHost: PaintToHost;
    readonly toWebview: PaintToWebview;
  };
  readonly diff: {
    readonly toHost: DiffToHost;
    readonly toWebview: DiffToWebview;
  };
  readonly settings: {
    readonly toHost: SettingsToHost;
    readonly toWebview: SettingsToWebview;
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

interface SettingsOfTools {
  readonly awake: AwakeSettings;
  readonly capture: CaptureSettings;
  readonly sizer: SizerSettings;
  readonly terminal: TerminalSettings;
  readonly commander: CommanderSettings;
  readonly git: GitSettings;
  readonly viewer: ImageView;
  readonly diff: DiffSettings;
  readonly editor: EditorSettings;
  readonly canvas: CanvasSettings;
  readonly http: HttpSettings;
  readonly paint: PaintSettings;
  readonly settings: unknown;
}

export type ToolSettings = {
  readonly [K in ToolId | BackgroundToolId]: SettingsOfTools[K] & Themed;
};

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
    ['tools.sizer.unit', sizerUnits],
    ['tools.diff.diffLayout', diffLayouts],
    ['tools.editor.endOfLine', editorEndings],
    ['tools.editor.files[].endOfLine', editorEndings],
    ['tools.editor.charset', editorCharsets],
    ['tools.editor.indentStyle', indentStyles],
    ['tools.commander.sort.left.column', sortColumns],
    ['tools.commander.sort.right.column', sortColumns],
  ] satisfies readonly (readonly [ToolSettingPath, readonly string[]])[]);

export const toolSettingListKinds: ReadonlyMap<string, 'string'> = new Map([
  ['tools.sizer.sizes', 'string'],
  ['tools.terminal.shellArgs', 'string'],
  ['tools.commander.bookmarks', 'string'],
] satisfies readonly (readonly [ToolSettingPath, 'string'])[]);

export const toolSettingStandIns: ReadonlyMap<string, readonly string[]> =
  new Map<string, readonly string[]>([
    ['tools.commander.fileColors[].extensions', groupStandIns],
  ] satisfies readonly (readonly [ToolSettingPath, readonly string[]])[]);

const columnWidthBounds = [1, maxColumnWidth] as const;

export const toolSettingBounds: ReadonlyMap<string, readonly [number, number]> =
  new Map<string, readonly [number, number]>([
    ['tools.commander.columns.extension', columnWidthBounds],
    ['tools.commander.columns.size', columnWidthBounds],
    ['tools.commander.columns.date', columnWidthBounds],
    ['tools.commander.thumbnailSize', thumbnailSizeBounds],
    ['tools.editor.indentSize', indentSizeBounds],
    ['tools.terminal.scrollback', scrollbackBounds],
    ['tools.terminal.minimumContrastRatio', contrastRatioBounds],
    ['tools.git.autoFetchMinutes', autoFetchMinutesBounds],
    ['tools.http.timeoutSeconds', timeoutSecondsBounds],
  ] satisfies readonly (readonly [
    ToolSettingPath,
    readonly [number, number],
  ])[]);

export const toolSettingMinimums: ReadonlyMap<string, number> = new Map<
  string,
  number
>([
  ['tools.commander.thumbnailCacheMegabytes', smallestThumbnailCacheMegabytes],
] satisfies readonly (readonly [ToolSettingPath, number])[]);

export const toolSettingIntegers: ReadonlySet<string> = new Set<string>([
  'tools.commander.columns.extension',
  'tools.commander.columns.size',
  'tools.commander.columns.date',
  'tools.commander.thumbnailSize',
  'tools.editor.indentSize',
  'tools.terminal.scrollback',
  'tools.http.timeoutSeconds',
] satisfies readonly ToolSettingPath[]);

type ToolSettingParseResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly problems: readonly Sentence[] };

interface ToolSettingParser {
  readonly parse: (value: unknown, name: string) => ToolSettingParseResult;
}

function parseRenamePresets(
  value: unknown,
  name: string,
): ToolSettingParseResult {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      problems: [strings.settings.shouldBeListOf.object(name)],
    };
  }
  const normalized: RenamePreset[] = [];
  const problems: Sentence[] = [];
  for (const [index, item] of value.entries()) {
    const itemName = `${name}[${index}]`;
    if (!isRecord(item)) {
      problems.push(strings.settings.shouldBe.object(itemName));
      continue;
    }
    const decoded = storedPresetSchema.decode(item);
    if (decoded === undefined) {
      problems.push(strings.settings.notValid(itemName));
    } else {
      normalized.push(normalizePreset(decoded));
    }
  }
  return problems.length > 0
    ? { ok: false, problems }
    : { ok: true, value: normalized };
}

function parseImagePresets(
  value: unknown,
  name: string,
): ToolSettingParseResult {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      problems: [strings.settings.shouldBeListOf.object(name)],
    };
  }
  const normalized: ImagePreset[] = [];
  const problems: Sentence[] = [];
  for (const [index, item] of value.entries()) {
    const itemName = `${name}[${index}]`;
    if (!isRecord(item)) {
      problems.push(strings.settings.shouldBe.object(itemName));
      continue;
    }
    const decoded = storedImagePresetSchema.decode(item);
    if (decoded === undefined) {
      problems.push(strings.settings.notValid(itemName));
    } else {
      normalized.push(normalizeImagePreset(decoded));
    }
  }
  return problems.length > 0
    ? { ok: false, problems }
    : { ok: true, value: normalized };
}

function parseShortcutSetting(
  value: unknown,
  name: string,
): ToolSettingParseResult {
  if (typeof value !== 'string') {
    return { ok: false, problems: [strings.settings.shouldBe.string(name)] };
  }
  return value.trim() === '' || normalizedShortcut(value) !== undefined
    ? { ok: true, value }
    : { ok: false, problems: [strings.settings.shouldBeShortcut(name)] };
}

function parseSizerSizes(value: unknown, name: string): ToolSettingParseResult {
  if (!Array.isArray(value)) {
    return {
      ok: false,
      problems: [strings.settings.shouldBeListOf.string(name)],
    };
  }
  const normalized: string[] = [];
  const problems: Sentence[] = [];
  const [min, max] = sizerSizeBounds;
  for (const [index, item] of value.entries()) {
    const itemName = `${name}[${index}]`;
    if (typeof item !== 'string') {
      problems.push(strings.settings.shouldBe.string(itemName));
      continue;
    }
    const parsed = normalizeSizePreset(item);
    if (parsed === undefined) {
      problems.push(strings.settings.shouldBeWindowSize(itemName, min, max));
    } else {
      normalized.push(parsed);
    }
  }
  return problems.length > 0
    ? { ok: false, problems }
    : { ok: true, value: normalized };
}

function parseGitColumnWidths(
  value: unknown,
  name: string,
): ToolSettingParseResult {
  if (
    !isUnknownArray(value) ||
    !value.every((item) => typeof item === 'number' && Number.isFinite(item))
  ) {
    return {
      ok: false,
      problems: [strings.settings.shouldBeListOf.number(name)],
    };
  }
  if (!isGitColumnWidths(value)) {
    return { ok: false, problems: [strings.settings.notValid(name)] };
  }
  return { ok: true, value: [...value] };
}

export const toolSettingParsers: ReadonlyMap<string, ToolSettingParser> =
  new Map<string, ToolSettingParser>([
    ['tools.commander.renamePresets', { parse: parseRenamePresets }],
    ['tools.commander.imagePresets', { parse: parseImagePresets }],
    ['tools.git.columnWidths', { parse: parseGitColumnWidths }],
    ['tools.capture.shortcut', { parse: parseShortcutSetting }],
    ['tools.sizer.shortcut', { parse: parseShortcutSetting }],
    ['tools.sizer.sizes', { parse: parseSizerSizes }],
  ] satisfies readonly (readonly [ToolSettingPath, ToolSettingParser])[]);

const bounded = ([min, max]: readonly [number, number]): Schema<number> =>
  count({ min, max });

const boundedInt = ([min, max]: readonly [number, number]): Schema<number> =>
  count({ min, max, integer: true });

const stringList = list(text(), { whole: true });

const groupStandInSchema = oneOf(groupStandIns);

const fileColorExtensionsSchema: Schema<readonly string[] | GroupStandIn> = {
  shape: {
    kind: 'either',
    choices: groupStandIns,
    otherwise: { kind: 'list', item: { kind: 'text' } },
  },
  decode: (value) =>
    groupStandInSchema.decode(value) ?? stringList.decode(value),
  encode: (value) =>
    typeof value === 'string'
      ? groupStandInSchema.encode(value)
      : stringList.encode(value),
};

const gitColumnWidthsSchema: Schema<readonly number[]> = {
  shape: gitColumnWidthsShape,
  decode: (value) => (isGitColumnWidths(value) ? [...value] : undefined),
  encode: (value) => (isGitColumnWidths(value) ? [...value] : undefined),
};

const editorEndingSchema = oneOf(editorEndings);

const editorFileEndingSchema: Schema<string> = {
  shape: editorEndingSchema.shape,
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
  const palette = dictionary(shaped(cssValue, { kind: 'color' }), {
    keys: isPaletteKey,
  });
  return record({ light: palette, dark: palette }, { strict: true });
}

const renamePresetsSettingSchema: Schema<readonly RenamePreset[]> = {
  shape: renamePresetListSchema.shape,
  decode: (value) => renamePresetListSchema.decode(value)?.map(normalizePreset),
  encode: (value) => renamePresetListSchema.encode(value),
};

const imagePresetsSettingSchema: Schema<readonly ImagePreset[]> = {
  shape: imagePresetListSchema.shape,
  decode: (value) =>
    imagePresetListSchema.decode(value)?.map(normalizeImagePreset),
  encode: (value) =>
    imagePresetListSchema.encode(
      value.map(({ width, height, ...rest }) => ({
        ...rest,
        ...(width !== undefined && { width }),
        ...(height !== undefined && { height }),
      })),
    ),
};

export function toolSettingsSchema(
  cssValue: Schema<string>,
): Schema<ToolSettings> {
  const color = shaped(cssValue, { kind: 'color' });
  const colors = themeColorsSchema(cssValue);
  const fileColorSchema: Schema<FileColor> = record(
    {
      extensions: fileColorExtensionsSchema,
      colors: record({ light: color, dark: color }, { strict: true }),
    },
    { strict: true },
  );
  return record(
    {
      awake: record({ enabled: flag(), colors }, { strict: true }),
      capture: record(
        { enabled: flag(), shortcut: text(), colors },
        { strict: true },
      ),
      sizer: record(
        {
          enabled: flag(),
          shortcut: text(),
          showSizeOnResize: flag(),
          unit: oneOf(sizerUnits),
          sizes: stringList,
          colors,
        },
        { strict: true },
      ),
      terminal: record(
        {
          shell: text(),
          shellArgs: stringList,
          scrollback: boundedInt(scrollbackBounds),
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
          thumbnailSize: boundedInt(thumbnailSizeBounds),
          thumbnailCacheMegabytes: count({
            min: smallestThumbnailCacheMegabytes,
          }),
          fileColors: list(fileColorSchema, { whole: true }),
          bookmarks: stringList,
          renamePresets: renamePresetsSettingSchema,
          imagePresets: imagePresetsSettingSchema,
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
      viewer: record({ realSize: flag(), colors }, { strict: true }),
      diff: record(
        {
          diffLayout: oneOf(diffLayouts),
          ignoreWhitespace: flag(),
          showEntireFile: flag(),
          colors,
        },
        { strict: true },
      ),
      editor: record(
        {
          endOfLine: oneOf(editorEndings),
          charset: oneOf(editorCharsets),
          indentStyle: oneOf(indentStyles),
          indentSize: boundedInt(indentSizeBounds),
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
          colors,
        },
        { strict: true },
      ),
      canvas: record({ showGrid: flag(), colors }, { strict: true }),
      http: record(
        {
          followRedirects: flag(),
          verifyTls: flag(),
          timeoutSeconds: count({
            min: timeoutSecondsBounds[0],
            max: timeoutSecondsBounds[1],
            integer: true,
          }),
          colors,
        },
        { strict: true },
      ),
      paint: record({ realSize: flag(), colors }, { strict: true }),
      settings: record({ colors }, { strict: true }),
    },
    { strict: true },
  );
}

export function toolSettingWarnings(
  settings: ToolSettings,
): ReadonlyMap<string, readonly Sentence[]> {
  const colors = fileColorProblems(settings.commander.fileColors);
  return colors.length === 0
    ? new Map()
    : new Map([['tools.commander.fileColors', colors]]);
}

export function toolSettingProblems(settings: ToolSettings): Sentence[] {
  return [...toolSettingWarnings(settings).values()].flat();
}
