import * as path from 'node:path';
import { hasCode } from '../shared/errors';
import { fs } from './files';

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

export function resolvedSaveFolder(
  configured: string,
  defaultDownloads: () => string,
): string {
  const trimmed = configured.trim();
  return trimmed === '' ? defaultDownloads() : path.resolve(trimmed);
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
  } = {},
): Promise<string> {
  const stem = options.stem ?? timestampStem(options.at);
  const exists = options.exists ?? defaultExists;
  for (let suffix = 1; ; suffix += 1) {
    const name =
      suffix === 1 ? `${stem}.${extension}` : `${stem}-${suffix}.${extension}`;
    const candidate = path.join(folder, name);
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
}
