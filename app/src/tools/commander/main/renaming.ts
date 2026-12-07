import { createRequire } from 'node:module';
import * as path from 'node:path';
import type { load } from 'koffi';
import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BigIntStats } from '../../../lib/main/files';
import type { Native } from '../../../lib/main/nativeCalls';
import { unpacked } from '../../../lib/main/unpacked';
import { fileIdOf } from './fileIds';

async function statOf(file: string): Promise<BigIntStats | undefined> {
  try {
    return await fs.promises.lstat(file, { bigint: true });
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

export const sameName = (one: string, other: string): boolean =>
  one.normalize('NFC').toLowerCase() === other.normalize('NFC').toLowerCase();

const taken = (to: string) =>
  Object.assign(new Error(`EEXIST: file already exists, ${to}`), {
    code: 'EEXIST',
  });

interface WindowsMoveApi {
  readonly moveFileEx: Native;
  readonly getLastError: Native;
}

const win32ErrorCodes: ReadonlyMap<number, string> = new Map([
  [2, 'ENOENT'],
  [3, 'ENOENT'],
  [5, 'EPERM'],
  [17, 'EXDEV'],
  [19, 'EPERM'],
  [32, 'EBUSY'],
  [33, 'EBUSY'],
  [80, 'EEXIST'],
  [87, 'EINVAL'],
  [112, 'ENOSPC'],
  [123, 'EINVAL'],
  [145, 'ENOTEMPTY'],
  [161, 'EINVAL'],
  [183, 'EEXIST'],
  [206, 'ENAMETOOLONG'],
  [267, 'ENOTDIR'],
]);

let windowsMove: WindowsMoveApi | undefined;

function windowsMoveApi(): WindowsMoveApi {
  if (windowsMove === undefined) {
    const koffiFile = createRequire(unpacked(__filename)).resolve('koffi');
    const koffi: { readonly load: typeof load } =
      createRequire(koffiFile)(koffiFile);
    const kernel32 = koffi.load('kernel32.dll');
    windowsMove = {
      moveFileEx: kernel32.func(
        'int MoveFileExW(const char16_t *from, const char16_t *to, uint32_t flags)',
      ),
      getLastError: kernel32.func('uint32_t GetLastError()'),
    };
  }
  return windowsMove;
}

function windowsMoveError(errorCode: number, from: string, to: string): Error {
  const code = win32ErrorCodes.get(errorCode) ?? 'EIO';
  return code === 'EEXIST'
    ? taken(to)
    : Object.assign(
        new Error(
          `${code}: MoveFileExW failed (${errorCode}), ${from} -> ${to}`,
        ),
        { code },
      );
}

function movedOnWindows(from: string, to: string): Promise<void> {
  const api = windowsMoveApi();
  return new Promise((resolve, reject) => {
    api.moveFileEx.async(
      path.toNamespacedPath(from),
      path.toNamespacedPath(to),
      0,
      (error: unknown, result: unknown) => {
        if (error) {
          reject(
            error instanceof Error ? error : new Error(JSON.stringify(error)),
          );
          return;
        }
        if (Number(result) !== 0) {
          resolve();
          return;
        }
        reject(windowsMoveError(Number(api.getLastError()), from, to));
      },
    );
  });
}

async function sameItem(
  from: string,
  to: string,
  source: BigIntStats,
  there: BigIntStats,
): Promise<boolean> {
  const fromPath = path.resolve(from);
  const toPath = path.resolve(to);
  if (fromPath === toPath) {
    return true;
  }
  const fromDir = path.dirname(fromPath);
  if (fromDir !== path.dirname(toPath)) {
    return false;
  }
  const targetName = path.basename(toPath);
  if (!sameName(path.basename(fromPath), targetName)) {
    return false;
  }
  const id = fileIdOf(source);
  if (id !== undefined && id !== fileIdOf(there)) {
    return false;
  }
  const entries = await fs.promises.readdir(fromDir).catch(() => undefined);
  if (entries === undefined) {
    return false;
  }
  return entries.filter((name) => sameName(name, targetName)).length === 1;
}

async function linkedThenLeft(from: string, to: string): Promise<boolean> {
  try {
    await fs.promises.link(from, to);
  } catch (error) {
    if (codeOf(error) === 'EEXIST') {
      throw error;
    }
    return false;
  }
  try {
    await fs.promises.unlink(from);
  } catch (error) {
    if (codeOf(error) === 'ENOENT') {
      return true;
    }
    await fs.promises.unlink(to).catch(() => undefined);
    throw error;
  }
  return true;
}

async function leftUnderBoth(from: string, to: string): Promise<void> {
  const fromPath = path.resolve(from);
  const toPath = path.resolve(to);
  if (fromPath === toPath) {
    return;
  }
  if (
    path.dirname(fromPath) === path.dirname(toPath) &&
    sameName(path.basename(fromPath), path.basename(toPath))
  ) {
    const entries = await fs.promises
      .readdir(path.dirname(fromPath))
      .catch(() => undefined);
    if (
      entries === undefined ||
      !entries.includes(path.basename(fromPath)) ||
      !entries.includes(path.basename(toPath))
    ) {
      return;
    }
  }
  const left = await statOf(from).catch(() => undefined);
  const now =
    left === undefined ? undefined : await statOf(to).catch(() => undefined);
  const id = left === undefined ? undefined : fileIdOf(left);
  if (now !== undefined && id !== undefined && id === fileIdOf(now)) {
    await fs.promises.unlink(from);
  }
}

export async function renameUnlessTaken(
  from: string,
  to: string,
  platform: NodeJS.Platform = process.platform,
): Promise<void> {
  const there = await statOf(to);
  const source = await fs.promises.lstat(from, { bigint: true });
  if (there !== undefined) {
    if (!(await sameItem(from, to, source, there))) {
      throw taken(to);
    }
  } else if (platform === 'win32' && process.platform === 'win32') {
    await movedOnWindows(from, to);
    return;
  } else if (source.isFile()) {
    if (await linkedThenLeft(from, to)) {
      return;
    }
    const now = await statOf(to);
    const id = fileIdOf(source);
    if (now !== undefined && (id === undefined || id !== fileIdOf(now))) {
      throw taken(to);
    }
  }
  await fs.promises.rename(from, to);
  await leftUnderBoth(from, to);
}
