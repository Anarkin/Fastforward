import * as os from 'node:os';
import * as path from 'node:path';
import { hasCode } from '../shared/errors';
import { maxLookedPathLength } from '../shared/partLooks';
import type { Sentence } from '../shared/sentences';
import { strings } from '../shared/strings';
import { fs } from './files';
import { isAllowedPath, isLocalShare } from './paths';
import { reasonOf } from './reasons';

function padded(value: number): string {
  return String(value).padStart(2, '0');
}

export function timestampStem(at: Date = new Date()): string {
  const year = at.getFullYear();
  const month = padded(at.getMonth() + 1);
  const day = padded(at.getDate());
  const hours = padded(at.getHours());
  const minutes = padded(at.getMinutes());
  const seconds = padded(at.getSeconds());
  return `${year}-${month}-${day}--${hours}-${minutes}-${seconds}`;
}

export function timestampFileName(
  extension: string,
  at: Date = new Date(),
): string {
  return `${timestampStem(at)}.${extension}`;
}

const windowsHomePrefix = /^~(?=$|[\\/])/;

const posixHomePrefix = /^~(?=$|\/)/;

const homePrefix = () =>
  process.platform === 'win32' ? windowsHomePrefix : posixHomePrefix;

const driveAlone = /^[a-z]:$/i;

const isDrive = (folder: string) =>
  process.platform === 'win32' && driveAlone.test(folder);

const doubleSlashPrefix = /^[\\/]{2}/;

export function isFullFolder(configured: string): boolean {
  const trimmed = configured.trim();
  if (trimmed === '') {
    return true;
  }
  if (trimmed.includes('\0') || trimmed.length > maxLookedPathLength) {
    return false;
  }
  if (homePrefix().test(trimmed) || isDrive(trimmed)) {
    return true;
  }
  if (doubleSlashPrefix.test(trimmed)) {
    return isAllowedPath(trimmed, isLocalShare);
  }
  return (
    path.isAbsolute(trimmed) &&
    isAllowedPath(path.resolve(trimmed), isLocalShare)
  );
}

export function resolvedSaveFolder(
  configured: string,
  defaultDownloads: () => string,
  home: () => string = os.homedir,
): string {
  const trimmed = configured.trim();
  if (trimmed === '' || !isFullFolder(trimmed)) {
    return defaultDownloads();
  }
  const resolved = path.resolve(
    isDrive(trimmed)
      ? `${trimmed}\\`
      : trimmed.replace(homePrefix(), () => home()),
  );
  return isAllowedPath(resolved, isLocalShare) ? resolved : defaultDownloads();
}

async function defaultExists(candidate: string): Promise<boolean> {
  try {
    await fs.promises.lstat(candidate);
    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return false;
    }
    throw error;
  }
}

export async function nextSavePath(
  folder: string,
  extension: string,
  options: {
    readonly stem?: string;
    readonly at?: Date;
    readonly exists?: (candidate: string) => Promise<boolean>;
    readonly taken?: (candidate: string) => boolean;
  } = {},
): Promise<string> {
  const stem = options.stem ?? timestampStem(options.at);
  const exists = options.exists ?? defaultExists;
  for (let suffix = 1; ; suffix += 1) {
    const name =
      suffix === 1 ? `${stem}.${extension}` : `${stem}-${suffix}.${extension}`;
    const candidate = path.join(folder, name);
    if (options.taken?.(candidate) !== true && !(await exists(candidate))) {
      return candidate;
    }
  }
}

export interface SaveFolderAccess {
  readonly saveFolder: () => string;
  readonly ensureFolder?: (folder: string) => Promise<void>;
  readonly exists?: (candidate: string) => Promise<boolean>;
  readonly now?: () => Date;
}

export async function madeFolder(folder: string): Promise<void> {
  try {
    await fs.promises.mkdir(folder, { recursive: true });
  } catch (error) {
    const there = await fs.promises.stat(folder).catch(() => undefined);
    if (there?.isDirectory() !== true) {
      throw error;
    }
  }
}

export async function freshSaveFile(
  access: SaveFolderAccess,
  extension: string,
  taken: (candidate: string) => boolean,
): Promise<{ readonly file: string } | { readonly refusal: Sentence }> {
  const folder = access.saveFolder();
  const exists = access.exists ?? defaultExists;
  try {
    await (access.ensureFolder ?? madeFolder)(folder);
    const file = await nextSavePath(folder, extension, {
      ...(access.now !== undefined && { at: access.now() }),
      exists: async (candidate) =>
        taken(candidate) || (await exists(candidate)),
    });
    return { file };
  } catch (error) {
    return {
      refusal: strings.commander.makeFolderFailed(folder, reasonOf(error)),
    };
  }
}
