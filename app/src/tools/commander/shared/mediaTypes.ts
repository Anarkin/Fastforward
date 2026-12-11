import type { DateParts } from './dateParts';

export type MediaWriteKind = 'image' | 'video' | 'readonly' | 'none';

const writableImageExtensions = new Set([
  'jpg',
  'jpeg',
  'jpe',
  'jfif',
  'png',
  'webp',
  'heic',
  'heif',
  'hif',
  'avif',
  'tif',
  'tiff',
  'gif',
  'dng',
  'cr2',
  'cr3',
  'nef',
  'arw',
  'orf',
  'rw2',
  'raf',
  'pef',
  'srw',
]);

const writableVideoExtensions = new Set([
  'mp4',
  'm4v',
  'mov',
  'qt',
  '3gp',
  '3g2',
]);

const readOnlyMediaExtensions = new Set([
  'mkv',
  'mka',
  'mks',
  'webm',
  'avi',
  'mts',
  'm2ts',
  'm2t',
  'mpg',
  'mpeg',
  'wmv',
  'flv',
  'asf',
  'vob',
  'mxf',
  'ogv',
]);

function extensionOfName(name: string): string {
  const slash = Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\'));
  const base = slash === -1 ? name : name.slice(slash + 1);
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot + 1).toLowerCase() : '';
}

export function mediaWriteKind(name: string): MediaWriteKind {
  const ext = extensionOfName(name);
  if (ext === '') {
    return 'none';
  }
  if (writableImageExtensions.has(ext)) {
    return 'image';
  }
  if (writableVideoExtensions.has(ext)) {
    return 'video';
  }
  if (readOnlyMediaExtensions.has(ext)) {
    return 'readonly';
  }
  return 'none';
}

export function isMediaFile(name: string): boolean {
  return mediaWriteKind(name) !== 'none';
}

export interface MediaInfo {
  readonly writeKind: MediaWriteKind;
  readonly date?: DateParts | undefined;
  readonly camera?: string | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly orientation?: number | undefined;
  readonly animated?: boolean | undefined;
}

export interface FileFlags {
  readonly readOnly?: boolean | undefined;
  readonly hidden?: boolean | undefined;
  readonly system?: boolean | undefined;
  readonly archive?: boolean | undefined;
  readonly executable?: boolean | undefined;
}

export const flagActions = ['keep', 'set', 'clear'] as const;

export type FlagAction = (typeof flagActions)[number];

export interface FlagChanges {
  readonly readOnly: FlagAction;
  readonly hidden: FlagAction;
  readonly system: FlagAction;
  readonly archive: FlagAction;
  readonly executable: FlagAction;
}

export const keepAllFlags: FlagChanges = {
  readOnly: 'keep',
  hidden: 'keep',
  system: 'keep',
  archive: 'keep',
  executable: 'keep',
};
