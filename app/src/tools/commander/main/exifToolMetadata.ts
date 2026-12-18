import { randomBytes } from 'node:crypto';
import * as os from 'node:os';
import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { isRecord } from '../../../lib/shared/objects';
import {
  datePartsOfTimestamp,
  exifDateTextOf,
  exifDateWithOffsetOf,
  formatOffset,
  isoDateWithOffsetOf,
  parseMediaDate,
  timestampOfDateParts,
  type DateParts,
} from '../shared/dateParts';
import {
  isMediaFile,
  mediaWriteKind,
  type MediaInfo,
} from '../shared/mediaTypes';
import type { ExifToolClient } from './exifTool';
import type { MediaMetadataAccess } from './mediaMetadata';

const readTags = [
  '-json',
  '-G1',
  '-s',
  '-api',
  'QuickTimeUTC=1',
  '-DateTimeOriginal',
  '-CreateDate',
  '-ModifyDate',
  '-OffsetTimeOriginal',
  '-OffsetTimeDigitized',
  '-OffsetTime',
  '-XMP:DateCreated',
  '-PNG:CreationTime',
  '-Keys:CreationDate',
  '-QuickTime:CreateDate',
  '-QuickTime:MediaCreateDate',
  '-QuickTime:TrackCreateDate',
  '-Matroska:DateTimeOriginal',
  '-Make',
  '-Model',
  '-ImageWidth',
  '-ImageHeight',
  '-ExifImageWidth',
  '-ExifImageHeight',
  '-IFD0:Orientation#',
  '-QuickTime:Rotation#',
  '-GIF:FrameCount',
  '-PNG:AnimationFrames',
  '-RIFF:WebP_Flags#',
  '-RIFF:AnimationLoopCount',
  '-QuickTime:MajorBrand#',
  '-QuickTime:CompatibleBrands#',
] as const;

const batchLimit = 200;

function fieldOf(
  record: Readonly<Record<string, unknown>>,
  ...keys: readonly string[]
): unknown {
  for (const key of keys) {
    const value = record[key];
    if (value !== undefined && value !== null && value !== '') {
      return value;
    }
  }
  return undefined;
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? Math.trunc(value)
    : undefined;
}

function dimensionOf(
  record: Readonly<Record<string, unknown>>,
  preferredKeys: readonly string[],
  suffixes: readonly string[],
): number | undefined {
  for (const key of preferredKeys) {
    const found = numberOf(record[key]);
    if (found !== undefined) {
      return found;
    }
  }
  for (const [key, value] of Object.entries(record)) {
    if (
      !key.startsWith('IFD1:') &&
      suffixes.some((suffix) => key.endsWith(suffix))
    ) {
      const found = numberOf(value);
      if (found !== undefined) {
        return found;
      }
    }
  }
  return undefined;
}

const avifIrotToExif: Readonly<Record<number, number>> = {
  0: 1,
  1: 8,
  2: 3,
  3: 6,
};

function orientationOf(
  record: Readonly<Record<string, unknown>>,
  file: string,
): number | undefined {
  if (/\.avif$/i.test(file)) {
    const raw = record['QuickTime:Rotation'];
    if (typeof raw === 'number' && Number.isInteger(raw)) {
      return avifIrotToExif[raw];
    }
    return undefined;
  }
  const direct = numberOf(record['IFD0:Orientation']);
  return direct !== undefined && direct >= 1 && direct <= 8
    ? direct
    : undefined;
}

function hasAvisBrand(value: unknown): boolean {
  if (typeof value === 'string') {
    return value.trim().toLowerCase() === 'avis';
  }
  if (Array.isArray(value)) {
    return value.some(
      (entry) =>
        typeof entry === 'string' && entry.trim().toLowerCase() === 'avis',
    );
  }
  return false;
}

function animatedOf(record: Readonly<Record<string, unknown>>): boolean {
  const gifFrames = numberOf(record['GIF:FrameCount']);
  if (gifFrames !== undefined && gifFrames > 1) {
    return true;
  }
  const pngFrames = numberOf(record['PNG:AnimationFrames']);
  if (pngFrames !== undefined && pngFrames > 1) {
    return true;
  }
  const webpFlags = record['RIFF:WebP_Flags'];
  if (
    typeof webpFlags === 'number' &&
    Number.isFinite(webpFlags) &&
    (Math.trunc(webpFlags) & 2) !== 0
  ) {
    return true;
  }
  if (record['RIFF:AnimationLoopCount'] !== undefined) {
    return true;
  }
  if (
    hasAvisBrand(record['QuickTime:MajorBrand']) ||
    hasAvisBrand(record['QuickTime:CompatibleBrands'])
  ) {
    return true;
  }
  return false;
}

function stringOf(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

function cameraOf(
  record: Readonly<Record<string, unknown>>,
): string | undefined {
  const model = stringOf(
    fieldOf(record, 'IFD0:Model', 'Keys:Model', 'QuickTime:Model', 'XMP:Model'),
  );
  const make = stringOf(
    fieldOf(record, 'IFD0:Make', 'Keys:Make', 'QuickTime:Make', 'XMP:Make'),
  );
  if (model !== undefined) {
    if (
      make !== undefined &&
      model.slice(0, make.length).toLowerCase() !== make.toLowerCase()
    ) {
      return `${make} ${model}`;
    }
    return model;
  }
  return make;
}

function dateOfRecord(
  record: Readonly<Record<string, unknown>>,
  writeKind: MediaInfo['writeKind'],
): DateParts | undefined {
  const offsetOriginal = fieldOf(record, 'ExifIFD:OffsetTimeOriginal');
  const offsetDigitized = fieldOf(record, 'ExifIFD:OffsetTimeDigitized');
  const offsetModify = fieldOf(record, 'ExifIFD:OffsetTime');
  const candidates: readonly (readonly [unknown, unknown])[] =
    writeKind === 'video' || writeKind === 'readonly'
      ? [
          [fieldOf(record, 'Keys:CreationDate'), undefined],
          [fieldOf(record, 'QuickTime:CreateDate'), undefined],
          [fieldOf(record, 'QuickTime:MediaCreateDate'), undefined],
          [fieldOf(record, 'QuickTime:TrackCreateDate'), undefined],
          [fieldOf(record, 'Track1:MediaCreateDate'), undefined],
          [fieldOf(record, 'Track1:TrackCreateDate'), undefined],
          [fieldOf(record, 'Info:DateTimeOriginal'), undefined],
          [fieldOf(record, 'Matroska:DateTimeOriginal'), undefined],
          [fieldOf(record, 'ExifIFD:DateTimeOriginal'), offsetOriginal],
          [fieldOf(record, 'XMP-photoshop:DateCreated'), undefined],
          [fieldOf(record, 'XMP-xmp:CreateDate'), undefined],
        ]
      : [
          [fieldOf(record, 'ExifIFD:DateTimeOriginal'), offsetOriginal],
          [fieldOf(record, 'ExifIFD:CreateDate'), offsetDigitized],
          [fieldOf(record, 'XMP-photoshop:DateCreated'), undefined],
          [fieldOf(record, 'XMP-xmp:CreateDate'), undefined],
          [fieldOf(record, 'PNG:CreationTime'), undefined],
          [fieldOf(record, 'IFD0:ModifyDate'), offsetModify],
          [fieldOf(record, 'Keys:CreationDate'), undefined],
          [fieldOf(record, 'QuickTime:CreateDate'), undefined],
        ];
  for (const [raw, offset] of candidates) {
    const parsed = parseMediaDate(raw, offset);
    if (parsed !== undefined) {
      if (typeof raw === 'string' && raw.trim().endsWith('Z')) {
        return datePartsOfTimestamp(timestampOfDateParts(parsed)) ?? parsed;
      }
      return parsed;
    }
  }
  return undefined;
}

function resolvedKey(file: string, platform: NodeJS.Platform): string {
  const resolved = path.resolve(file);
  return platform === 'win32' || platform === 'darwin'
    ? resolved.normalize('NFC').toLowerCase()
    : resolved;
}

const widthKeys = [
  'File:ImageWidth',
  'RIFF:ImageWidth',
  'PNG:ImageWidth',
  'GIF:ImageWidth',
  'QuickTime:ImageWidth',
  'Track1:ImageWidth',
  'Matroska:ImageWidth',
  'IFD0:ImageWidth',
  'ExifIFD:ExifImageWidth',
] as const;

const heightKeys = [
  'File:ImageHeight',
  'RIFF:ImageHeight',
  'PNG:ImageHeight',
  'GIF:ImageHeight',
  'QuickTime:ImageHeight',
  'Track1:ImageHeight',
  'Matroska:ImageHeight',
  'IFD0:ImageHeight',
  'ExifIFD:ExifImageHeight',
] as const;

function parseExifToolRecords(
  output: string,
  requested: readonly string[],
  platform: NodeJS.Platform,
): Map<string, MediaInfo> {
  const result = new Map<string, MediaInfo>();
  for (const file of requested) {
    result.set(file, { writeKind: mediaWriteKind(file) });
  }
  const trimmed = output.trim();
  if (trimmed === '') {
    return result;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return result;
  }
  if (!Array.isArray(parsed)) {
    return result;
  }
  const byResolved = new Map<string, string>();
  for (const file of requested) {
    byResolved.set(resolvedKey(file, platform), file);
  }
  for (const entry of parsed) {
    if (!isRecord(entry)) {
      continue;
    }
    const sourceFile = entry.SourceFile;
    if (typeof sourceFile !== 'string') {
      continue;
    }
    const matched =
      byResolved.get(resolvedKey(sourceFile, platform)) ?? sourceFile;
    const writeKind = mediaWriteKind(matched);
    const date = dateOfRecord(entry, writeKind);
    const camera = cameraOf(entry);
    const width = dimensionOf(entry, widthKeys, [
      ':ImageWidth',
      ':ExifImageWidth',
    ]);
    const height = dimensionOf(entry, heightKeys, [
      ':ImageHeight',
      ':ExifImageHeight',
    ]);
    const orientation = orientationOf(entry, matched);
    const animated = animatedOf(entry);
    result.set(matched, {
      writeKind,
      ...(date !== undefined && { date }),
      ...(camera !== undefined && { camera }),
      ...(width !== undefined && { width }),
      ...(height !== undefined && { height }),
      ...(orientation !== undefined && { orientation }),
      ...(animated && { animated: true }),
    });
  }
  return result;
}

function safeExifToolPath(file: string): string | undefined {
  const resolved = path.resolve(file);
  if (/[\r\n\0]/.test(resolved) || /^[ \t#-]/.test(resolved)) {
    return undefined;
  }
  return resolved;
}

function exifToolWriteArgs(
  file: string,
  date: DateParts,
  fallbackOffsetMinutes: number,
): readonly string[] {
  const resolved = safeExifToolPath(file);
  if (resolved === undefined) {
    throw new Error(
      `Filename contains characters ExifTool cannot read: ${path.basename(file)}.`,
    );
  }
  const kind = mediaWriteKind(resolved);
  if (kind === 'image') {
    const offset = date.offsetMinutes ?? fallbackOffsetMinutes;
    const offsetText = formatOffset(offset);
    const wall = exifDateTextOf(date);
    const iso = isoDateWithOffsetOf(date, fallbackOffsetMinutes);
    return [
      '-P',
      '-overwrite_original',
      `-EXIF:DateTimeOriginal=${wall}`,
      `-EXIF:CreateDate=${wall}`,
      `-EXIF:ModifyDate=${wall}`,
      `-EXIF:OffsetTimeOriginal=${offsetText}`,
      `-EXIF:OffsetTimeDigitized=${offsetText}`,
      `-EXIF:OffsetTime=${offsetText}`,
      `-XMP:DateCreated=${iso}`,
      resolved,
    ];
  }
  if (kind === 'video') {
    const withOffset = exifDateWithOffsetOf(date, fallbackOffsetMinutes);
    return [
      '-P',
      '-overwrite_original',
      '-api',
      'QuickTimeUTC=1',
      `-Keys:CreationDate=${withOffset}`,
      `-QuickTime:CreateDate=${withOffset}`,
      `-QuickTime:ModifyDate=${withOffset}`,
      `-QuickTime:TrackCreateDate=${withOffset}`,
      `-QuickTime:TrackModifyDate=${withOffset}`,
      `-QuickTime:MediaCreateDate=${withOffset}`,
      `-QuickTime:MediaModifyDate=${withOffset}`,
      resolved,
    ];
  }
  throw new Error(`Media dates cannot be written to ${path.basename(file)}.`);
}

function exifToolCopyMetadataArgs(
  source: string,
  target: string,
  size: { readonly width: number; readonly height: number },
): readonly string[] {
  const safeSource = safeExifToolPath(source);
  if (safeSource === undefined) {
    throw new Error(
      `Filename contains characters ExifTool cannot read: ${path.basename(source)}.`,
    );
  }
  const safeTarget = safeExifToolPath(target);
  if (safeTarget === undefined) {
    throw new Error(
      `Filename contains characters ExifTool cannot read: ${path.basename(target)}.`,
    );
  }
  return [
    '-m',
    '-overwrite_original',
    '-TagsFromFile',
    safeSource,
    '-all:all',
    '--Orientation',
    '--IFD0:Orientation',
    '--EXIF:Orientation',
    '--IFD1:all',
    '--ThumbnailImage',
    '--PreviewImage',
    '--JpgFromRaw',
    '--OtherImage',
    '--XMP:Thumbnails',
    '--ICC_Profile',
    '--ColorSpace',
    '--InteropIndex',
    '--ICCProfileName',
    '--PNG:Gamma',
    '--PNG:ProfileName',
    '--PNG:SRGBRendering',
    '--ImageWidth',
    '--ImageHeight',
    '--ExifImageWidth',
    '--ExifImageHeight',
    '-EXIF:Orientation#=1',
    `-EXIF:ExifImageWidth=${Math.trunc(size.width)}`,
    `-EXIF:ExifImageHeight=${Math.trunc(size.height)}`,
    '-EXIF:ColorSpace#=1',
    '-ICC_Profile=',
    safeTarget,
  ];
}

const exifToolFormatToken = /%%|%[-+]?\d*[.:]?\d*[lu]?[cCdDfFeEtgso]/;

async function stagePercentFreeSource(source: string): Promise<string> {
  const tmpDir = os.tmpdir();
  if (exifToolFormatToken.test(tmpDir)) {
    throw new Error(
      'Temporary directory path contains ExifTool format tokens.',
    );
  }
  const rawExt = path.extname(source);
  const safeExt = /^\.[a-z0-9]{1,8}$/i.test(rawExt) ? rawExt : '';
  const staged = path.join(
    tmpDir,
    `exif-src-${randomBytes(8).toString('hex')}${safeExt}`,
  );
  await fs.promises.copyFile(source, staged);
  return staged;
}

export function exifToolMetadata(
  client: ExifToolClient,
  platform: NodeJS.Platform = process.platform,
): MediaMetadataAccess {
  return {
    async read(files, signal) {
      const result = new Map<string, MediaInfo>();
      const mediaFiles: { readonly original: string; readonly safe: string }[] =
        [];
      for (const file of files) {
        const kind = mediaWriteKind(file);
        result.set(file, { writeKind: kind });
        if (isMediaFile(file)) {
          const safe = safeExifToolPath(file);
          if (safe !== undefined) {
            mediaFiles.push({ original: file, safe });
          }
        }
      }
      for (let start = 0; start < mediaFiles.length; start += batchLimit) {
        const slice = mediaFiles.slice(start, start + batchLimit);
        const { output } = await client.run(
          [...readTags, ...slice.map((entry) => entry.safe)],
          { signal },
        );
        const parsed = parseExifToolRecords(
          output,
          slice.map((entry) => entry.original),
          platform,
        );
        for (const [file, info] of parsed) {
          result.set(file, info);
        }
      }
      return result;
    },
    async writeDate(file, date, fallbackOffsetMinutes, signal) {
      const args = exifToolWriteArgs(file, date, fallbackOffsetMinutes);
      const { output, errors } = await client.run(args, {
        signal,
        uninterruptible: true,
      });
      if (
        /\b0 image files updated\b/i.test(output) ||
        /\bError:/i.test(errors)
      ) {
        const detail =
          errors.trim() || output.trim() || 'Could not update media date.';
        throw new Error(detail);
      }
    },
    async copyMetadata(source, target, size, signal) {
      const resolvedSource = path.resolve(source);
      let stagedSource: string | undefined;
      try {
        const effectiveSource = exifToolFormatToken.test(resolvedSource)
          ? (stagedSource = await stagePercentFreeSource(resolvedSource))
          : resolvedSource;
        const args = exifToolCopyMetadataArgs(effectiveSource, target, size);
        const { output, errors } = await client.run(args, {
          signal,
          uninterruptible: true,
        });
        if (
          /\b0 image files updated\b/i.test(output) ||
          /\bError:/i.test(errors)
        ) {
          const detail =
            errors.trim() || output.trim() || 'Could not copy image metadata.';
          throw new Error(detail);
        }
      } finally {
        if (stagedSource !== undefined) {
          await fs.promises
            .rm(stagedSource, { force: true, maxRetries: 5, retryDelay: 100 })
            .catch(() => undefined);
        }
      }
    },
    dispose: () => client.dispose(),
  };
}
