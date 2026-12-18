import { maxImageSize } from '../../../lib/shared/images';
import {
  count,
  filtered,
  flag,
  list,
  oneOf,
  optional,
  record,
  text,
  type Infer,
  type Schema,
} from '../../../lib/shared/schema';
import type { Sentence } from '../../../lib/shared/sentences';
import type { ChangeFileInfo } from './changeFiles';
import type { PixelSize } from './imageHeader';
import { isMediaFile, type MediaInfo } from './mediaTypes';
import { nameProblem } from './names';
import {
  joinRelative,
  keyForPlatform,
  relativeDirOf,
  separatorOf,
  splitStemAndExt,
} from './renamePaths';

export const imageResizeModes = ['fit', 'percent', 'keepSize'] as const;
type ImageResizeMode = (typeof imageResizeModes)[number];

export const imageOutputFormats = ['keep', 'jpeg', 'webp', 'png'] as const;
type ImageOutputFormat = (typeof imageOutputFormats)[number];

export const imageOutputModes = ['overwrite', 'copy'] as const;
type ImageOutputMode = (typeof imageOutputModes)[number];

export type ImageOutputMime =
  'image/jpeg' | 'image/webp' | 'image/png' | 'image/bmp';

export const maxImageCanvasSide = 16_384;
export const maxImageCanvasPixels = 100_000_000;
export const maxImageSuffixLength = 120;
export const maxRecentImageConfigs = 10;

export function bmpOutputTooLarge(width: number, height: number): boolean {
  return 54 + width * height * 4 > maxImageSize;
}

export const imageDimensionBounds = [1, maxImageCanvasSide] as const;
export const imagePercentBounds = [1, 400] as const;
export const imageQualityBounds = [1, 100] as const;

export interface ImageConfig {
  readonly mode: ImageResizeMode;
  readonly width: number | undefined;
  readonly height: number | undefined;
  readonly percent: number;
  readonly dontEnlarge: boolean;
  readonly ignoreOrientation: boolean;
  readonly format: ImageOutputFormat;
  readonly quality: number;
  readonly outputMode: ImageOutputMode;
  readonly suffix: string;
  readonly keepMetadata: boolean;
  readonly keepDates: boolean;
}

export interface ImagePreset extends ImageConfig {
  readonly name: string;
}

export const defaultImageConfig: ImageConfig = {
  mode: 'fit',
  width: 4032,
  height: 4032,
  percent: 50,
  dontEnlarge: true,
  ignoreOrientation: true,
  format: 'keep',
  quality: 85,
  outputMode: 'overwrite',
  suffix: '-resized',
  keepMetadata: true,
  keepDates: true,
};

const dimensionSchema = count({
  integer: true,
  min: imageDimensionBounds[0],
  max: imageDimensionBounds[1],
});

const percentSchema = count({
  integer: true,
  min: imagePercentBounds[0],
  max: imagePercentBounds[1],
});

const qualitySchema = count({
  integer: true,
  min: imageQualityBounds[0],
  max: imageQualityBounds[1],
});

const suffixSchema = text({ max: maxImageSuffixLength });

const imageConfigFields = {
  mode: oneOf(imageResizeModes),
  width: optional(dimensionSchema),
  height: optional(dimensionSchema),
  percent: percentSchema,
  dontEnlarge: flag(),
  ignoreOrientation: flag(),
  format: oneOf(imageOutputFormats),
  quality: qualitySchema,
  outputMode: oneOf(imageOutputModes),
  suffix: suffixSchema,
  keepMetadata: flag(),
  keepDates: flag(),
} as const;

const rawImageConfigSchema = record(imageConfigFields, {
  rejectInvalidOptional: true,
});

function toImageConfig(raw: Infer<typeof rawImageConfigSchema>): ImageConfig {
  return {
    mode: raw.mode,
    width: raw.width,
    height: raw.height,
    percent: raw.percent,
    dontEnlarge: raw.dontEnlarge,
    ignoreOrientation: raw.ignoreOrientation,
    format: raw.format,
    quality: raw.quality,
    outputMode: raw.outputMode,
    suffix: raw.suffix,
    keepMetadata: raw.keepMetadata,
    keepDates: raw.keepDates,
  };
}

function encodeImageConfigFields(
  value: ImageConfig,
): Infer<typeof rawImageConfigSchema> {
  return {
    mode: value.mode,
    ...(value.width !== undefined && { width: value.width }),
    ...(value.height !== undefined && { height: value.height }),
    percent: value.percent,
    dontEnlarge: value.dontEnlarge,
    ignoreOrientation: value.ignoreOrientation,
    format: value.format,
    quality: value.quality,
    outputMode: value.outputMode,
    suffix: value.suffix,
    keepMetadata: value.keepMetadata,
    keepDates: value.keepDates,
  };
}

const hasFitSize = (value: {
  readonly mode: ImageResizeMode;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
}): boolean =>
  value.mode !== 'fit' ||
  value.width !== undefined ||
  value.height !== undefined;

export const imageConfigSchema: Schema<ImageConfig> = {
  decode: (value) => {
    const raw = rawImageConfigSchema.decode(value);
    return raw === undefined || !hasFitSize(raw)
      ? undefined
      : toImageConfig(raw);
  },
  encode: (value) =>
    rawImageConfigSchema.encode(encodeImageConfigFields(value)),
};

export const maxPresetName = 120;

const nonBlankPresetName = filtered(
  text({ max: maxPresetName }),
  (value) => value.trim().length > 0,
);

const rawImagePresetSchema = record(
  { name: nonBlankPresetName, ...imageConfigFields },
  { rejectInvalidOptional: true },
);

export const imagePresetSchema: Schema<ImagePreset> = {
  decode: (value) => {
    const raw = rawImagePresetSchema.decode(value);
    return raw === undefined || !hasFitSize(raw)
      ? undefined
      : { name: raw.name, ...toImageConfig(raw) };
  },
  encode: (value) =>
    rawImagePresetSchema.encode({
      name: value.name,
      ...encodeImageConfigFields(value),
    }),
};

export const storedImagePresetSchema = record(
  {
    name: nonBlankPresetName,
    mode: optional(oneOf(imageResizeModes)),
    width: optional(dimensionSchema),
    height: optional(dimensionSchema),
    percent: optional(percentSchema),
    dontEnlarge: optional(flag()),
    ignoreOrientation: optional(flag()),
    format: optional(oneOf(imageOutputFormats)),
    quality: optional(qualitySchema),
    outputMode: optional(oneOf(imageOutputModes)),
    suffix: optional(suffixSchema),
    keepMetadata: optional(flag()),
    keepDates: optional(flag()),
  },
  { strict: true },
);

export function normalizeImagePreset(
  raw: Infer<typeof storedImagePresetSchema>,
): ImagePreset {
  const mode = raw.mode ?? defaultImageConfig.mode;
  const hasWidth = Object.hasOwn(raw, 'width');
  const hasHeight = Object.hasOwn(raw, 'height');
  const width = hasWidth || hasHeight ? raw.width : defaultImageConfig.width;
  const height = hasWidth || hasHeight ? raw.height : defaultImageConfig.height;
  return {
    name: raw.name.trim(),
    mode,
    width,
    height,
    percent: raw.percent ?? defaultImageConfig.percent,
    dontEnlarge: raw.dontEnlarge ?? defaultImageConfig.dontEnlarge,
    ignoreOrientation:
      raw.ignoreOrientation ?? defaultImageConfig.ignoreOrientation,
    format: raw.format ?? defaultImageConfig.format,
    quality: raw.quality ?? defaultImageConfig.quality,
    outputMode: raw.outputMode ?? defaultImageConfig.outputMode,
    suffix: raw.suffix ?? defaultImageConfig.suffix,
    keepMetadata: raw.keepMetadata ?? defaultImageConfig.keepMetadata,
    keepDates: raw.keepDates ?? defaultImageConfig.keepDates,
  };
}

export const imagePresetListSchema = list(storedImagePresetSchema, {
  whole: true,
});

export function configOfImagePreset(preset: ImagePreset): ImageConfig {
  return {
    mode: preset.mode,
    width: preset.width,
    height: preset.height,
    percent: preset.percent,
    dontEnlarge: preset.dontEnlarge,
    ignoreOrientation: preset.ignoreOrientation,
    format: preset.format,
    quality: preset.quality,
    outputMode: preset.outputMode,
    suffix: preset.suffix,
    keepMetadata: preset.keepMetadata,
    keepDates: preset.keepDates,
  };
}

export function sameImageConfig(one: ImageConfig, other: ImageConfig): boolean {
  if (
    one.mode !== other.mode ||
    one.format !== other.format ||
    one.outputMode !== other.outputMode ||
    one.keepMetadata !== other.keepMetadata ||
    one.keepDates !== other.keepDates
  ) {
    return false;
  }
  if (one.mode === 'fit') {
    if (
      one.width !== other.width ||
      one.height !== other.height ||
      one.dontEnlarge !== other.dontEnlarge ||
      one.ignoreOrientation !== other.ignoreOrientation
    ) {
      return false;
    }
  } else if (one.mode === 'percent' && one.percent !== other.percent) {
    return false;
  }
  if (one.format !== 'png' && one.quality !== other.quality) {
    return false;
  }
  if (one.outputMode === 'copy' && one.suffix !== other.suffix) {
    return false;
  }
  return true;
}

interface SourceFormatSpec {
  readonly sourceMime: string;
  readonly keepMime: ImageOutputMime;
  readonly keepExtension: boolean;
}

const readableFormats: ReadonlyMap<string, SourceFormatSpec> = new Map([
  [
    'jpg',
    { sourceMime: 'image/jpeg', keepMime: 'image/jpeg', keepExtension: true },
  ],
  [
    'jpeg',
    { sourceMime: 'image/jpeg', keepMime: 'image/jpeg', keepExtension: true },
  ],
  [
    'jpe',
    { sourceMime: 'image/jpeg', keepMime: 'image/jpeg', keepExtension: true },
  ],
  [
    'jfif',
    { sourceMime: 'image/jpeg', keepMime: 'image/jpeg', keepExtension: true },
  ],
  [
    'png',
    { sourceMime: 'image/png', keepMime: 'image/png', keepExtension: true },
  ],
  [
    'webp',
    { sourceMime: 'image/webp', keepMime: 'image/webp', keepExtension: true },
  ],
  [
    'bmp',
    { sourceMime: 'image/bmp', keepMime: 'image/bmp', keepExtension: true },
  ],
  [
    'gif',
    { sourceMime: 'image/gif', keepMime: 'image/jpeg', keepExtension: false },
  ],
  [
    'avif',
    { sourceMime: 'image/avif', keepMime: 'image/jpeg', keepExtension: false },
  ],
]);

export function sourceImageSpecOf(name: string): SourceFormatSpec | undefined {
  const { ext } = splitStemAndExt(name, false);
  return ext === '' ? undefined : readableFormats.get(ext.toLowerCase());
}

export function isResizableImageFile(name: string): boolean {
  return sourceImageSpecOf(name) !== undefined;
}

function isLossyImageMime(mime: ImageOutputMime): boolean {
  return mime === 'image/jpeg' || mime === 'image/webp';
}

export function exifWritableOutputMime(mime: ImageOutputMime): boolean {
  return mime === 'image/jpeg' || mime === 'image/png' || mime === 'image/webp';
}

export function visualDimensionsOf(
  media: MediaInfo | undefined,
): PixelSize | undefined {
  if (
    media === undefined ||
    media.width === undefined ||
    media.height === undefined ||
    !Number.isFinite(media.width) ||
    !Number.isFinite(media.height) ||
    media.width <= 0 ||
    media.height <= 0
  ) {
    return undefined;
  }
  const width = Math.trunc(media.width);
  const height = Math.trunc(media.height);
  const rotated =
    media.orientation !== undefined &&
    media.orientation >= 5 &&
    media.orientation <= 8;
  return rotated ? { width: height, height: width } : { width, height };
}

function fitsCanvasLimits(width: number, height: number): boolean {
  return (
    Number.isInteger(width) &&
    Number.isInteger(height) &&
    width >= 1 &&
    height >= 1 &&
    width <= maxImageCanvasSide &&
    height <= maxImageCanvasSide &&
    width * height <= maxImageCanvasPixels
  );
}

export function computeTargetDimensions(
  srcWidth: number,
  srcHeight: number,
  config: ImageConfig,
): PixelSize | undefined {
  if (
    !Number.isFinite(srcWidth) ||
    !Number.isFinite(srcHeight) ||
    srcWidth < 1 ||
    srcHeight < 1
  ) {
    return undefined;
  }
  const sourceW = Math.trunc(srcWidth);
  const sourceH = Math.trunc(srcHeight);
  if (config.mode === 'keepSize') {
    return fitsCanvasLimits(sourceW, sourceH)
      ? { width: sourceW, height: sourceH }
      : undefined;
  }
  if (config.mode === 'percent') {
    if (
      !Number.isFinite(config.percent) ||
      config.percent < imagePercentBounds[0] ||
      config.percent > imagePercentBounds[1]
    ) {
      return undefined;
    }
    const width = Math.max(1, Math.round((sourceW * config.percent) / 100));
    const height = Math.max(1, Math.round((sourceH * config.percent) / 100));
    return fitsCanvasLimits(width, height) ? { width, height } : undefined;
  }

  let boxW =
    config.width !== undefined &&
    Number.isFinite(config.width) &&
    config.width >= 1
      ? Math.trunc(config.width)
      : undefined;
  let boxH =
    config.height !== undefined &&
    Number.isFinite(config.height) &&
    config.height >= 1
      ? Math.trunc(config.height)
      : undefined;
  if (boxW === undefined && boxH === undefined) {
    return undefined;
  }
  if (
    config.ignoreOrientation &&
    boxW !== undefined &&
    boxH !== undefined &&
    boxW !== boxH
  ) {
    const sourcePortrait = sourceH > sourceW;
    const boxPortrait = boxH > boxW;
    if (sourcePortrait !== boxPortrait) {
      const swapped = boxW;
      boxW = boxH;
      boxH = swapped;
    }
  }
  const scaleW = boxW === undefined ? Infinity : boxW / sourceW;
  const scaleH = boxH === undefined ? Infinity : boxH / sourceH;
  const rawScale = Math.min(scaleW, scaleH);
  const scale = config.dontEnlarge ? Math.min(1, rawScale) : rawScale;
  if (!Number.isFinite(scale) || scale <= 0) {
    return undefined;
  }
  if (scale === 1) {
    return fitsCanvasLimits(sourceW, sourceH)
      ? { width: sourceW, height: sourceH }
      : undefined;
  }
  let width = Math.max(1, Math.round(sourceW * scale));
  let height = Math.max(1, Math.round(sourceH * scale));
  if (boxW !== undefined && width > boxW) {
    width = boxW;
  }
  if (boxH !== undefined && height > boxH) {
    height = boxH;
  }
  return fitsCanvasLimits(width, height) ? { width, height } : undefined;
}

function targetMimeAndDotExt(
  spec: SourceFormatSpec,
  originalDotExt: string,
  format: ImageOutputFormat,
): { readonly mime: ImageOutputMime; readonly dotExt: string } {
  if (format === 'jpeg') {
    return {
      mime: 'image/jpeg',
      dotExt: spec.sourceMime === 'image/jpeg' ? originalDotExt : '.jpg',
    };
  }
  if (format === 'webp') {
    return {
      mime: 'image/webp',
      dotExt: spec.sourceMime === 'image/webp' ? originalDotExt : '.webp',
    };
  }
  if (format === 'png') {
    return {
      mime: 'image/png',
      dotExt: spec.sourceMime === 'image/png' ? originalDotExt : '.png',
    };
  }
  return {
    mime: spec.keepMime,
    dotExt: spec.keepExtension ? originalDotExt : '.jpg',
  };
}

type ImagePlanStatus =
  | 'process'
  | 'reencode'
  | 'unchanged'
  | 'loading'
  | 'folder'
  | 'symlink'
  | 'unsupported'
  | 'animated'
  | 'tooLarge'
  | 'invalidSize'
  | 'invalidSuffix'
  | 'duplicate'
  | 'exists';

export interface ImagePlanItem {
  readonly relative: string;
  readonly sourceSize: PixelSize | undefined;
  readonly sourceOrientation?: number | undefined;
  readonly targetSize: PixelSize | undefined;
  readonly targetRelative: string;
  readonly targetName: string;
  readonly targetMime: ImageOutputMime | undefined;
  readonly quality: number | undefined;
  readonly samePath: boolean;
  readonly status: ImagePlanStatus;
  readonly problem?: Sentence | undefined;
}

export interface ImagePlan {
  readonly items: readonly ImagePlanItem[];
  readonly processCount: number;
  readonly skippedCount: number;
  readonly errorCount: number;
  readonly loadingCount: number;
}

export function isActionableImagePlanItem(item: ImagePlanItem): boolean {
  return (
    (item.status === 'process' || item.status === 'reencode') &&
    item.targetSize !== undefined &&
    item.targetMime !== undefined
  );
}

function isImagePlanError(status: ImagePlanStatus): boolean {
  return (
    status === 'invalidSize' ||
    status === 'invalidSuffix' ||
    status === 'duplicate' ||
    status === 'exists'
  );
}

function normalizedRelativeKey(
  relative: string,
  platform: string | undefined,
): string {
  const unified =
    platform === 'win32' ? relative.replaceAll('\\', '/') : relative;
  return keyForPlatform(unified, platform);
}

export function planImageChanges(
  files: readonly ChangeFileInfo[],
  config: ImageConfig,
  platform: string | undefined,
  mediaLoading: boolean,
  existingRelatives?: ReadonlySet<string>,
): ImagePlan {
  const existingKeys = new Set<string>();
  if (existingRelatives !== undefined) {
    for (const existing of existingRelatives) {
      existingKeys.add(normalizedRelativeKey(existing, platform));
    }
  }
  for (const file of files) {
    existingKeys.add(normalizedRelativeKey(file.relative, platform));
  }

  const draft: ImagePlanItem[] = files.map((file): ImagePlanItem => {
    const base = {
      relative: file.relative,
      sourceSize: visualDimensionsOf(file.media),
      ...(file.media?.orientation !== undefined && {
        sourceOrientation: file.media.orientation,
      }),
      targetSize: undefined,
      targetRelative: file.relative,
      targetName: file.name,
      targetMime: undefined,
      quality: undefined,
      samePath: true,
    };
    if (file.folder) {
      return { ...base, status: 'folder' };
    }
    if (file.symlink === true) {
      return { ...base, status: 'symlink' };
    }
    const spec = sourceImageSpecOf(file.name);
    if (spec === undefined) {
      return { ...base, status: 'unsupported' };
    }
    if (file.size !== undefined && file.size > maxImageSize) {
      return { ...base, status: 'tooLarge' };
    }
    if (file.media?.animated === true) {
      return { ...base, status: 'animated' };
    }
    if (
      mediaLoading &&
      (base.sourceSize === undefined || isMediaFile(file.name))
    ) {
      return { ...base, status: 'loading' };
    }
    if (base.sourceSize === undefined) {
      return { ...base, status: 'unsupported' };
    }
    const targetSize = computeTargetDimensions(
      base.sourceSize.width,
      base.sourceSize.height,
      config,
    );
    if (targetSize === undefined) {
      return { ...base, status: 'invalidSize' };
    }

    const { stem, dotExt } = splitStemAndExt(file.name, false);
    const output = targetMimeAndDotExt(spec, dotExt, config.format);
    if (
      output.mime === 'image/bmp' &&
      bmpOutputTooLarge(targetSize.width, targetSize.height)
    ) {
      return { ...base, status: 'invalidSize' };
    }
    const quality = isLossyImageMime(output.mime) ? config.quality : undefined;
    if (
      config.outputMode === 'copy' &&
      (config.suffix === '' || config.suffix.length > maxImageSuffixLength)
    ) {
      return {
        ...base,
        targetSize,
        targetMime: output.mime,
        quality,
        status: 'invalidSuffix',
      };
    }

    const targetName =
      config.outputMode === 'copy'
        ? `${stem}${config.suffix}${output.dotExt}`
        : `${stem}${output.dotExt}`;
    const problem = nameProblem(targetName, platform);
    if (problem !== undefined) {
      return {
        ...base,
        targetSize,
        targetName,
        targetMime: output.mime,
        quality,
        status: 'invalidSuffix',
        problem,
      };
    }

    const dir = relativeDirOf(file.relative, platform);
    const targetRelative = joinRelative(
      dir,
      targetName,
      separatorOf(file.relative, platform),
    );
    const sourceKey = normalizedRelativeKey(file.relative, platform);
    const targetKey = normalizedRelativeKey(targetRelative, platform);
    const samePath = sourceKey === targetKey;
    const sameDimensions =
      targetSize.width === base.sourceSize.width &&
      targetSize.height === base.sourceSize.height;
    const sameFormat = output.mime === spec.sourceMime;

    if (
      sameDimensions &&
      sameFormat &&
      samePath &&
      !isLossyImageMime(output.mime)
    ) {
      return {
        ...base,
        targetSize,
        targetRelative,
        targetName,
        targetMime: output.mime,
        quality,
        samePath,
        status: 'unchanged',
      };
    }

    return {
      ...base,
      targetSize,
      targetRelative,
      targetName,
      targetMime: output.mime,
      quality,
      samePath,
      status: sameDimensions && sameFormat && samePath ? 'reencode' : 'process',
    };
  });

  const targetCounts = new Map<string, number>();
  for (const item of draft) {
    if (!isActionableImagePlanItem(item)) {
      continue;
    }
    const key = normalizedRelativeKey(item.targetRelative, platform);
    targetCounts.set(key, (targetCounts.get(key) ?? 0) + 1);
  }

  const items = draft.map((item): ImagePlanItem => {
    if (!isActionableImagePlanItem(item)) {
      return item;
    }
    const targetKey = normalizedRelativeKey(item.targetRelative, platform);
    if ((targetCounts.get(targetKey) ?? 0) > 1) {
      return { ...item, status: 'duplicate' };
    }
    if (!item.samePath && existingKeys.has(targetKey)) {
      return { ...item, status: 'exists' };
    }
    return item;
  });

  let processCount = 0;
  let skippedCount = 0;
  let errorCount = 0;
  let loadingCount = 0;
  for (const item of items) {
    if (isActionableImagePlanItem(item)) {
      processCount++;
    } else if (item.status === 'loading') {
      loadingCount++;
    } else if (isImagePlanError(item.status)) {
      errorCount++;
    } else {
      skippedCount++;
    }
  }
  return { items, processCount, skippedCount, errorCount, loadingCount };
}

export const changeImageRoute = '/commander-change-image';

export function changeImageUrl(tab: string, token: string): string {
  return `${changeImageRoute}?${new URLSearchParams({ tab, token }).toString()}`;
}

export function changeImageRequestOf(
  url: URL,
): { readonly tab: string; readonly token: string } | undefined {
  if (url.pathname !== changeImageRoute) {
    return undefined;
  }
  const tab = url.searchParams.get('tab') ?? '';
  const token = url.searchParams.get('token') ?? '';
  return tab !== '' && token !== '' ? { tab, token } : undefined;
}
