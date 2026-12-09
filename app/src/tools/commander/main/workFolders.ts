import { brand } from '../../../lib/shared/brand';
import { hasCode } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import * as path from 'node:path';
import { folderKey } from '../shared/paths';
import { isInside } from './archiveFiles';
import { unlinked } from './deletion';
import { linkFolderTest, type LinkFolder } from './linkFolders';

async function removeTree(
  item: string,
  linkFolder: LinkFolder,
  rootReal?: string,
  parentDev?: number,
  listedAsLink?: boolean,
): Promise<void> {
  const stats = await fs.promises.lstat(item).catch(() => undefined);
  if (stats === undefined) {
    return;
  }
  if (stats.isDirectory()) {
    if (parentDev !== undefined && stats.dev !== parentDev) {
      return;
    }
    if (await linkFolder(item, listedAsLink)) {
      await fs.promises.rmdir(item).catch(() => undefined);
      return;
    }
    const itemReal = await fs.promises.realpath(item).catch(() => undefined);
    if (
      itemReal === undefined ||
      (rootReal !== undefined && !isInside(rootReal, itemReal))
    ) {
      return;
    }
    if (process.platform !== 'win32' && (stats.mode & 0o700) !== 0o700) {
      await fs.promises
        .chmod(item, (stats.mode & 0o7777) | 0o700)
        .catch(() => undefined);
    }
    const entries = await fs.promises
      .readdir(item, { withFileTypes: true })
      .catch(() => []);
    for (const entry of entries) {
      await removeTree(
        path.join(item, entry.name),
        linkFolder,
        rootReal ?? itemReal,
        parentDev ?? stats.dev,
        entry.isSymbolicLink(),
      );
    }
    await fs.promises.rmdir(item).catch(() => undefined);
    return;
  }
  await unlinked(item).catch(() => undefined);
}

export async function removed(
  folder: string,
  linkFolder: LinkFolder = linkFolderTest(),
): Promise<void> {
  await removeTree(folder, linkFolder);
}

function running(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return hasCode(error, 'EPERM');
  }
}

const runName = /^\d+$/;

const markSuffix = `.${brand.slug}-copy.json`;

export interface KeptCopy {
  readonly copy: string;
  readonly archive: string;
  readonly name: string;
}

interface Mark extends KeptCopy {
  readonly stamp: string | undefined;
  readonly told?: true;
}

function markPathOf(work: string): string | undefined {
  const resolved = path.resolve(work);
  const name = path.basename(resolved);
  return name === ''
    ? undefined
    : path.join(path.dirname(resolved), `${name}${markSuffix}`);
}

function isContainedCopy(work: string, copy: string): boolean {
  if (copy.includes('\0') || !path.isAbsolute(copy)) {
    return false;
  }
  return isInside(path.resolve(work), path.resolve(copy));
}

async function isRealDirectory(
  folder: string,
  linkFolder: LinkFolder,
): Promise<boolean> {
  const stats = await fs.promises.lstat(folder).catch(() => undefined);
  return (
    stats !== undefined &&
    !stats.isSymbolicLink() &&
    stats.isDirectory() &&
    !(await linkFolder(folder))
  );
}

async function stampIn(
  work: string,
  copy: string,
  linkFolder: LinkFolder = linkFolderTest(),
): Promise<string | undefined> {
  if (!isContainedCopy(work, copy)) {
    return undefined;
  }
  const resolvedWork = path.resolve(work);
  const resolvedCopy = path.resolve(copy);
  if (!(await isRealDirectory(resolvedWork, linkFolder))) {
    return undefined;
  }
  const realWork = await fs.promises
    .realpath(resolvedWork)
    .catch(() => undefined);
  if (realWork === undefined) {
    return undefined;
  }
  const segments = path.relative(resolvedWork, resolvedCopy).split(path.sep);
  let at = resolvedWork;
  for (let index = 0; index < segments.length; index++) {
    const segment = segments[index];
    if (segment === '' || segment === '.' || segment === '..') {
      return undefined;
    }
    at = path.join(at, segment);
    const stats = await fs.promises.lstat(at).catch(() => undefined);
    if (stats === undefined || stats.isSymbolicLink()) {
      return undefined;
    }
    if (index + 1 < segments.length) {
      if (!stats.isDirectory() || (await linkFolder(at))) {
        return undefined;
      }
    } else if (!stats.isFile()) {
      return undefined;
    }
    const realAt = await fs.promises.realpath(at).catch(() => undefined);
    if (realAt === undefined || !isInside(realWork, realAt)) {
      return undefined;
    }
    if (index + 1 === segments.length) {
      return `${stats.size}:${stats.mtimeMs}`;
    }
  }
  return undefined;
}

function isMark(value: unknown): value is Mark {
  return (
    typeof value === 'object' &&
    value !== null &&
    'copy' in value &&
    typeof value.copy === 'string' &&
    'archive' in value &&
    typeof value.archive === 'string' &&
    'name' in value &&
    typeof value.name === 'string' &&
    (!('stamp' in value) ||
      value.stamp === undefined ||
      typeof value.stamp === 'string') &&
    (!('told' in value) || value.told === undefined || value.told === true)
  );
}

async function markOf(
  work: string,
  linkFolder: LinkFolder = linkFolderTest(),
): Promise<Mark | undefined> {
  const markFile = markPathOf(work);
  if (markFile === undefined) {
    return undefined;
  }
  const markStats = await fs.promises.lstat(markFile).catch(() => undefined);
  if (
    markStats === undefined ||
    markStats.isSymbolicLink() ||
    !markStats.isFile()
  ) {
    return undefined;
  }
  const resolvedWork = path.resolve(work);
  if (!(await isRealDirectory(resolvedWork, linkFolder))) {
    return undefined;
  }
  try {
    const read: unknown = JSON.parse(
      await fs.promises.readFile(markFile, 'utf8'),
    );
    return isMark(read) && isContainedCopy(resolvedWork, read.copy)
      ? read
      : undefined;
  } catch {
    return undefined;
  }
}

export async function removeMark(
  work: string,
  linkFolder: LinkFolder = linkFolderTest(),
): Promise<void> {
  const markFile = markPathOf(work);
  if (markFile !== undefined) {
    await removed(markFile, linkFolder);
  }
}

async function writeMark(work: string, mark: Mark): Promise<void> {
  const markFile = markPathOf(work);
  if (markFile === undefined) {
    return;
  }
  const existing = await fs.promises.lstat(markFile).catch(() => undefined);
  if (existing !== undefined && existing.isSymbolicLink()) {
    try {
      await unlinked(markFile);
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) {
        return;
      }
    }
  }
  await fs.promises.writeFile(markFile, JSON.stringify(mark));
}

export async function markCopy(
  work: string,
  copy: string,
  archive: string,
  name: string,
): Promise<void> {
  if (!isContainedCopy(work, copy)) {
    return;
  }
  await writeMark(work, {
    copy: path.resolve(copy),
    archive,
    name,
    stamp: await stampIn(work, copy),
  });
}

async function keptWhenChanged(work: string): Promise<KeptCopy | undefined> {
  const mark = await markOf(work);
  const now = mark === undefined ? undefined : await stampIn(work, mark.copy);
  if (mark === undefined || now === undefined || now === mark.stamp) {
    await removed(work);
    await removeMark(work);
    return undefined;
  }
  if (mark.told === true) {
    return undefined;
  }
  const copy = path.resolve(mark.copy);
  await writeMark(work, { ...mark, copy, told: true });
  return { copy, archive: mark.archive, name: mark.name };
}

const workKey = (name: string): string => folderKey(name, process.platform);
const markSuffixKey = workKey(markSuffix);

async function runItems(run: string): Promise<{
  readonly works: readonly string[];
  readonly orphanMarks: readonly string[];
}> {
  const names = await fs.promises.readdir(run).catch(() => []);
  const workEntries = names.filter(
    (name) => !workKey(name).endsWith(markSuffixKey),
  );
  const workKeys = new Set(workEntries.map(workKey));
  return {
    works: workEntries.map((name) => path.join(run, name)),
    orphanMarks: names
      .filter(
        (name) =>
          workKey(name).endsWith(markSuffixKey) &&
          !workKeys.has(workKey(name.slice(0, -markSuffix.length))),
      )
      .map((name) => path.join(run, name)),
  };
}

async function isTraversableRun(
  run: string,
  linkFolder: LinkFolder = linkFolderTest(),
): Promise<boolean> {
  const stats = await fs.promises.lstat(run).catch(() => undefined);
  if (stats === undefined) {
    return false;
  }
  if (
    stats.isSymbolicLink() ||
    !stats.isDirectory() ||
    (await linkFolder(run))
  ) {
    await removed(run, linkFolder);
    return false;
  }
  return true;
}

export function workFolders(
  base: string,
  pid: number = process.pid,
  alive: (pid: number) => boolean = running,
): {
  readonly next: () => Promise<string>;
  readonly clear: () => Promise<void>;
  readonly clearEnded: () => Promise<readonly KeptCopy[]>;
} {
  const root = path.join(base, String(pid));
  return {
    next: async () => {
      await fs.promises.mkdir(root, { recursive: true, mode: 0o700 });
      return fs.promises.mkdtemp(path.join(root, 'work-'));
    },
    clear: async () => {
      if (!(await isTraversableRun(root))) {
        return;
      }
      const { works, orphanMarks } = await runItems(root);
      for (const orphan of orphanMarks) {
        await removed(orphan);
      }
      for (const work of works) {
        if ((await markOf(work)) === undefined) {
          await removed(work);
          await removeMark(work);
        }
      }
      await fs.promises.rmdir(root).catch(() => undefined);
    },
    clearEnded: async () => {
      const names = await fs.promises.readdir(base).catch(() => []);
      const kept: KeptCopy[] = [];
      for (const name of names) {
        if (
          !runName.test(name) ||
          Number(name) === pid ||
          alive(Number(name))
        ) {
          continue;
        }
        const run = path.join(base, name);
        if (!(await isTraversableRun(run))) {
          continue;
        }
        const { works, orphanMarks } = await runItems(run);
        for (const orphan of orphanMarks) {
          await removed(orphan);
        }
        for (const work of works) {
          const changed = await keptWhenChanged(work);
          if (changed !== undefined) {
            kept.push(changed);
          }
        }
        await fs.promises.rmdir(run).catch(() => undefined);
      }
      return kept;
    },
  };
}
