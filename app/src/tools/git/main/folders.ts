import { fsPromises as fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { sameRoot } from '../../../lib/main/paths';

export function isFolder(folder: string): Promise<boolean> {
  return fs.stat(folder).then(
    (stats) => stats.isDirectory(),
    () => false,
  );
}

export async function sameFolder(a: string, b: string): Promise<boolean> {
  try {
    const [realA, realB] = await Promise.all([fs.realpath(a), fs.realpath(b)]);
    return realA === realB;
  } catch {
    return false;
  }
}

export async function spellingOf(
  folder: string,
  known: readonly string[],
): Promise<string> {
  if (known.length === 0) {
    return folder;
  }
  const same = known.find((spelling) => path.relative(spelling, folder) === '');
  if (same !== undefined) {
    return same;
  }
  const real = await Promise.all(
    known.map((spelling) => sameFolder(spelling, folder)),
  );
  const matched = known[real.indexOf(true)];
  if (matched !== undefined) {
    return matched;
  }
  const targetReal = await realPathReached(folder);
  const reached = await Promise.all(
    known.map((spelling) => realPathReached(spelling)),
  );
  const reachedMatch = reached.findIndex((each) => sameRoot(each, targetReal));
  return reachedMatch !== -1 ? known[reachedMatch] : folder;
}

export async function spelledFrom(
  spelling: string,
  folder: string,
): Promise<string> {
  const reached = path.resolve(
    spelling,
    path.relative(await fs.realpath(spelling), folder),
  );
  return (await sameFolder(reached, folder)) ? reached : folder;
}

export async function realPathReached(folder: string): Promise<string> {
  const below: string[] = [];
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    try {
      return path.join(await fs.realpath(at), ...below.toReversed());
    } catch {
      if (path.dirname(at) === at) {
        return path.resolve(folder);
      }
      below.push(path.basename(at));
    }
  }
}
