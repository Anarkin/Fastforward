import * as path from 'node:path';
import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BinVolume } from '../shared/bin';
import type { BinAccess } from './binAccess';
import {
  deletePaths,
  itemBytes,
  pathExists,
  summarizeVolumes,
} from './binTree';

const stickyBit = 0o1000n;
const trashInfoSuffix = '.trashinfo';

const pseudoFsTypes = new Set([
  'autofs',
  'binfmt_misc',
  'bpf',
  'cgroup',
  'cgroup2',
  'configfs',
  'debugfs',
  'devpts',
  'devtmpfs',
  'efivarfs',
  'fuse.gvfsd-fuse',
  'fuse.portal',
  'fusectl',
  'hugetlbfs',
  'mqueue',
  'nsfs',
  'proc',
  'pstore',
  'ramfs',
  'rpc_pipefs',
  'securityfs',
  'selinuxfs',
  'squashfs',
  'sysfs',
  'tmpfs',
  'tracefs',
]);

export interface LinuxBinOptions {
  readonly home: string;
  readonly xdgDataHome?: string | undefined;
  readonly uid: number | undefined;
  readonly enforceOwnership?: boolean;
  readonly readMounts?: () => Promise<string>;
}

interface OwnershipPolicy {
  readonly uid: number | undefined;
  readonly enforce: boolean;
  readonly allowGroupWrite: boolean;
}

const groupOrWorldWrite = 0o022n;
const worldWrite = 0o002n;

interface DirectoryStats {
  isSymbolicLink(): boolean;
  isDirectory(): boolean;
  readonly uid: bigint;
  readonly mode: bigint;
}

function isTrustedDirectory(
  stats: DirectoryStats,
  ownership?: OwnershipPolicy,
): boolean {
  if (stats.isSymbolicLink() || !stats.isDirectory()) {
    return false;
  }
  if (
    ownership === undefined ||
    !ownership.enforce ||
    ownership.uid === undefined
  ) {
    return true;
  }
  const forbidden = ownership.allowGroupWrite ? worldWrite : groupOrWorldWrite;
  return stats.uid === BigInt(ownership.uid) && (stats.mode & forbidden) === 0n;
}

interface TrashRoot {
  readonly location: string;
  readonly trashDir: string;
  readonly primary: boolean;
}

interface CachedDirSize {
  readonly bytes: number;
  readonly mtime: number;
}

function unescapeMount(raw: string): string {
  return raw.replaceAll(/\\([0-7]{3})/g, (_, octal: string) =>
    String.fromCharCode(Number.parseInt(octal, 8)),
  );
}

export function parseProcMounts(text: string): string[] {
  const mounts = new Set<string>();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    const fields = trimmed.split(/\s+/);
    const mount = fields[1];
    const fsType = fields[2];
    if (mount === undefined || fsType === undefined) {
      continue;
    }
    if (pseudoFsTypes.has(fsType)) {
      continue;
    }
    mounts.add(unescapeMount(mount));
  }
  return [...mounts];
}

function normalizeMount(mount: string): string {
  const normalized = path.posix.normalize(mount);
  return normalized.length > 1 && normalized.endsWith('/')
    ? normalized.slice(0, -1)
    : normalized;
}

export function mountFor(target: string, mounts: readonly string[]): string {
  const normalized = normalizeMount(target);
  let best = '/';
  for (const mount of mounts) {
    const resolved = normalizeMount(mount);
    const matches =
      normalized === resolved ||
      (resolved === '/'
        ? normalized.startsWith('/')
        : normalized.startsWith(`${resolved}/`));
    if (matches && resolved.length >= best.length) {
      best = resolved;
    }
  }
  return best;
}

export function parseDirectorySizes(
  text: string,
): ReadonlyMap<string, CachedDirSize> {
  const parsed = new Map<string, CachedDirSize>();
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    const firstSpace = trimmed.indexOf(' ');
    if (firstSpace <= 0) {
      continue;
    }
    const secondSpace = trimmed.indexOf(' ', firstSpace + 1);
    if (secondSpace <= firstSpace + 1) {
      continue;
    }
    const bytes = Number(trimmed.slice(0, firstSpace));
    const mtime = Number(trimmed.slice(firstSpace + 1, secondSpace));
    const encoded = trimmed.slice(secondSpace + 1);
    if (
      !Number.isFinite(bytes) ||
      bytes < 0 ||
      !Number.isFinite(mtime) ||
      encoded === ''
    ) {
      continue;
    }
    try {
      parsed.set(decodeURIComponent(encoded), { bytes, mtime });
    } catch {
      continue;
    }
  }
  return parsed;
}

async function isRealDirectory(
  folder: string,
  requireSticky = false,
  ownership?: OwnershipPolicy,
): Promise<boolean> {
  const stats = await fs.promises
    .lstat(folder, { bigint: true })
    .catch(() => undefined);
  if (stats === undefined || !isTrustedDirectory(stats, ownership)) {
    return false;
  }
  return !requireSticky || (stats.mode & stickyBit) !== 0n;
}

async function directoryIdentity(
  folder: string,
  ownership?: OwnershipPolicy,
): Promise<string | undefined> {
  const stats = await fs.promises
    .lstat(folder, { bigint: true })
    .catch(() => undefined);
  if (stats === undefined || !isTrustedDirectory(stats, ownership)) {
    return undefined;
  }
  if (stats.ino !== 0n) {
    return `id:${stats.dev}:${stats.ino}`;
  }
  const real = await fs.promises.realpath(folder).catch(() => folder);
  return `path:${real}`;
}

function policyFor(
  options: LinuxBinOptions,
  primary: boolean,
): OwnershipPolicy {
  return {
    uid: options.uid,
    enforce: options.enforceOwnership ?? process.platform !== 'win32',
    allowGroupWrite: primary,
  };
}

async function trashRoots(options: LinuxBinOptions): Promise<TrashRoot[]> {
  const mountsText = await (
    options.readMounts ??
    (() => fs.promises.readFile('/proc/mounts', 'utf8').catch(() => ''))
  )().catch(() => '');
  const mounts = parseProcMounts(mountsText);
  const dataHome =
    options.xdgDataHome !== undefined && path.isAbsolute(options.xdgDataHome)
      ? options.xdgDataHome
      : path.join(options.home, '.local', 'share');
  const homeTrash = path.join(dataHome, 'Trash');
  const homeReal = await fs.promises.realpath(homeTrash).catch(() => homeTrash);
  const seen = new Set<string>([`path:${homeReal}`]);
  const homeId = await directoryIdentity(homeTrash, policyFor(options, true));
  if (homeId !== undefined) {
    seen.add(homeId);
  }
  const roots: TrashRoot[] = [
    {
      location: mountFor(homeReal.split(path.sep).join('/'), mounts),
      trashDir: homeTrash,
      primary: true,
    },
  ];
  if (options.uid === undefined) {
    return roots;
  }
  const uidText = String(options.uid);
  const nonPrimaryOwnership = policyFor(options, false);
  const addCandidate = async (mount: string, candidate: string) => {
    const id = await directoryIdentity(candidate, nonPrimaryOwnership);
    if (id === undefined || seen.has(id)) {
      return;
    }
    const real = await fs.promises.realpath(candidate).catch(() => candidate);
    const pathKey = `path:${real}`;
    if (seen.has(pathKey)) {
      return;
    }
    seen.add(id);
    seen.add(pathKey);
    roots.push({ location: mount, trashDir: candidate, primary: false });
  };
  for (const mount of mounts) {
    const shared = path.join(mount, '.Trash');
    if (await isRealDirectory(shared, true)) {
      await addCandidate(mount, path.join(shared, uidText));
    }
    await addCandidate(mount, path.join(mount, `.Trash-${uidText}`));
  }
  return roots;
}

async function readCachedSizes(
  trashDir: string,
): Promise<ReadonlyMap<string, CachedDirSize>> {
  const text = await fs.promises
    .readFile(path.join(trashDir, 'directorysizes'), 'utf8')
    .catch(() => undefined);
  return text === undefined ? new Map() : parseDirectorySizes(text);
}

async function safeFilesDir(
  root: TrashRoot,
  ownership: OwnershipPolicy,
): Promise<
  { readonly kind: 'ok'; readonly filesDir: string } | { readonly kind: 'skip' }
> {
  const trashStats = await fs.promises
    .lstat(root.trashDir, { bigint: true })
    .catch((error) => {
      if (codeOf(error) === 'ENOENT' || !root.primary) {
        return undefined;
      }
      throw error;
    });
  if (trashStats === undefined || !isTrustedDirectory(trashStats, ownership)) {
    return { kind: 'skip' };
  }
  const filesDir = path.join(root.trashDir, 'files');
  const filesStats = await fs.promises
    .lstat(filesDir, { bigint: true })
    .catch((error) => {
      if (codeOf(error) === 'ENOENT' || !root.primary) {
        return undefined;
      }
      throw error;
    });
  if (filesStats === undefined || !isTrustedDirectory(filesStats, ownership)) {
    return { kind: 'skip' };
  }
  return { kind: 'ok', filesDir };
}

async function queryRoot(
  root: TrashRoot,
  options: LinuxBinOptions,
): Promise<BinVolume> {
  const ownership = policyFor(options, root.primary);
  const checked = await safeFilesDir(root, ownership);
  if (checked.kind === 'skip') {
    return { location: root.location, items: 0, bytes: 0 };
  }
  const { filesDir } = checked;
  let entries;
  try {
    entries = await fs.promises.readdir(filesDir, { withFileTypes: true });
  } catch (error) {
    if (codeOf(error) === 'ENOENT' || !root.primary) {
      return { location: root.location, items: 0, bytes: 0 };
    }
    throw error;
  }
  if (entries.length === 0) {
    return { location: root.location, items: 0, bytes: 0 };
  }
  const cached = await readCachedSizes(root.trashDir);
  const infoDir = path.join(root.trashDir, 'info');
  const infoSafe = await isRealDirectory(infoDir, false, ownership);
  let bytes = 0;
  for (const entry of entries) {
    const entryPath = path.join(filesDir, entry.name);
    if (infoSafe && entry.isDirectory() && !entry.isSymbolicLink()) {
      const hit = cached.get(entry.name);
      if (hit !== undefined) {
        const infoStats = await fs.promises
          .lstat(path.join(infoDir, `${entry.name}${trashInfoSuffix}`), {
            bigint: true,
          })
          .catch(() => undefined);
        if (
          infoStats !== undefined &&
          Number(infoStats.mtimeMs / 1000n) === hit.mtime
        ) {
          bytes += hit.bytes;
          continue;
        }
      }
    }
    bytes += await itemBytes(entryPath, undefined, entry.isSymbolicLink());
  }
  return { location: root.location, items: entries.length, bytes };
}

async function emptyRoot(
  root: TrashRoot,
  options: LinuxBinOptions,
): Promise<string | undefined> {
  const ownership = policyFor(options, root.primary);
  const checked = await safeFilesDir(root, ownership);
  if (checked.kind === 'skip') {
    return undefined;
  }
  const { filesDir } = checked;
  const infoDir = path.join(root.trashDir, 'info');
  let entries;
  try {
    entries = await fs.promises.readdir(filesDir, { withFileTypes: true });
  } catch (error) {
    if (codeOf(error) === 'ENOENT' || !root.primary) {
      return undefined;
    }
    throw error;
  }
  const infoSafe = await isRealDirectory(infoDir, false, ownership);
  let firstFailure: string | undefined;
  const surviving = new Set<string>();
  for (const entry of entries) {
    const filePath = path.join(filesDir, entry.name);
    const failure = await deletePaths([filePath], filesDir);
    if (failure !== undefined) {
      firstFailure ??= failure;
    }
    if (await pathExists(filePath)) {
      surviving.add(entry.name);
    } else if (infoSafe) {
      await fs.promises
        .unlink(path.join(infoDir, `${entry.name}${trashInfoSuffix}`))
        .catch(() => undefined);
    }
  }
  if (infoSafe) {
    const infos = await fs.promises
      .readdir(infoDir, { withFileTypes: true })
      .catch(() => []);
    for (const info of infos) {
      if (
        !info.name.endsWith(trashInfoSuffix) ||
        (!info.isFile() && !info.isSymbolicLink())
      ) {
        continue;
      }
      const base = info.name.slice(0, -trashInfoSuffix.length);
      if (
        base !== '' &&
        !surviving.has(base) &&
        !(await pathExists(path.join(filesDir, base)))
      ) {
        await fs.promises
          .unlink(path.join(infoDir, info.name))
          .catch(() => undefined);
      }
    }
  }
  if (surviving.size === 0) {
    await fs.promises
      .unlink(path.join(root.trashDir, 'directorysizes'))
      .catch(() => undefined);
  }
  return firstFailure;
}

export function linuxBin(options: LinuxBinOptions): BinAccess {
  const query = async () => {
    const roots = await trashRoots(options);
    const volumes = await Promise.all(
      roots.map((root) => queryRoot(root, options)),
    );
    return summarizeVolumes(volumes);
  };
  return {
    query,
    empty: async () => {
      const roots = await trashRoots(options);
      let firstFailure: string | undefined;
      for (const root of roots) {
        const failure = await emptyRoot(root, options);
        firstFailure ??= failure;
      }
      const remaining = await query();
      return firstFailure === undefined
        ? { remaining }
        : { remaining, failedReason: firstFailure };
    },
  };
}
