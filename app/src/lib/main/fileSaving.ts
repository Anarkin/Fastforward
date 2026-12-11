import { codeOf, hasCode } from '../shared/errors';
import { randomBytes } from 'node:crypto';
import { fs } from './files';
import type { FileHandle, Stats } from './files';
import * as path from 'node:path';

export const heldRetries = [10, 20, 40, 80, 160, 320, 640];

export type ReplaceFile = (
  replaced: string,
  replacement: string,
) => Promise<boolean>;

export interface Saving {
  readonly replaceFile?: ReplaceFile;
  readonly beforeCommit?: (target: string) => Promise<void>;
  readonly overwriteReadOnly?: boolean;
  readonly freeBytes?: (folder: string) => Promise<number>;
  readonly heldRetries?: readonly number[];
}

export function isHeld(error: unknown): boolean {
  return hasCode(error, 'EBUSY', 'EPERM', 'EACCES');
}

async function renamed(
  from: string,
  to: string,
  { heldRetries: retries = [] }: Saving,
): Promise<void> {
  for (const delay of retries) {
    try {
      await fs.promises.rename(from, to);
      return;
    } catch (error) {
      if (!isHeld(error)) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  await fs.promises.rename(from, to);
}

export type Saved = 'replaced' | 'inPlace' | 'created';

export class ReadOnlyFile extends Error {}

export class NoRoomToSave extends Error {}

export class NotPutBack extends Error {}

export class KeptBeside extends Error {
  constructor(
    readonly beside: string,
    cause: unknown,
  ) {
    super(beside, { cause });
  }
}

const refusesFiles = (error: unknown) =>
  hasCode(error, 'EACCES', 'EPERM', 'EROFS');

async function linkedTarget(file: string): Promise<string> {
  try {
    return await fs.promises.realpath(file);
  } catch (error) {
    if (!hasCode(error, 'ENOENT')) {
      throw error;
    }
    const link = await fs.promises.readlink(file).catch(() => undefined);
    return link === undefined
      ? file
      : linkedTarget(path.resolve(path.dirname(file), link));
  }
}

async function statOf(file: string): Promise<Stats | undefined> {
  try {
    return await fs.promises.stat(file);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return undefined;
    }
    throw error;
  }
}

async function writable(file: string): Promise<boolean> {
  try {
    await fs.promises.access(file, fs.constants.W_OK);
    return true;
  } catch {
    return false;
  }
}

const ownedByAnother = (stat: Stats) => {
  const user = process.getuid?.();
  return user !== undefined && user !== 0 && stat.uid !== user;
};

async function writeAll(handle: FileHandle, bytes: Uint8Array) {
  for (let at = 0; at < bytes.length;) {
    const { bytesWritten } = await handle.write(
      bytes,
      at,
      bytes.length - at,
      at,
    );
    if (bytesWritten === 0) {
      throw new Error(`Could not write ${bytes.length - at} remaining bytes`);
    }
    at += bytesWritten;
  }
}

export const longestName = 255;

function savingName(target: string, short = false): string {
  const tag = `.saving-${randomBytes(6).toString('hex')}`;
  if (short) {
    return path.join(path.dirname(target), tag);
  }
  const named = `.${path.basename(target)}${tag}`;
  return path.join(
    path.dirname(target),
    Buffer.byteLength(named, 'utf8') <= longestName ? named : tag,
  );
}

async function writtenBeside(
  target: string,
  bytes: Uint8Array,
  stat?: Stats,
): Promise<string | undefined> {
  let short = false;
  for (let tries = 0; ; tries++) {
    const beside = savingName(target, short);
    let handle: FileHandle;
    try {
      handle =
        stat === undefined
          ? await fs.promises.open(beside, 'wx')
          : await fs.promises.open(beside, 'wx', 0o600);
    } catch (error) {
      if (codeOf(error) === 'EEXIST' && tries < 3) {
        continue;
      }
      if (codeOf(error) === 'ENAMETOOLONG' && !short) {
        short = true;
        continue;
      }
      if (refusesFiles(error)) {
        return undefined;
      }
      throw error;
    }
    let open = true;
    try {
      await writeAll(handle, bytes);
      if (stat !== undefined && process.platform !== 'win32') {
        const made = await handle.stat();
        if (made.uid !== stat.uid || made.gid !== stat.gid) {
          try {
            await handle.chown(stat.uid, stat.gid);
          } catch (error) {
            if (hasCode(error, 'EPERM', 'EACCES')) {
              open = false;
              await handle.close().catch(() => undefined);
              await fs.promises
                .rm(beside, { force: true })
                .catch(() => undefined);
              return undefined;
            }
            throw error;
          }
        }
        await handle.chmod(stat.mode & 0o7777);
      }
      await handle.sync();
      open = false;
      await handle.close();
    } catch (error) {
      if (open) {
        await handle.close().catch(() => undefined);
      }
      await fs.promises.rm(beside, { force: true }).catch(() => undefined);
      throw error;
    }
    return beside;
  }
}

async function freeBytesOf(folder: string): Promise<number> {
  const { bavail, bsize } = await fs.promises.statfs(folder);
  return bavail * bsize;
}

async function writtenInPlace(
  target: string,
  stat: Stats,
  bytes: Uint8Array,
  saving: Saving,
  beside?: string,
): Promise<Saved> {
  const more = bytes.length - stat.size;
  if (
    more > 0 &&
    (await (saving.freeBytes ?? freeBytesOf)(path.dirname(target))) < more
  ) {
    throw new NoRoomToSave(target);
  }
  const handle = await fs.promises.open(target, 'r+');
  let failed = false;
  try {
    await writeAll(handle, bytes);
    await handle.truncate(bytes.length);
    await handle.sync();
  } catch (error) {
    failed = true;
    throw beside === undefined ? error : new KeptBeside(beside, error);
  } finally {
    if (failed) {
      await handle.close().catch(() => undefined);
    } else {
      await handle.close();
    }
  }
  return 'inPlace';
}

async function stillThere(file: string): Promise<boolean> {
  try {
    await fs.promises.stat(file);
    return true;
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      return false;
    }
    throw error;
  }
}

async function inPlaceOfMoved(
  target: string,
  beside: string,
  saving: Saving,
): Promise<Saved> {
  try {
    await renamed(beside, target, saving);
  } catch (error) {
    throw new KeptBeside(beside, error);
  }
  return 'replaced';
}

async function replaced(
  target: string,
  stat: Stats,
  bytes: Uint8Array,
  saving: Saving,
): Promise<Saved> {
  if (stat.nlink > 1 || ownedByAnother(stat)) {
    await saving.beforeCommit?.(target);
    return writtenInPlace(target, stat, bytes, saving);
  }
  const beside = await writtenBeside(target, bytes, stat);
  if (beside === undefined) {
    await saving.beforeCommit?.(target);
    return writtenInPlace(target, stat, bytes, saving);
  }
  try {
    await saving.beforeCommit?.(target);
    if (saving.replaceFile !== undefined) {
      if (await saving.replaceFile(target, beside)) {
        return 'replaced';
      }
      if (!(await stillThere(target))) {
        return await inPlaceOfMoved(target, beside, saving);
      }
      await saving.beforeCommit?.(target);
      const current = await statOf(target);
      if (current === undefined) {
        return await inPlaceOfMoved(target, beside, saving);
      }
      const saved = await writtenInPlace(
        target,
        current,
        bytes,
        saving,
        beside,
      );
      await fs.promises.rm(beside, { force: true }).catch(() => undefined);
      return saved;
    }
    await renamed(beside, target, saving);
    return 'replaced';
  } catch (error) {
    if (!(error instanceof KeptBeside)) {
      await fs.promises.rm(beside, { force: true }).catch(() => undefined);
    }
    throw error;
  }
}

async function created(
  target: string,
  bytes: Uint8Array,
  saving: Saving,
): Promise<Saved> {
  const beside = await writtenBeside(target, bytes);
  if (beside === undefined) {
    await saving.beforeCommit?.(target);
    await fs.promises.writeFile(target, bytes, { flag: 'wx' });
    return 'created';
  }
  try {
    await saving.beforeCommit?.(target);
    await renamed(beside, target, saving);
  } catch (error) {
    await fs.promises.rm(beside, { force: true }).catch(() => undefined);
    throw error;
  }
  return 'created';
}

export async function saveFile(
  file: string,
  bytes: Uint8Array,
  saving: Saving = {},
): Promise<Saved> {
  const target = await linkedTarget(file);
  const stat = await statOf(target);
  if (stat === undefined) {
    return created(target, bytes, saving);
  }
  const readOnly = !(await writable(target));
  if (readOnly && !saving.overwriteReadOnly) {
    throw new ReadOnlyFile(target);
  }
  if (!readOnly) {
    return replaced(target, stat, bytes, saving);
  }
  await fs.promises.chmod(target, (stat.mode | 0o200) & 0o7777);
  let saved: Saved;
  try {
    saved = await replaced(target, stat, bytes, saving);
  } catch (error) {
    if (!(error instanceof KeptBeside)) {
      await fs.promises
        .chmod(target, stat.mode & 0o7777)
        .catch(() => undefined);
    }
    throw error;
  }
  await fs.promises.chmod(target, stat.mode & 0o7777);
  return saved;
}
