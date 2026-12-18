import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import { hasCode } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BigIntStats } from '../../../lib/main/files';
import { folderKey } from '../shared/paths';
import type { ClashSide } from '../shared/transfers';
import { unlinked } from './deletion';
import { fileIdOf } from './fileIds';
import { renameUnlessTaken } from './renaming';

export const ownerWrites = 0o200;

export const partRetries = 5;

export const ignored = () => undefined;

export async function statsOf(file: string): Promise<BigIntStats | undefined> {
  try {
    return await fs.promises.lstat(file, { bigint: true });
  } catch {
    return undefined;
  }
}

export async function targetStatsOf(
  file: string,
): Promise<BigIntStats | undefined> {
  try {
    return await fs.promises.lstat(file, { bigint: true });
  } catch (error) {
    if (hasCode(error, 'ENOENT', 'ENOTDIR')) {
      return undefined;
    }
    throw error;
  }
}

export const unchanged = (was: BigIntStats, now: BigIntStats): boolean =>
  was.ino === now.ino &&
  was.dev === now.dev &&
  was.size === now.size &&
  was.mtimeNs === now.mtimeNs;

async function canonicalEntryPath(file: string): Promise<string> {
  const resolved = path.resolve(file);
  const parent = path.dirname(resolved);
  const base = path.basename(resolved);
  const realParent =
    parent === resolved
      ? resolved
      : await fs.promises.realpath(parent).catch(() => parent);
  const full = parent === resolved ? realParent : path.join(realParent, base);
  return folderKey(full, process.platform);
}

export async function identityOf(file: string): Promise<string | undefined> {
  try {
    const stats = await fs.promises.lstat(file, { bigint: true });
    return fileIdOf(stats) ?? `path:${await canonicalEntryPath(file)}`;
  } catch {
    return undefined;
  }
}

export async function sameItem(
  source: string,
  target: string,
): Promise<boolean> {
  const [from, to] = await Promise.all([
    identityOf(source),
    identityOf(target),
  ]);
  return from !== undefined && from === to;
}

export function partOf(target: string): string {
  return path.join(
    path.dirname(target),
    `.${randomBytes(8).toString('hex')}.part`,
  );
}

async function freePartOf(target: string): Promise<string> {
  for (;;) {
    const candidate = partOf(target);
    if ((await targetStatsOf(candidate)) === undefined) {
      return candidate;
    }
  }
}

export async function replaceTarget(
  from: string,
  target: string,
  rename: (from: string, to: string) => Promise<void>,
): Promise<void> {
  try {
    await rename(from, target);
    return;
  } catch (error) {
    if (
      process.platform !== 'win32' ||
      !hasCode(error, 'EPERM', 'EACCES', 'EISDIR')
    ) {
      throw error;
    }
    const [sourceStats, existing] = await Promise.all([
      statsOf(from),
      statsOf(target),
    ]);
    if (
      existing === undefined ||
      existing.isDirectory() ||
      (!existing.isSymbolicLink() && !sourceStats?.isSymbolicLink())
    ) {
      throw error;
    }
    const backup = await freePartOf(target);
    try {
      await renameUnlessTaken(target, backup);
    } catch {
      throw error;
    }
    try {
      await rename(from, target);
    } catch (replaceError) {
      await renameUnlessTaken(backup, target).catch(ignored);
      throw replaceError;
    }
    await unlinked(backup).catch(ignored);
  }
}

export function sideOf(stats: BigIntStats): ClashSide {
  return {
    size: stats.isDirectory() ? undefined : Number(stats.size),
    modified: Number(stats.mtimeMs),
    ...((Number(stats.mode) & ownerWrites) === 0 && { readOnly: true }),
  };
}

export async function freeName(file: string, folder: boolean): Promise<string> {
  const { dir, base, name, ext } = path.parse(file);
  for (let number = 2; ; number++) {
    const candidate = path.join(
      dir,
      folder ? `${base} (${number})` : `${name} (${number})${ext}`,
    );
    if ((await targetStatsOf(candidate)) === undefined) {
      return candidate;
    }
  }
}

export async function lockedAgain(
  target: string,
  was: BigIntStats,
): Promise<void> {
  if (was.ino === 0n) {
    return;
  }
  const now = await statsOf(target);
  if (now !== undefined && now.ino === was.ino && now.dev === was.dev) {
    await fs.promises.chmod(target, Number(was.mode)).catch(ignored);
  }
}
