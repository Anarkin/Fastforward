import { fs } from '../../../lib/main/files';
import * as path from 'node:path';

const unsafeSegment = /[\\/]/;

export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

export async function itemsAt(
  folder: string,
  depth: number,
): Promise<string[]> {
  const resolvedRoot = path.resolve(folder);
  const realRoot = await fs.promises
    .realpath(resolvedRoot)
    .catch(() => undefined);
  if (realRoot === undefined) {
    return [];
  }
  let at = resolvedRoot;
  for (let level = 0; level < depth; level++) {
    const [only] = await fs.promises.readdir(at).catch(() => []);
    if (
      only === undefined ||
      only === '.' ||
      only === '..' ||
      unsafeSegment.test(only)
    ) {
      return [];
    }
    const next = path.resolve(at, only);
    if (!isInside(resolvedRoot, next)) {
      return [];
    }
    const stats = await fs.promises.lstat(next).catch(() => undefined);
    if (stats === undefined || stats.isSymbolicLink() || !stats.isDirectory()) {
      return [];
    }
    const realNext = await fs.promises.realpath(next).catch(() => undefined);
    if (realNext === undefined || !isInside(realRoot, realNext)) {
      return [];
    }
    at = next;
  }
  const found = await fs.promises.readdir(at).catch(() => []);
  const items: string[] = [];
  for (const name of found) {
    if (name === '.' || name === '..' || unsafeSegment.test(name)) {
      continue;
    }
    const item = path.resolve(at, name);
    if (isInside(resolvedRoot, item)) {
      items.push(item);
    }
  }
  return items;
}

export async function itemsNamed(
  folder: string,
  relativePaths: readonly (readonly string[])[],
): Promise<string[]> {
  const resolvedRoot = path.resolve(folder);
  const realRoot = await fs.promises
    .realpath(resolvedRoot)
    .catch(() => undefined);
  if (realRoot === undefined) {
    return [];
  }
  const items: string[] = [];
  for (const parts of relativePaths) {
    if (
      parts.length === 0 ||
      parts.some(
        (part) => part === '.' || part === '..' || unsafeSegment.test(part),
      )
    ) {
      continue;
    }
    let at = resolvedRoot;
    let valid = true;
    for (let index = 0; index < parts.length; index++) {
      const next = path.resolve(at, parts[index]);
      if (!isInside(resolvedRoot, next)) {
        valid = false;
        break;
      }
      const stats = await fs.promises.lstat(next).catch(() => undefined);
      if (stats === undefined) {
        valid = false;
        break;
      }
      if (index + 1 < parts.length) {
        if (stats.isSymbolicLink() || !stats.isDirectory()) {
          valid = false;
          break;
        }
        const realNext = await fs.promises
          .realpath(next)
          .catch(() => undefined);
        if (realNext === undefined || !isInside(realRoot, realNext)) {
          valid = false;
          break;
        }
      }
      at = next;
    }
    if (valid) {
      items.push(at);
    }
  }
  return items;
}
