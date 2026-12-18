import { isAbsolute, join, resolve } from 'node:path';
import { fsPromises } from '../../../lib/main/files';

export function hasDotGit(cwd: string): Promise<boolean> {
  return fsPromises
    .lstat(join(cwd, '.git'))
    .then(() => true)
    .catch(() => false);
}

export async function gitDirOf(cwd: string): Promise<string | undefined> {
  const dotGit = join(cwd, '.git');
  const stats = await fsPromises.lstat(dotGit).catch(() => undefined);
  if (stats === undefined) {
    return undefined;
  }
  if (stats.isDirectory()) {
    return dotGit;
  }
  if (!stats.isFile()) {
    return undefined;
  }
  const named = /^gitdir: (.*)$/m
    .exec(await fsPromises.readFile(dotGit, 'utf8').catch(() => ''))?.[1]
    ?.trim();
  if (named === undefined || named === '') {
    return undefined;
  }
  return isAbsolute(named) ? named : join(cwd, named);
}

export async function commonDirOf(gitDir: string): Promise<string> {
  const named = (
    await fsPromises.readFile(join(gitDir, 'commondir'), 'utf8').catch(() => '')
  ).trim();
  return named === '' ? gitDir : resolve(gitDir, named);
}
