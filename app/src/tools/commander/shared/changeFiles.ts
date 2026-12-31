import {
  count,
  filtered,
  flag,
  list,
  literal,
  oneOf,
  optional,
  record,
  text,
  type Infer,
  type Schema,
} from '../../../lib/shared/schema';
import {
  plainSearch,
  searchOptionsSchema,
  strictSearchOptionsSchema,
} from '../../../lib/shared/searchOptions';
import { strings } from '../../../lib/shared/strings';
import {
  addSecondsToDateParts,
  datePartsOfTimestamp,
  extractFilenameDate,
  localOffsetOfDateParts,
  sameDateParts,
  sameEpochSecond,
  shiftDateParts,
  timestampOfDateParts,
  validDateParts,
  type DateParts,
} from './dateParts';
import {
  flagActions,
  keepAllFlags,
  type FileFlags,
  type FlagAction,
  type FlagChanges,
  type MediaInfo,
} from './mediaTypes';

export const changeTabs = ['rename', 'dates', 'attributes', 'images'] as const;

export type ChangeTab = (typeof changeTabs)[number];

export const renameCases = [
  'unchanged',
  'lower',
  'upper',
  'first',
  'title',
] as const;

export type RenameCase = (typeof renameCases)[number];

export const dateSources = ['media', 'modified', 'created'] as const;

export type DateSource = (typeof dateSources)[number];

export const renameConfigSchema = record({
  template: text({ max: 1024 }),
  find: text({ max: 1024 }),
  findOptions: searchOptionsSchema,
  replace: text({ max: 1024 }),
  firstOnly: flag(),
  counterStart: count({ integer: true, min: 0, max: 1_000_000 }),
  counterStep: count({ integer: true, min: 1, max: 100_000 }),
  counterDigits: count({ integer: true, min: 1, max: 8 }),
  perFolder: flag(),
  autoNumberDuplicates: flag(),
  caseMode: oneOf(renameCases),
});

export type RenameConfig = Infer<typeof renameConfigSchema>;

export const renamePresetSchema = record({
  name: text({ max: 120 }),
  template: text({ max: 1024 }),
  find: text({ max: 1024 }),
  findOptions: searchOptionsSchema,
  replace: text({ max: 1024 }),
  firstOnly: flag(),
  counterStart: count({ integer: true, min: 0, max: 1_000_000 }),
  counterStep: count({ integer: true, min: 1, max: 100_000 }),
  counterDigits: count({ integer: true, min: 1, max: 8 }),
  perFolder: flag(),
  autoNumberDuplicates: flag(),
  caseMode: oneOf(renameCases),
});

export type RenamePreset = Infer<typeof renamePresetSchema>;

export const defaultRenameConfig: RenameConfig = {
  template: '[name][.ext]',
  find: '',
  findOptions: plainSearch,
  replace: '',
  firstOnly: false,
  counterStart: 1,
  counterStep: 1,
  counterDigits: 2,
  perFolder: false,
  autoNumberDuplicates: false,
  caseMode: 'unchanged',
};

export function configOfPreset(preset: RenamePreset): RenameConfig {
  return {
    template: preset.template,
    find: preset.find,
    findOptions: preset.findOptions,
    replace: preset.replace,
    firstOnly: preset.firstOnly,
    counterStart: preset.counterStart,
    counterStep: preset.counterStep,
    counterDigits: preset.counterDigits,
    perFolder: preset.perFolder,
    autoNumberDuplicates: preset.autoNumberDuplicates,
    caseMode: preset.caseMode,
  };
}

export function sameRenameConfig(
  one: RenameConfig,
  other: RenameConfig,
): boolean {
  return (
    one.template === other.template &&
    one.find === other.find &&
    one.replace === other.replace &&
    one.firstOnly === other.firstOnly &&
    one.counterStart === other.counterStart &&
    one.counterStep === other.counterStep &&
    one.counterDigits === other.counterDigits &&
    one.perFolder === other.perFolder &&
    one.autoNumberDuplicates === other.autoNumberDuplicates &&
    one.caseMode === other.caseMode &&
    JSON.stringify(one.findOptions) === JSON.stringify(other.findOptions)
  );
}

const datePartsSchema: Schema<DateParts> = record({
  year: count({ integer: true, min: 1900, max: 9999 }),
  month: count({ integer: true, min: 1, max: 12 }),
  day: count({ integer: true, min: 1, max: 31 }),
  hour: count({ integer: true, min: 0, max: 23 }),
  minute: count({ integer: true, min: 0, max: 59 }),
  second: count({ integer: true, min: 0, max: 59 }),
  offsetMinutes: optional(count({ integer: true, min: -840, max: 840 })),
});

export const dateTargetsSchema = record({
  media: flag(),
  modified: flag(),
  created: flag(),
});

export type DateTargets = Infer<typeof dateTargetsSchema>;

export type DateAction =
  | {
      readonly kind: 'set';
      readonly date: DateParts;
      readonly stepSeconds: number;
    }
  | {
      readonly kind: 'shift';
      readonly days: number;
      readonly hours: number;
      readonly minutes: number;
      readonly seconds: number;
    }
  | {
      readonly kind: 'fromFilename';
    }
  | {
      readonly kind: 'sync';
      readonly source: DateSource;
    };

const setDateActionSchema = record({
  kind: literal('set'),
  date: datePartsSchema,
  stepSeconds: count({ integer: true, min: -86_400, max: 86_400 }),
});

const shiftDateActionSchema = record({
  kind: literal('shift'),
  days: count({ integer: true, min: -36_500, max: 36_500 }),
  hours: count({ integer: true, min: -876_000, max: 876_000 }),
  minutes: count({ integer: true, min: -52_560_000, max: 52_560_000 }),
  seconds: count({ integer: true, min: -3_153_600_000, max: 3_153_600_000 }),
});

const filenameDateActionSchema = record({
  kind: literal('fromFilename'),
});

const syncDateActionSchema = record({
  kind: literal('sync'),
  source: oneOf(dateSources),
});

export const dateActionSchema: Schema<DateAction> = {
  decode: (value) =>
    setDateActionSchema.decode(value) ??
    shiftDateActionSchema.decode(value) ??
    filenameDateActionSchema.decode(value) ??
    syncDateActionSchema.decode(value),
  encode: (value) => {
    if (value.kind === 'set') {
      return setDateActionSchema.encode(value);
    }
    if (value.kind === 'shift') {
      return shiftDateActionSchema.encode(value);
    }
    if (value.kind === 'fromFilename') {
      return filenameDateActionSchema.encode(value);
    }
    return syncDateActionSchema.encode(value);
  },
};

export const flagChangesSchema: Schema<FlagChanges> = record({
  readOnly: oneOf(flagActions),
  hidden: oneOf(flagActions),
  system: oneOf(flagActions),
  archive: oneOf(flagActions),
  executable: oneOf(flagActions),
});

const renameItemSchema = record({
  from: text({ max: 4096 }),
  to: text({ max: 4096 }),
});

export type RenamePair = Infer<typeof renameItemSchema>;

export const renamePairsSchema = list(renameItemSchema, { whole: true });

export interface ChangeFileInfo {
  readonly relative: string;
  readonly name: string;
  readonly folder: boolean;
  readonly symlink?: boolean | undefined;
  readonly size?: number | undefined;
  readonly modified?: number | undefined;
  readonly created?: number | undefined;
  readonly media?: MediaInfo | undefined;
  readonly flags?: FileFlags | undefined;
}

export interface ChangeProgress {
  readonly kind: ChangeTab;
  readonly done: number;
  readonly total: number;
  readonly current: string;
}

type DatePlanStatus =
  | 'apply'
  | 'loadingMedia'
  | 'readOnlyMedia'
  | 'noMediaSupport'
  | 'missingSource'
  | 'invalidDate'
  | 'unchanged';

export interface DatePlanItem {
  readonly relative: string;
  readonly currentDate: DateParts | undefined;
  readonly newDate: DateParts | undefined;
  readonly writeMedia: boolean;
  readonly writeModified: boolean;
  readonly writeCreated: boolean;
  readonly status: DatePlanStatus;
}

function sourceDateOf(
  file: ChangeFileInfo,
  source: DateSource,
): DateParts | undefined {
  if (source === 'media') {
    return file.media?.date;
  }
  if (source === 'modified') {
    return file.modified === undefined
      ? undefined
      : datePartsOfTimestamp(file.modified);
  }
  return file.created === undefined
    ? undefined
    : datePartsOfTimestamp(file.created);
}

function primaryCurrentDateOf(
  file: ChangeFileInfo,
  targets: DateTargets,
): DateParts | undefined {
  if (targets.media && file.media?.date !== undefined) {
    return file.media.date;
  }
  if (targets.modified && file.modified !== undefined) {
    return datePartsOfTimestamp(file.modified);
  }
  if (targets.created && file.created !== undefined) {
    return datePartsOfTimestamp(file.created);
  }
  return undefined;
}

export function writeFallbackOffsetOf(
  action: DateAction,
  offsetMinutes: number,
  date: DateParts,
): number {
  return action.kind === 'set' ? offsetMinutes : localOffsetOfDateParts(date);
}

export function isActionableDatePlanItem(item: DatePlanItem): boolean {
  return (
    item.status !== 'unchanged' &&
    item.newDate !== undefined &&
    (item.writeMedia || item.writeModified || item.writeCreated)
  );
}

export function planDateChanges(
  files: readonly ChangeFileInfo[],
  targets: DateTargets,
  action: DateAction,
  offsetMinutes: number,
  mediaLoading = false,
): readonly DatePlanItem[] {
  const anyTarget = targets.media || targets.modified || targets.created;
  return files.map((file, index): DatePlanItem => {
    const currentDate = primaryCurrentDateOf(file, targets);
    if (!anyTarget) {
      return {
        relative: file.relative,
        currentDate,
        newDate: undefined,
        writeMedia: false,
        writeModified: false,
        writeCreated: false,
        status: 'unchanged',
      };
    }
    const writeKind = file.media?.writeKind ?? 'none';
    const mediaWritable =
      !file.folder &&
      file.symlink !== true &&
      (writeKind === 'image' || writeKind === 'video');
    if (
      mediaLoading &&
      ((action.kind === 'shift' && targets.media && mediaWritable) ||
        (action.kind === 'sync' && action.source === 'media'))
    ) {
      return {
        relative: file.relative,
        currentDate,
        newDate: undefined,
        writeMedia: false,
        writeModified: false,
        writeCreated: false,
        status: 'loadingMedia',
      };
    }
    let computed: DateParts | undefined;
    let shiftAllowsMedia = true;
    if (action.kind === 'set') {
      if (!validDateParts(action.date)) {
        return {
          relative: file.relative,
          currentDate,
          newDate: undefined,
          writeMedia: false,
          writeModified: false,
          writeCreated: false,
          status: 'invalidDate',
        };
      }
      computed = addSecondsToDateParts(
        { ...action.date, offsetMinutes },
        action.stepSeconds * index,
      );
    } else if (action.kind === 'shift') {
      if (currentDate === undefined) {
        return {
          relative: file.relative,
          currentDate,
          newDate: undefined,
          writeMedia: false,
          writeModified: false,
          writeCreated: false,
          status: 'missingSource',
        };
      }
      if (targets.media && mediaWritable && file.media?.date !== undefined) {
        computed = shiftDateParts(file.media.date, action);
      } else {
        if (targets.media) {
          shiftAllowsMedia = false;
        }
        const baseTimestamp =
          targets.modified && file.modified !== undefined
            ? file.modified
            : targets.created && file.created !== undefined
              ? file.created
              : timestampOfDateParts(currentDate);
        const deltaSeconds =
          Math.trunc(action.days) * 86_400 +
          Math.trunc(action.hours) * 3600 +
          Math.trunc(action.minutes) * 60 +
          Math.trunc(action.seconds);
        computed = datePartsOfTimestamp(baseTimestamp + deltaSeconds * 1000);
      }
    } else if (action.kind === 'fromFilename') {
      const parsed = extractFilenameDate(file.name);
      if (parsed === undefined) {
        return {
          relative: file.relative,
          currentDate,
          newDate: undefined,
          writeMedia: false,
          writeModified: false,
          writeCreated: false,
          status: 'missingSource',
        };
      }
      computed = { ...parsed, offsetMinutes: localOffsetOfDateParts(parsed) };
    } else {
      const source = sourceDateOf(file, action.source);
      if (source === undefined) {
        return {
          relative: file.relative,
          currentDate,
          newDate: undefined,
          writeMedia: false,
          writeModified: false,
          writeCreated: false,
          status: 'missingSource',
        };
      }
      computed =
        source.offsetMinutes === undefined
          ? { ...source, offsetMinutes: localOffsetOfDateParts(source) }
          : source;
    }

    if (computed === undefined || !validDateParts(computed)) {
      return {
        relative: file.relative,
        currentDate,
        newDate: undefined,
        writeMedia: false,
        writeModified: false,
        writeCreated: false,
        status: 'invalidDate',
      };
    }

    const writeMedia =
      targets.media &&
      mediaWritable &&
      shiftAllowsMedia &&
      !(action.kind === 'sync' && action.source === 'media');
    const writeModified = targets.modified;
    const writeCreated = targets.created;

    const mediaChanges =
      writeMedia && !sameDateParts(file.media?.date, computed);
    const modifiedChanges =
      writeModified && !sameEpochSecond(file.modified, computed);
    const createdChanges =
      writeCreated && !sameEpochSecond(file.created, computed);

    if (targets.media && !mediaWritable) {
      const status: DatePlanStatus =
        writeKind === 'readonly' ? 'readOnlyMedia' : 'noMediaSupport';
      return {
        relative: file.relative,
        currentDate,
        newDate: modifiedChanges || createdChanges ? computed : undefined,
        writeMedia: false,
        writeModified: modifiedChanges,
        writeCreated: createdChanges,
        status,
      };
    }

    const changed = mediaChanges || modifiedChanges || createdChanges;
    return {
      relative: file.relative,
      currentDate,
      newDate: computed,
      writeMedia: mediaChanges,
      writeModified: modifiedChanges,
      writeCreated: createdChanges,
      status: changed ? 'apply' : 'unchanged',
    };
  });
}

export interface AttributePlanItem {
  readonly relative: string;
  readonly current: FileFlags;
  readonly next: FileFlags;
  readonly changed: boolean;
}

function applyFlagAction(
  current: boolean | undefined,
  action: FlagAction,
): boolean | undefined {
  if (action === 'set') {
    return true;
  }
  if (action === 'clear') {
    return false;
  }
  return current;
}

export function planAttributeChanges(
  files: readonly ChangeFileInfo[],
  changes: FlagChanges,
  platform: string | undefined,
): readonly AttributePlanItem[] {
  const isWindows = platform === 'win32';
  return files.map((file): AttributePlanItem => {
    const current: FileFlags = file.flags ?? {};
    if (!isWindows && file.symlink === true) {
      return {
        relative: file.relative,
        current,
        next: current,
        changed: false,
      };
    }
    const next: FileFlags = isWindows
      ? {
          readOnly: applyFlagAction(current.readOnly, changes.readOnly),
          hidden: applyFlagAction(current.hidden, changes.hidden),
          system: applyFlagAction(current.system, changes.system),
          archive: applyFlagAction(current.archive, changes.archive),
        }
      : {
          readOnly: applyFlagAction(current.readOnly, changes.readOnly),
          executable: applyFlagAction(current.executable, changes.executable),
        };
    const changed = isWindows
      ? next.readOnly !== current.readOnly ||
        next.hidden !== current.hidden ||
        next.system !== current.system ||
        next.archive !== current.archive
      : next.readOnly !== current.readOnly ||
        next.executable !== current.executable;
    return { relative: file.relative, current, next, changed };
  });
}

export function formatFlagsSummary(
  flags: FileFlags | undefined,
  platform: string | undefined,
): string {
  if (flags === undefined) {
    return '';
  }
  const letters: string[] = [];
  if (flags.readOnly === true) {
    letters.push('R');
  }
  if (platform === 'win32') {
    if (flags.hidden === true) {
      letters.push('H');
    }
    if (flags.system === true) {
      letters.push('S');
    }
    if (flags.archive === true) {
      letters.push('A');
    }
  } else if (flags.executable === true) {
    letters.push('X');
  }
  return letters.join(' ');
}

export function nextFlagAction(action: FlagAction): FlagAction {
  if (action === 'keep') {
    return 'set';
  }
  if (action === 'set') {
    return 'clear';
  }
  return 'keep';
}

export function recentConfigSummary(config: RenameConfig): string {
  const { commander } = strings;
  const notes: string[] = [];
  if (config.find !== '') {
    notes.push(
      `"${config.find}" ${strings.symbols.arrowRight} "${config.replace}"`,
    );
  }
  if (config.template.includes('[counter]')) {
    notes.push(commander.changeRecentDigits(config.counterDigits));
  }
  if (config.caseMode !== 'unchanged') {
    notes.push(commander.changeCases[config.caseMode]);
  }
  return notes.length === 0
    ? config.template
    : `${config.template}  (${notes.join(', ')})`;
}

export const defaultDateTargets: DateTargets = {
  media: true,
  modified: true,
  created: false,
};

export const defaultFlagChanges: FlagChanges = keepAllFlags;

export const maxRecentRenameConfigs = 10;

export const changeTabSchema = oneOf(changeTabs);

const nonBlankPresetName = filtered(
  text({ max: 120 }),
  (value) => value.trim().length > 0,
);

export const storedPresetSchema = record(
  {
    name: nonBlankPresetName,
    template: text({ max: 1024 }),
    find: optional(text({ max: 1024 })),
    findOptions: optional(strictSearchOptionsSchema),
    replace: optional(text({ max: 1024 })),
    firstOnly: optional(flag()),
    counterStart: optional(count({ integer: true, min: 0, max: 1_000_000 })),
    counterStep: optional(count({ integer: true, min: 1, max: 100_000 })),
    counterDigits: optional(count({ integer: true, min: 1, max: 8 })),
    perFolder: optional(flag()),
    autoNumberDuplicates: optional(flag()),
    caseMode: optional(oneOf(renameCases)),
  },
  { strict: true },
);

export function normalizePreset(
  raw: Infer<typeof storedPresetSchema>,
): RenamePreset {
  return {
    name: raw.name.trim(),
    template: raw.template,
    find: raw.find ?? '',
    findOptions: raw.findOptions ?? plainSearch,
    replace: raw.replace ?? '',
    firstOnly: raw.firstOnly ?? false,
    counterStart: raw.counterStart ?? 1,
    counterStep: raw.counterStep ?? 1,
    counterDigits: raw.counterDigits ?? 2,
    perFolder: raw.perFolder ?? false,
    autoNumberDuplicates: raw.autoNumberDuplicates ?? false,
    caseMode: raw.caseMode ?? 'unchanged',
  };
}

export const renamePresetListSchema = list(storedPresetSchema, { whole: true });
