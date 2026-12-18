import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import type { KeptTyped } from '../../../lib/page/viewFocus';
import { strings } from '../../../lib/shared/strings';
import {
  configOfPreset,
  defaultDateTargets,
  defaultFlagChanges,
  defaultRenameConfig,
  formatFlagsSummary,
  recentConfigSummary,
  sameRenameConfig,
  type ChangeFileInfo,
  type ChangeProgress,
  type ChangeTab,
  type DateAction,
  type DateSource,
  type DateTargets,
  type RenameConfig,
  type RenamePreset,
} from '../shared/changeFiles';
import {
  datePartsOfTimestamp,
  dateTextOf,
  localOffsetOfDateParts,
  parseDateInput,
  timeTextOf,
  timestampOfDateParts,
} from '../shared/dateParts';
import {
  configOfImagePreset,
  defaultImageConfig,
  imageDimensionBounds,
  imagePercentBounds,
  imageQualityBounds,
  sameImageConfig,
  visualDimensionsOf,
  type ImageConfig,
  type ImagePreset,
} from '../shared/imagePlan';
import type { FlagChanges } from '../shared/mediaTypes';
import { renameTokenItems, sampleForToken } from '../shared/renamePlan';
import type { Side } from '../shared/sides';

export interface ChangeRenameNumberText {
  readonly counterStart: string;
  readonly counterStep: string;
  readonly counterDigits: string;
}

export interface ChangeImageNumberText {
  readonly width: string;
  readonly height: string;
  readonly percent: string;
  readonly quality: string;
}

export interface ChangeDatesForm {
  readonly targets: DateTargets;
  readonly actionKind: DateAction['kind'];
  readonly dateText: string;
  readonly timeText: string;
  readonly stepSecondsText: string;
  readonly offsetMinutes: number;
  readonly shiftDaysText: string;
  readonly shiftHoursText: string;
  readonly shiftMinutesText: string;
  readonly shiftSecondsText: string;
  readonly syncSource: DateSource;
}

export type ChangeSortBy =
  'none' | 'name' | 'date' | 'flags' | 'size' | 'dimensions';

export interface ChangeFilesSession {
  readonly tab: string;
  readonly side: Side;
  readonly folder: string;
  readonly activeTab: ChangeTab;
  readonly items: readonly ChangeFileInfo[];
  readonly existingRelatives: readonly string[];
  readonly recent: readonly RenameConfig[];
  readonly recentImages: readonly ImageConfig[];
  readonly canUndo: boolean;
  readonly mediaLoading: boolean;
  readonly progress: ChangeProgress | undefined;
  readonly selectedRelative: string | undefined;
  readonly rename: RenameConfig;
  readonly renameText: ChangeRenameNumberText;
  readonly dates: ChangeDatesForm;
  readonly datesTouched: boolean;
  readonly attributes: FlagChanges;
  readonly images: ImageConfig;
  readonly imagesText: ChangeImageNumberText;
  readonly share: number;
  readonly sortBy: ChangeSortBy;
  readonly sortDescending: boolean;
  readonly askingPreset:
    | { readonly kind: 'rename' | 'images'; readonly typed?: KeptTyped }
    | undefined;
  readonly fresh: boolean;
}

export function clampedInteger(
  raw: string,
  fallback: number,
  min: number,
  max: number,
): number {
  const trimmed = raw.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (Number.isNaN(parsed)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, parsed));
}

export function strictInteger(
  raw: string,
  min: number,
  max: number,
): number | undefined {
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return undefined;
  }
  const parsed = Number.parseInt(trimmed, 10);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return undefined;
  }
  return parsed;
}

export interface ImageInputValidation {
  readonly width: boolean;
  readonly height: boolean;
  readonly percent: boolean;
  readonly quality: boolean;
  readonly any: boolean;
}

export function imageInputErrors(
  text: ChangeImageNumberText,
  config: ImageConfig,
): ImageInputValidation {
  const fitWidth =
    config.mode === 'fit' &&
    text.width.trim() !== '' &&
    strictInteger(text.width, ...imageNumberBounds.width) === undefined;
  const fitHeight =
    config.mode === 'fit' &&
    text.height.trim() !== '' &&
    strictInteger(text.height, ...imageNumberBounds.height) === undefined;
  const fitBothEmpty =
    config.mode === 'fit' &&
    text.width.trim() === '' &&
    text.height.trim() === '';
  const width = fitWidth || fitBothEmpty;
  const height = fitHeight || fitBothEmpty;
  const percent =
    config.mode === 'percent' &&
    strictInteger(text.percent, ...imageNumberBounds.percent) === undefined;
  const quality =
    config.format !== 'png' &&
    strictInteger(text.quality, ...imageNumberBounds.quality) === undefined;
  return {
    width,
    height,
    percent,
    quality,
    any: width || height || percent || quality,
  };
}

export const imageNumberBounds = {
  width: imageDimensionBounds,
  height: imageDimensionBounds,
  percent: imagePercentBounds,
  quality: imageQualityBounds,
};

export function imagesTextOf(config: ImageConfig): ChangeImageNumberText {
  return {
    width: config.width === undefined ? '' : String(config.width),
    height: config.height === undefined ? '' : String(config.height),
    percent: String(config.percent),
    quality: String(config.quality),
  };
}

export const renameNumberBounds = {
  counterStart: [0, 1_000_000] as const,
  counterStep: [1, 100_000] as const,
  counterDigits: [1, 8] as const,
};

export const dateNumberBounds = {
  stepSeconds: [-86_400, 86_400] as const,
  shiftDays: [-36_500, 36_500] as const,
  shiftHours: [-876_000, 876_000] as const,
  shiftMinutes: [-52_560_000, 52_560_000] as const,
  shiftSeconds: [-52_560_000, 52_560_000] as const,
};

export function renameTextOf(config: RenameConfig): ChangeRenameNumberText {
  return {
    counterStart: String(config.counterStart),
    counterStep: String(config.counterStep),
    counterDigits: String(config.counterDigits),
  };
}

export function initialDatesForm(
  items: readonly ChangeFileInfo[],
): ChangeDatesForm {
  const firstWithDate = items.find(
    (item) => item.media?.date !== undefined || item.modified !== undefined,
  );
  const seed =
    firstWithDate?.media?.date ??
    (firstWithDate?.modified === undefined
      ? datePartsOfTimestamp(Date.now())
      : datePartsOfTimestamp(firstWithDate.modified));
  const now = seed ?? {
    year: 2026,
    month: 1,
    day: 1,
    hour: 12,
    minute: 0,
    second: 0,
  };
  return {
    targets: defaultDateTargets,
    actionKind: 'set',
    dateText: dateTextOf(now),
    timeText: timeTextOf(now, ':'),
    stepSecondsText: '1',
    offsetMinutes: now.offsetMinutes ?? localOffsetOfDateParts(now),
    shiftDaysText: '0',
    shiftHoursText: '0',
    shiftMinutesText: '0',
    shiftSecondsText: '0',
    syncSource: 'modified',
  };
}

export function createChangeFilesSession(options: {
  readonly tab: string;
  readonly side: Side;
  readonly folder: string;
  readonly activeTab: ChangeTab;
  readonly items: readonly ChangeFileInfo[];
  readonly existingRelatives?: readonly string[] | undefined;
  readonly recent: readonly RenameConfig[];
  readonly recentImages?: readonly ImageConfig[] | undefined;
  readonly lastImageConfig?: ImageConfig | undefined;
  readonly canUndo: boolean;
  readonly mediaLoading: boolean;
  readonly progress?: ChangeProgress | undefined;
}): ChangeFilesSession {
  const images = options.lastImageConfig ?? defaultImageConfig;
  return {
    tab: options.tab,
    side: options.side,
    folder: options.folder,
    activeTab: options.activeTab,
    items: options.items,
    existingRelatives:
      options.existingRelatives ?? options.items.map((item) => item.relative),
    recent: options.recent,
    recentImages: options.recentImages ?? [],
    canUndo: options.canUndo,
    mediaLoading: options.mediaLoading,
    progress: options.progress,
    selectedRelative: options.items[0]?.relative,
    rename: defaultRenameConfig,
    renameText: renameTextOf(defaultRenameConfig),
    dates: initialDatesForm(options.items),
    datesTouched: false,
    attributes: defaultFlagChanges,
    images,
    imagesText: imagesTextOf(images),
    share: 0.5,
    sortBy: 'none',
    sortDescending: false,
    askingPreset: undefined,
    fresh: true,
  };
}

export function dateActionOfForm(form: ChangeDatesForm): DateAction {
  if (form.actionKind === 'set') {
    const parsed = parseDateInput(
      form.dateText,
      form.timeText,
      form.offsetMinutes,
    );
    return {
      kind: 'set',
      date: parsed ?? {
        year: 0,
        month: 0,
        day: 0,
        hour: 0,
        minute: 0,
        second: 0,
      },
      stepSeconds: clampedInteger(
        form.stepSecondsText,
        0,
        ...dateNumberBounds.stepSeconds,
      ),
    };
  }
  if (form.actionKind === 'shift') {
    return {
      kind: 'shift',
      days: clampedInteger(
        form.shiftDaysText,
        0,
        ...dateNumberBounds.shiftDays,
      ),
      hours: clampedInteger(
        form.shiftHoursText,
        0,
        ...dateNumberBounds.shiftHours,
      ),
      minutes: clampedInteger(
        form.shiftMinutesText,
        0,
        ...dateNumberBounds.shiftMinutes,
      ),
      seconds: clampedInteger(
        form.shiftSecondsText,
        0,
        ...dateNumberBounds.shiftSeconds,
      ),
    };
  }
  if (form.actionKind === 'fromFilename') {
    return { kind: 'fromFilename' };
  }
  return { kind: 'sync', source: form.syncSource };
}

export function reorderItems(
  items: readonly ChangeFileInfo[],
  from: number,
  to: number,
): readonly ChangeFileInfo[] {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length
  ) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(from, 1);
  if (moved === undefined) {
    return items;
  }
  copy.splice(to, 0, moved);
  return copy;
}

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

function itemTimestampOf(item: ChangeFileInfo): number {
  if (item.media?.date !== undefined) {
    return timestampOfDateParts(item.media.date);
  }
  return item.modified ?? item.created ?? 0;
}

function itemPixelCountOf(item: ChangeFileInfo): number {
  const dims = visualDimensionsOf(item.media);
  return dims === undefined ? -1 : dims.width * dims.height;
}

export function sortChangeItemsBy(
  items: readonly ChangeFileInfo[],
  by: Exclude<ChangeSortBy, 'none'>,
  descending: boolean,
  platform?: string,
): readonly ChangeFileInfo[] {
  const dir = descending ? -1 : 1;
  return [...items].toSorted((a, b) => {
    const primary =
      by === 'name'
        ? collator.compare(a.relative, b.relative)
        : by === 'date'
          ? itemTimestampOf(a) - itemTimestampOf(b)
          : by === 'size'
            ? (a.size ?? -1) - (b.size ?? -1)
            : by === 'dimensions'
              ? itemPixelCountOf(a) - itemPixelCountOf(b)
              : collator.compare(
                  formatFlagsSummary(a.flags, platform),
                  formatFlagsSummary(b.flags, platform),
                );
    return (primary || collator.compare(a.relative, b.relative)) * dir;
  });
}

export function insertTokenAt(
  template: string,
  token: string,
  start: number | null,
  end: number | null,
): { readonly value: string; readonly caret: number } {
  const from = start ?? template.length;
  const to = end ?? from;
  const value = `${template.slice(0, from)}${token}${template.slice(to)}`;
  return { value, caret: from + token.length };
}

const accessKeys = '123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

export function tokenMenuItems(
  firstFile: ChangeFileInfo | undefined,
  rootFolder: string,
  config: RenameConfig,
  platform: string | undefined,
  onInsert: (token: string) => void,
): ContextMenuItem[] {
  const { commander } = strings;
  const fileItems = renameTokenItems.filter((item) => item.group === 'file');
  const mediaItems = renameTokenItems.filter((item) => item.group === 'media');
  const build = (item: (typeof renameTokenItems)[number]): ContextMenuItem => {
    const description = commander.changeTokenDescriptions[item.descriptionKey];
    const sample = sampleForToken(
      item.token,
      firstFile,
      rootFolder,
      config,
      platform,
    );
    return {
      label: sample === '' ? description : `${description} (${sample})`,
      details: [{ hash: item.token.padEnd(15) }],
      onClick: () => onInsert(item.token),
    };
  };
  return [
    { label: commander.changeTokenGroupFile, disabled: true },
    ...fileItems.map(build),
    { separator: true },
    { label: commander.changeTokenGroupMedia, disabled: true },
    ...mediaItems.map(build),
    { separator: true },
    { label: commander.changeTokenModifiers, disabled: true },
  ];
}

export function presetMenuItems(options: {
  readonly presets: readonly RenamePreset[];
  readonly recent: readonly RenameConfig[];
  readonly current: RenameConfig;
  readonly onSave: () => void;
  readonly onReset: () => void;
  readonly onLoad: (config: RenameConfig) => void;
  readonly onRemove: (name: string) => void;
}): ContextMenuItem[] {
  const { commander } = strings;
  const items: ContextMenuItem[] = [
    { label: commander.changeSavePreset, onClick: options.onSave },
    { label: commander.changeResetForm, onClick: options.onReset },
  ];
  if (options.presets.length > 0) {
    items.push({ separator: true });
    items.push({ label: commander.changeSavedPresets, disabled: true });
    options.presets.forEach((preset, index) => {
      const config = configOfPreset(preset);
      items.push({
        label: preset.name,
        accessKey: accessKeys.charAt(index) || undefined,
        checked: sameRenameConfig(options.current, config),
        details: [{ hash: preset.template }],
        onClick: () => options.onLoad(config),
        onRemove: () => options.onRemove(preset.name),
        removeTitle: commander.changeRemovePresetOf(preset.name),
      });
    });
  }
  if (options.recent.length > 0) {
    items.push({ separator: true });
    items.push({ label: commander.changeRecentPresets, disabled: true });
    for (const entry of options.recent) {
      items.push({
        label: recentConfigSummary(entry),
        checked: sameRenameConfig(options.current, entry),
        onClick: () => options.onLoad(entry),
      });
    }
  }
  return items;
}

function imagePresetSummary(config: ImageConfig): string {
  return strings.commander.changeImagePresetDetail(
    config.mode,
    config.width,
    config.height,
    config.percent,
    config.format,
    config.quality,
    config.outputMode,
  );
}

export function imagePresetMenuItems(options: {
  readonly presets: readonly ImagePreset[];
  readonly recent: readonly ImageConfig[];
  readonly current: ImageConfig;
  readonly canSave?: boolean;
  readonly onSave: () => void;
  readonly onReset: () => void;
  readonly onLoad: (config: ImageConfig) => void;
  readonly onRemove: (name: string) => void;
}): ContextMenuItem[] {
  const { commander } = strings;
  const items: ContextMenuItem[] = [
    {
      label: commander.changeSavePreset,
      disabled: options.canSave === false,
      onClick: options.onSave,
    },
    { label: commander.changeResetForm, onClick: options.onReset },
  ];
  if (options.presets.length > 0) {
    items.push({ separator: true });
    items.push({ label: commander.changeSavedPresets, disabled: true });
    options.presets.forEach((preset, index) => {
      const config = configOfImagePreset(preset);
      items.push({
        label: preset.name,
        accessKey: accessKeys.charAt(index) || undefined,
        checked: sameImageConfig(options.current, config),
        details: [imagePresetSummary(config)],
        onClick: () => options.onLoad(config),
        onRemove: () => options.onRemove(preset.name),
        removeTitle: commander.changeRemovePresetOf(preset.name),
      });
    });
  }
  if (options.recent.length > 0) {
    items.push({ separator: true });
    items.push({ label: commander.changeRecentPresets, disabled: true });
    for (const entry of options.recent) {
      items.push({
        label: imagePresetSummary(entry),
        checked: sameImageConfig(options.current, entry),
        onClick: () => options.onLoad(entry),
      });
    }
  }
  return items;
}

const timezoneOffsets: readonly {
  readonly minutes: number;
  readonly label: string;
}[] = [
  { minutes: -720, label: 'UTC-12:00' },
  { minutes: -660, label: 'UTC-11:00' },
  { minutes: -600, label: 'UTC-10:00' },
  { minutes: -540, label: 'UTC-09:00' },
  { minutes: -480, label: 'UTC-08:00' },
  { minutes: -420, label: 'UTC-07:00' },
  { minutes: -360, label: 'UTC-06:00' },
  { minutes: -300, label: 'UTC-05:00' },
  { minutes: -240, label: 'UTC-04:00' },
  { minutes: -180, label: 'UTC-03:00' },
  { minutes: -120, label: 'UTC-02:00' },
  { minutes: -60, label: 'UTC-01:00' },
  { minutes: 0, label: 'UTC+00:00' },
  { minutes: 60, label: 'UTC+01:00' },
  { minutes: 120, label: 'UTC+02:00' },
  { minutes: 180, label: 'UTC+03:00' },
  { minutes: 240, label: 'UTC+04:00' },
  { minutes: 300, label: 'UTC+05:00' },
  { minutes: 330, label: 'UTC+05:30' },
  { minutes: 360, label: 'UTC+06:00' },
  { minutes: 420, label: 'UTC+07:00' },
  { minutes: 480, label: 'UTC+08:00' },
  { minutes: 540, label: 'UTC+09:00' },
  { minutes: 600, label: 'UTC+10:00' },
  { minutes: 660, label: 'UTC+11:00' },
  { minutes: 720, label: 'UTC+12:00' },
];

export function timezoneLabelOf(minutes: number): string {
  const known = timezoneOffsets.find((zone) => zone.minutes === minutes);
  if (known !== undefined) {
    return known.label;
  }
  const sign = minutes >= 0 ? '+' : '-';
  const abs = Math.abs(minutes);
  const hours = String(Math.floor(abs / 60)).padStart(2, '0');
  const mins = String(abs % 60).padStart(2, '0');
  return `UTC${sign}${hours}:${mins}`;
}

export function timezoneMenuItems(
  currentMinutes: number,
  onPick: (minutes: number) => void,
): ContextMenuItem[] {
  const known = timezoneOffsets.some((zone) => zone.minutes === currentMinutes);
  const list = known
    ? timezoneOffsets
    : [
        { minutes: currentMinutes, label: timezoneLabelOf(currentMinutes) },
        ...timezoneOffsets,
      ];
  return list.map((zone) => ({
    label: zone.label,
    checked: zone.minutes === currentMinutes,
    onClick: () => onPick(zone.minutes),
  }));
}
