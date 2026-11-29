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

function sameItem(
  from: string,
  to: string,
  source: BigIntStats,
  there: BigIntStats,
): boolean {
  const id = fileIdOf(source);
  return id === undefined
    ? from.toLowerCase() === to.toLowerCase()
    : id === fileIdOf(there);
}

const makesNoLinks = new Set([
  'EPERM',
  'EACCES',
  'ENOTSUP',
  'EOPNOTSUPP',
  'ENOSYS',
  'EINVAL',
  'EMLINK',
  'EISDIR',
]);

async function linkedThenLeft(from: string, to: string): Promise<boolean> {
  try {
    await fs.promises.link(from, to);
  } catch (error) {
    if (makesNoLinks.has(String(codeOf(error)))) {
      return false;
    }
    throw error;
  }
  try {
    await fs.promises.unlink(from);
  } catch (error) {
    await fs.promises.unlink(to).catch(() => undefined);
    throw error;
  }
  return true;
}

export async function renameUnlessTaken(
  from: string,
  to: string,
): Promise<void> {
  const there = await statOf(to);
  const source = await fs.promises.lstat(from, { bigint: true });
  if (there !== undefined) {
    if (!sameItem(from, to, source, there)) {
      throw Object.assign(new Error(`EEXIST: file already exists, ${to}`), {
        code: 'EEXIST',
      });
    }
  } else if (source.isFile() && (await linkedThenLeft(from, to))) {
    return;
  }
  await fs.promises.rename(from, to);
}
