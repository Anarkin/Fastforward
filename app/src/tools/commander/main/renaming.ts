import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BigIntStats } from '../../../lib/main/files';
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

function sameItem(
  from: string,
  to: string,
  source: BigIntStats,
  there: BigIntStats,
): boolean {
  const id = fileIdOf(source);
  return sameName(from, to) && (id === undefined || id === fileIdOf(there));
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
  if (sameName(from, to)) {
    return;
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
): Promise<void> {
  const there = await statOf(to);
  const source = await fs.promises.lstat(from, { bigint: true });
  if (there !== undefined) {
    if (!sameItem(from, to, source, there)) {
      throw taken(to);
    }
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
