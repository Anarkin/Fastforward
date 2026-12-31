import {
  characterKind,
  replaceMatches,
  validSearch,
} from '../../../lib/shared/textMatches';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  datePartsOfTimestamp,
  dateTextOf,
  formatDatePattern,
  timeTextOf,
  type DateParts,
} from './dateParts';
import { nameProblem } from './names';
import type { ChangeFileInfo, RenameCase, RenameConfig } from './changeFiles';
import {
  isSafeRelative,
  joinRelative,
  keyForPlatform,
  parentNameOf,
  relativeBaseOf,
  relativeDirOf,
  remapperOf,
  remapRelative,
  separatorOf,
  splitStemAndExt,
} from './renamePaths';

export {
  isSafeRelative,
  relativeBaseOf,
  relativeDirOf,
  remapperOf,
  remapRelative,
  splitStemAndExt,
};

function isLetterChar(char: string): boolean {
  return char !== '_' && !/^\d$/.test(char) && characterKind(char) === 'word';
}

function toTitleCase(value: string): string {
  let out = '';
  let start = true;
  for (const char of value) {
    if (isLetterChar(char)) {
      out += start ? char.toUpperCase() : char.toLowerCase();
      start = false;
    } else {
      out += char;
      start = true;
    }
  }
  return out;
}

function toFirstUpper(value: string): string {
  let out = '';
  let capitalized = false;
  for (const char of value) {
    if (!capitalized && isLetterChar(char)) {
      out += char.toUpperCase();
      capitalized = true;
    } else {
      out += char.toLowerCase();
    }
  }
  return out;
}

function applyCaseModifier(value: string, mode: RenameCase): string {
  switch (mode) {
    case 'lower':
      return value.toLowerCase();
    case 'upper':
      return value.toUpperCase();
    case 'first':
      return toFirstUpper(value);
    case 'title':
      return toTitleCase(value);
    default:
      return value;
  }
}

function applyFileCase(
  value: string,
  folder: boolean,
  mode: RenameCase,
): string {
  if (mode === 'unchanged') {
    return value;
  }
  if (mode === 'lower' || mode === 'upper') {
    return applyCaseModifier(value, mode);
  }
  const { stem, dotExt } = splitStemAndExt(value, folder);
  return `${applyCaseModifier(stem, mode)}${dotExt}`;
}

function applySlice(value: string, rangeText: string): string | undefined {
  const match = /^(\d*)-(\d*)$/.exec(rangeText);
  if (match === null) {
    const single = /^(\d+)$/.exec(rangeText);
    if (single === null) {
      return undefined;
    }
    const index = Number(single[1]) - 1;
    const chars = Array.from(value);
    return index >= 0 ? (chars[index] ?? '') : '';
  }
  const chars = Array.from(value);
  const start = match[1] === '' ? 0 : Math.max(0, Number(match[1]) - 1);
  const end = match[2] === '' ? chars.length : Math.max(0, Number(match[2]));
  return chars.slice(start, end).join('');
}

const pad2 = (value: number): string => String(value).padStart(2, '0');
const pad4 = (value: number): string => String(value).padStart(4, '0');

const knownDateFields: ReadonlySet<string> = new Set([
  'date',
  'time',
  'year',
  'yy',
  'month',
  'day',
  'hour',
  'minute',
  'second',
]);

function datePartValue(
  parts: DateParts | undefined,
  field: string,
):
  | { readonly recognized: false }
  | {
      readonly recognized: true;
      readonly value: string;
      readonly missing: boolean;
    } {
  if (!knownDateFields.has(field)) {
    return { recognized: false };
  }
  if (parts === undefined) {
    return { recognized: true, value: '', missing: true };
  }
  switch (field) {
    case 'date':
      return { recognized: true, value: dateTextOf(parts), missing: false };
    case 'time':
      return {
        recognized: true,
        value: timeTextOf(parts, '-'),
        missing: false,
      };
    case 'year':
      return { recognized: true, value: pad4(parts.year), missing: false };
    case 'yy':
      return {
        recognized: true,
        value: pad2(parts.year % 100),
        missing: false,
      };
    case 'month':
      return { recognized: true, value: pad2(parts.month), missing: false };
    case 'day':
      return { recognized: true, value: pad2(parts.day), missing: false };
    case 'hour':
      return { recognized: true, value: pad2(parts.hour), missing: false };
    case 'minute':
      return { recognized: true, value: pad2(parts.minute), missing: false };
    default:
      return { recognized: true, value: pad2(parts.second), missing: false };
  }
}

function parseCaseModifier(value: string): RenameCase | undefined {
  if (
    value === 'lower' ||
    value === 'upper' ||
    value === 'first' ||
    value === 'title'
  ) {
    return value;
  }
  return undefined;
}

interface TokenEvalContext {
  readonly file: ChangeFileInfo;
  readonly rootFolder: string;
  readonly counterValue: number;
  readonly counterDigits: number;
  readonly mediaLoaded: boolean;
  readonly platform: string | undefined;
}

interface TokenEvalResult {
  readonly text: string;
  readonly missingMedia: boolean;
  readonly loadingMedia: boolean;
  readonly missingDate: boolean;
  readonly recognized: boolean;
}

function literalToken(rawBody: string): TokenEvalResult {
  return {
    text: `[${rawBody}]`,
    missingMedia: false,
    loadingMedia: false,
    missingDate: false,
    recognized: false,
  };
}

function evaluateToken(
  rawBody: string,
  context: TokenEvalContext,
): TokenEvalResult {
  const parts = rawBody.split(':');
  let caseMod: RenameCase = 'unchanged';
  if (parts.length > 1) {
    const tail = parts.at(-1) ?? '';
    const parsed = parseCaseModifier(tail);
    if (parsed !== undefined) {
      caseMod = parsed;
      parts.pop();
    }
  }
  const head = parts[0] ?? '';
  const arg = parts.length > 1 ? parts.slice(1).join(':') : undefined;
  const { stem, ext, dotExt } = splitStemAndExt(
    context.file.name,
    context.file.folder,
  );
  const done = (
    text: string,
    missingMedia = false,
    missingDate = false,
  ): TokenEvalResult => {
    const loadingMedia = missingMedia && !context.mediaLoaded;
    return {
      text: applyCaseModifier(text, caseMod),
      missingMedia: missingMedia && context.mediaLoaded,
      loadingMedia,
      missingDate,
      recognized: true,
    };
  };

  if (head === 'name') {
    if (arg === undefined) {
      return done(stem);
    }
    const sliced = applySlice(stem, arg);
    return sliced === undefined ? literalToken(rawBody) : done(sliced);
  }
  if (head === '.ext') {
    return arg === undefined ? done(dotExt) : literalToken(rawBody);
  }
  if (head === 'ext') {
    return arg === undefined ? done(ext) : literalToken(rawBody);
  }
  if (head === 'full') {
    return arg === undefined ? done(context.file.name) : literalToken(rawBody);
  }
  if (head === 'parent') {
    const depth = arg === undefined ? 1 : Number(arg);
    if (!Number.isInteger(depth) || depth < 1) {
      return literalToken(rawBody);
    }
    return done(
      parentNameOf(
        context.rootFolder,
        context.file.relative,
        depth,
        context.platform,
      ),
    );
  }
  if (head === 'counter') {
    const digits = arg === undefined ? context.counterDigits : Number(arg);
    const width =
      Number.isInteger(digits) && digits >= 1 && digits <= 8
        ? digits
        : context.counterDigits;
    return done(String(context.counterValue).padStart(width, '0'));
  }
  if (head === 'media' && arg !== undefined) {
    const mediaDate = context.file.media?.date;
    if (mediaDate === undefined) {
      return done('', true, false);
    }
    return done(formatDatePattern(mediaDate, arg));
  }
  if (head.startsWith('media.') && arg === undefined) {
    const field = head.slice('media.'.length);
    if (field === 'camera') {
      const camera = context.file.media?.camera;
      return camera === undefined ? done('', true, false) : done(camera);
    }
    if (field === 'width') {
      const width = context.file.media?.width;
      return width === undefined ? done('', true, false) : done(String(width));
    }
    if (field === 'height') {
      const height = context.file.media?.height;
      return height === undefined
        ? done('', true, false)
        : done(String(height));
    }
    const resolved = datePartValue(context.file.media?.date, field);
    if (!resolved.recognized) {
      return literalToken(rawBody);
    }
    return done(resolved.value, resolved.missing, false);
  }
  if (head === 'modified' && arg !== undefined) {
    const modified =
      context.file.modified === undefined
        ? undefined
        : datePartsOfTimestamp(context.file.modified);
    return modified === undefined
      ? done('', false, true)
      : done(formatDatePattern(modified, arg));
  }
  if (head.startsWith('modified.') && arg === undefined) {
    const field = head.slice('modified.'.length);
    const modified =
      context.file.modified === undefined
        ? undefined
        : datePartsOfTimestamp(context.file.modified);
    const resolved = datePartValue(modified, field);
    if (!resolved.recognized) {
      return literalToken(rawBody);
    }
    return done(resolved.value, false, resolved.missing);
  }
  if (head === 'created' && arg !== undefined) {
    const created =
      context.file.created === undefined
        ? undefined
        : datePartsOfTimestamp(context.file.created);
    return created === undefined
      ? done('', false, true)
      : done(formatDatePattern(created, arg));
  }
  if (head.startsWith('created.') && arg === undefined) {
    const field = head.slice('created.'.length);
    const created =
      context.file.created === undefined
        ? undefined
        : datePartsOfTimestamp(context.file.created);
    const resolved = datePartValue(created, field);
    if (!resolved.recognized) {
      return literalToken(rawBody);
    }
    return done(resolved.value, false, resolved.missing);
  }
  return literalToken(rawBody);
}

const tokenPattern = /\[([^[\]]+)\]/g;

type RenameStatus =
  | 'unchanged'
  | 'rename'
  | 'loadingMedia'
  | 'missingMedia'
  | 'missingDate'
  | 'duplicate'
  | 'invalid'
  | 'badPattern';

export interface RenamePlanItem {
  readonly relative: string;
  readonly currentName: string;
  readonly newName: string;
  readonly newRelative: string;
  readonly status: RenameStatus;
  readonly problem?: Sentence | undefined;
}

export interface RenamePlan {
  readonly items: readonly RenamePlanItem[];
  readonly renameCount: number;
  readonly loadingCount: number;
  readonly warningCount: number;
  readonly errorCount: number;
  readonly badPattern: boolean;
}

export function planRenames(
  files: readonly ChangeFileInfo[],
  rootFolder: string,
  config: RenameConfig,
  platform: string | undefined,
  mediaLoaded = true,
): RenamePlan {
  const badPattern =
    config.find !== '' && !validSearch(config.find, config.findOptions);
  const perFolderIndex = new Map<string, number>();

  const draft = files.map((file, globalIndex) => {
    const dir = relativeDirOf(file.relative, platform);
    const dirKey = keyForPlatform(dir, platform);
    const folderCount = perFolderIndex.get(dirKey) ?? 0;
    perFolderIndex.set(dirKey, folderCount + 1);
    const stepIndex = config.perFolder ? folderCount : globalIndex;
    const counterValue = config.counterStart + stepIndex * config.counterStep;

    let missingMedia = false;
    let loadingMedia = false;
    let missingDate = false;
    let produced = config.template.replace(
      tokenPattern,
      (_full, body: string) => {
        const evaluated = evaluateToken(body, {
          file,
          rootFolder,
          counterValue,
          counterDigits: config.counterDigits,
          mediaLoaded,
          platform,
        });
        if (evaluated.loadingMedia) {
          loadingMedia = true;
        }
        if (evaluated.missingMedia) {
          missingMedia = true;
        }
        if (evaluated.missingDate) {
          missingDate = true;
        }
        return evaluated.text;
      },
    );

    if (!badPattern && config.find !== '') {
      produced = replaceMatches(
        produced,
        config.find,
        config.findOptions,
        config.replace,
        config.firstOnly,
      );
    }

    produced = applyFileCase(produced, file.folder, config.caseMode);
    return {
      file,
      dir,
      dirKey,
      produced,
      loadingMedia,
      missingMedia,
      missingDate,
    };
  });

  if (badPattern) {
    return {
      items: draft.map((entry) => ({
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName: entry.file.name,
        newRelative: entry.file.relative,
        status: 'badPattern',
      })),
      renameCount: 0,
      loadingCount: 0,
      warningCount: 0,
      errorCount: draft.length,
      badPattern: true,
    };
  }

  const finalNames: string[] = draft.map((entry) => entry.produced);
  const seenPerFolder = new Map<string, number[]>();
  const reservedKeys = new Set<string>();
  const plannedKeys = new Set<string>();
  const fixedIndexes = new Set<number>();
  const recordSeen = (key: string, index: number): void => {
    const list = seenPerFolder.get(key);
    if (list === undefined) {
      seenPerFolder.set(key, [index]);
    } else {
      list.push(index);
    }
  };

  for (let i = 0; i < draft.length; i++) {
    const entry = draft[i];
    const candidate = finalNames[i];
    const staysOnDisk =
      entry.loadingMedia ||
      entry.missingMedia ||
      entry.missingDate ||
      nameProblem(candidate, platform) !== undefined ||
      candidate === entry.file.name;
    if (staysOnDisk) {
      const currentKey = `${entry.dirKey}\0${keyForPlatform(entry.file.name, platform)}`;
      fixedIndexes.add(i);
      reservedKeys.add(currentKey);
      recordSeen(currentKey, i);
    } else {
      plannedKeys.add(
        `${entry.dirKey}\0${keyForPlatform(candidate, platform)}`,
      );
    }
  }

  for (let i = 0; i < draft.length; i++) {
    if (fixedIndexes.has(i)) {
      continue;
    }
    const entry = draft[i];
    const candidate = finalNames[i];
    const folderAndName = `${entry.dirKey}\0${keyForPlatform(candidate, platform)}`;
    if (config.autoNumberDuplicates && reservedKeys.has(folderAndName)) {
      const { stem, dotExt } = splitStemAndExt(candidate, entry.file.folder);
      let suffix = 2;
      let unique = `${stem} (${suffix})${dotExt}`;
      let uniqueKey = `${entry.dirKey}\0${keyForPlatform(unique, platform)}`;
      while (reservedKeys.has(uniqueKey) || plannedKeys.has(uniqueKey)) {
        suffix++;
        unique = `${stem} (${suffix})${dotExt}`;
        uniqueKey = `${entry.dirKey}\0${keyForPlatform(unique, platform)}`;
      }
      finalNames[i] = unique;
      reservedKeys.add(uniqueKey);
      continue;
    }
    reservedKeys.add(folderAndName);
    recordSeen(folderAndName, i);
  }

  const duplicateIndexes = new Set<number>();
  if (!config.autoNumberDuplicates) {
    for (const indexes of seenPerFolder.values()) {
      if (indexes.length > 1) {
        for (const index of indexes) {
          duplicateIndexes.add(index);
        }
      }
    }
  }

  let renameCount = 0;
  let loadingCount = 0;
  let warningCount = 0;
  let errorCount = 0;

  const items: RenamePlanItem[] = draft.map((entry, index) => {
    if (entry.loadingMedia) {
      loadingCount++;
      return {
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName: entry.file.name,
        newRelative: entry.file.relative,
        status: 'loadingMedia',
      };
    }
    if (entry.missingMedia) {
      warningCount++;
      return {
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName: entry.file.name,
        newRelative: entry.file.relative,
        status: 'missingMedia',
      };
    }
    if (entry.missingDate) {
      warningCount++;
      return {
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName: entry.file.name,
        newRelative: entry.file.relative,
        status: 'missingDate',
      };
    }
    const newName = finalNames[index];
    const separator = separatorOf(entry.file.relative, platform);
    const problem = nameProblem(newName, platform);
    if (problem !== undefined) {
      errorCount++;
      return {
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName,
        newRelative: joinRelative(entry.dir, newName, separator),
        status: 'invalid',
        problem,
      };
    }
    if (duplicateIndexes.has(index)) {
      errorCount++;
      return {
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName,
        newRelative: joinRelative(entry.dir, newName, separator),
        status: 'duplicate',
      };
    }
    if (newName === entry.file.name) {
      return {
        relative: entry.file.relative,
        currentName: entry.file.name,
        newName,
        newRelative: entry.file.relative,
        status: 'unchanged',
      };
    }
    renameCount++;
    return {
      relative: entry.file.relative,
      currentName: entry.file.name,
      newName,
      newRelative: joinRelative(entry.dir, newName, separator),
      status: 'rename',
    };
  });

  return {
    items,
    renameCount,
    loadingCount,
    warningCount,
    errorCount,
    badPattern: false,
  };
}

type TokenDescriptionKey =
  keyof typeof strings.commander.changeTokenDescriptions;

export interface TokenGroupItem {
  readonly token: string;
  readonly descriptionKey: TokenDescriptionKey;
  readonly group: 'file' | 'media';
}

export const renameTokenItems: readonly TokenGroupItem[] = [
  { token: '[name]', descriptionKey: 'name', group: 'file' },
  { token: '[.ext]', descriptionKey: 'dotExt', group: 'file' },
  { token: '[full]', descriptionKey: 'full', group: 'file' },
  { token: '[name:1-5]', descriptionKey: 'nameSlice', group: 'file' },
  { token: '[parent]', descriptionKey: 'parent', group: 'file' },
  { token: '[counter]', descriptionKey: 'counter', group: 'file' },
  { token: '[modified.date]', descriptionKey: 'modifiedDate', group: 'file' },
  { token: '[modified.time]', descriptionKey: 'modifiedTime', group: 'file' },
  { token: '[created.date]', descriptionKey: 'createdDate', group: 'file' },
  { token: '[created.time]', descriptionKey: 'createdTime', group: 'file' },
  { token: '[media.date]', descriptionKey: 'mediaDate', group: 'media' },
  { token: '[media.time]', descriptionKey: 'mediaTime', group: 'media' },
  { token: '[media.year]', descriptionKey: 'mediaYear', group: 'media' },
  { token: '[media.month]', descriptionKey: 'mediaMonth', group: 'media' },
  { token: '[media.day]', descriptionKey: 'mediaDay', group: 'media' },
  { token: '[media.hour]', descriptionKey: 'mediaHour', group: 'media' },
  { token: '[media.minute]', descriptionKey: 'mediaMinute', group: 'media' },
  { token: '[media.second]', descriptionKey: 'mediaSecond', group: 'media' },
  { token: '[media.camera]', descriptionKey: 'mediaCamera', group: 'media' },
  { token: '[media.width]', descriptionKey: 'mediaWidth', group: 'media' },
  { token: '[media.height]', descriptionKey: 'mediaHeight', group: 'media' },
];

export function sampleForToken(
  token: string,
  file: ChangeFileInfo | undefined,
  rootFolder: string,
  config: RenameConfig,
  platform?: string,
): string {
  if (file === undefined) {
    return '';
  }
  const inner = token.slice(1, -1);
  const result = evaluateToken(inner, {
    file,
    rootFolder,
    counterValue: config.counterStart,
    counterDigits: config.counterDigits,
    mediaLoaded: true,
    platform,
  });
  return result.missingMedia || result.missingDate || !result.recognized
    ? ''
    : result.text;
}
