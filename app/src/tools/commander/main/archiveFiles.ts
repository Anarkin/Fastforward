import { fs } from '../../../lib/main/files';
import * as path from 'node:path';

const unsafeSegment = /[\\/]/;
const windowsDrive = /^[a-z]:/i;

export function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative !== '' &&
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function isInsideOrSame(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return (
    relative !== '..' &&
    !relative.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relative)
  );
}

function isSamePath(one: string, other: string): boolean {
  return path.relative(one, other) === '';
}

function isUnsafeSegment(segment: string): boolean {
  return (
    segment === '' ||
    segment === '.' ||
    segment === '..' ||
    unsafeSegment.test(segment) ||
    (process.platform === 'win32' && windowsDrive.test(segment))
  );
}

function isRelativeTarget(target: string): boolean {
  if (target === '' || path.isAbsolute(target) || target.startsWith('/')) {
    return false;
  }
  if (
    process.platform === 'win32' &&
    (target.startsWith('\\') || windowsDrive.test(target))
  ) {
    return false;
  }
  return true;
}

function targetSegments(target: string): string[] {
  return process.platform === 'win32'
    ? target.split(/[\\/]/)
    : target.split('/');
}

async function resolveSafeSymlink(
  linkPath: string,
  realBoundary: string,
  requireTarget: boolean,
  allowedTop?: (candidate: string) => boolean,
  visiting: Set<string> = new Set(),
): Promise<string | undefined> {
  const raw = await fs.promises.readlink(linkPath).catch(() => undefined);
  if (raw === undefined || !isRelativeTarget(raw)) {
    return undefined;
  }
  const parentReal = await fs.promises
    .realpath(path.dirname(linkPath))
    .catch(() => undefined);
  if (parentReal === undefined || !isInsideOrSame(realBoundary, parentReal)) {
    return undefined;
  }
  const key = path.join(parentReal, path.basename(linkPath));
  if (visiting.has(key)) {
    return undefined;
  }
  visiting.add(key);
  try {
    let current = parentReal;
    let exists = true;
    for (const segment of targetSegments(raw)) {
      if (segment === '' || segment === '.') {
        continue;
      }
      if (segment === '..') {
        if (!exists) {
          return undefined;
        }
        current = path.dirname(current);
        if (!isInsideOrSame(realBoundary, current)) {
          return undefined;
        }
        continue;
      }
      const next = path.join(current, segment);
      if (!exists) {
        current = next;
        continue;
      }
      const stats = await fs.promises.lstat(next).catch(() => undefined);
      if (stats === undefined) {
        exists = false;
        current = next;
        continue;
      }
      if (stats.isSymbolicLink()) {
        const resolved = await resolveSafeSymlink(
          next,
          realBoundary,
          true,
          allowedTop,
          visiting,
        );
        if (resolved === undefined) {
          return undefined;
        }
        current = resolved;
        continue;
      }
      const realNext = await fs.promises.realpath(next).catch(() => undefined);
      if (realNext === undefined || !isInsideOrSame(realBoundary, realNext)) {
        return undefined;
      }
      if (
        allowedTop !== undefined &&
        isSamePath(realBoundary, current) &&
        !allowedTop(realNext)
      ) {
        return undefined;
      }
      current = realNext;
    }
    if (!isInside(realBoundary, current)) {
      return undefined;
    }
    if (requireTarget && !exists) {
      return undefined;
    }
    if (allowedTop !== undefined && !allowedTop(current)) {
      return undefined;
    }
    return current;
  } finally {
    visiting.delete(key);
  }
}

interface LinkReach {
  readonly boundary: string;
  readonly allowed: (candidate: string) => boolean;
}

async function isSafeDirectory(
  folder: string,
  realBoundary: string,
  seen: Set<string>,
  reach: LinkReach = { boundary: realBoundary, allowed: () => true },
): Promise<boolean> {
  const entries = await fs.promises.readdir(folder).catch(() => undefined);
  if (entries === undefined) {
    return false;
  }
  for (const name of entries) {
    if (isUnsafeSegment(name)) {
      return false;
    }
    const child = path.resolve(folder, name);
    if (!isInside(folder, child)) {
      return false;
    }
    const stats = await fs.promises.lstat(child).catch(() => undefined);
    if (stats === undefined) {
      return false;
    }
    if (stats.isSymbolicLink()) {
      const target = await resolveSafeSymlink(
        child,
        reach.boundary,
        false,
        reach.allowed,
      );
      if (target === undefined) {
        return false;
      }
      continue;
    }
    const realChild = await fs.promises.realpath(child).catch(() => undefined);
    if (realChild === undefined || !isInside(realBoundary, realChild)) {
      return false;
    }
    if (stats.isDirectory()) {
      if (seen.has(realChild)) {
        return false;
      }
      seen.add(realChild);
      try {
        if (!(await isSafeDirectory(child, realBoundary, seen, reach))) {
          return false;
        }
      } finally {
        seen.delete(realChild);
      }
    }
  }
  return true;
}

interface FoundItem {
  readonly item: string;
  readonly real: string;
  readonly folder: boolean;
}

async function withoutEscaping(
  found: readonly FoundItem[],
  boundary: string,
): Promise<readonly FoundItem[]> {
  const allowed = (candidate: string) =>
    found.some(({ real }) => isInsideOrSame(real, candidate));
  const safe: FoundItem[] = [];
  for (const each of found) {
    if (
      !each.folder ||
      (await isSafeDirectory(each.item, each.real, new Set([each.real]), {
        boundary,
        allowed,
      }))
    ) {
      safe.push(each);
    }
  }
  return safe.length === found.length ? safe : withoutEscaping(safe, boundary);
}

export async function itemsAt(
  folder: string,
  depth: number,
  onLeftOut: (name: string) => void = () => undefined,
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
    if (only === undefined || isUnsafeSegment(only)) {
      return [];
    }
    const next = path.resolve(at, only);
    if (!isInside(at, next)) {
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
  const realAt = await fs.promises.realpath(at).catch(() => undefined);
  if (realAt === undefined || !isInsideOrSame(realRoot, realAt)) {
    return [];
  }
  const found = await fs.promises.readdir(at).catch(() => []);
  const roots: FoundItem[] = [];
  const links: string[] = [];
  for (const name of found) {
    const item = path.resolve(at, name);
    const stats =
      isUnsafeSegment(name) || !isInside(at, item)
        ? undefined
        : await fs.promises.lstat(item).catch(() => undefined);
    if (stats?.isSymbolicLink() === true) {
      links.push(item);
      continue;
    }
    const real =
      stats && (await fs.promises.realpath(item).catch(() => undefined));
    if (stats === undefined || real === undefined || !isInside(realAt, real)) {
      onLeftOut(name);
      continue;
    }
    roots.push({ item, real, folder: stats.isDirectory() });
  }
  const safe = await withoutEscaping(roots, realAt);
  for (const root of roots) {
    if (!safe.includes(root)) {
      onLeftOut(path.basename(root.item));
    }
  }
  const items = safe.map(({ item }) => item);
  const allowedTop = (candidate: string) =>
    safe.some(({ real }) => isInsideOrSame(real, candidate));
  for (const link of links) {
    const target = await resolveSafeSymlink(link, realAt, true, allowedTop);
    if (target === undefined) {
      onLeftOut(path.basename(link));
    } else {
      items.push(link);
    }
  }
  return items;
}

export async function itemsNamed(
  folder: string,
  relativePaths: readonly (readonly string[])[],
  onLeftOut: (name: string) => void = () => undefined,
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
    if (parts.length === 0 || parts.some(isUnsafeSegment)) {
      onLeftOut(parts.join('/'));
      continue;
    }
    let at = resolvedRoot;
    let valid = true;
    for (let index = 0; index < parts.length; index++) {
      const next = path.resolve(at, parts[index]);
      if (!isInside(at, next)) {
        valid = false;
        break;
      }
      const stats = await fs.promises.lstat(next).catch(() => undefined);
      if (stats === undefined || stats.isSymbolicLink()) {
        valid = false;
        break;
      }
      const realNext = await fs.promises.realpath(next).catch(() => undefined);
      if (realNext === undefined || !isInside(realRoot, realNext)) {
        valid = false;
        break;
      }
      if (index + 1 < parts.length) {
        if (!stats.isDirectory()) {
          valid = false;
          break;
        }
      } else if (
        stats.isDirectory() &&
        !(await isSafeDirectory(next, realNext, new Set([realNext])))
      ) {
        valid = false;
        break;
      }
      at = next;
    }
    if (valid) {
      items.push(at);
    } else {
      onLeftOut(parts.join('/'));
    }
  }
  return items;
}
