import { execFile } from 'node:child_process';
import * as path from 'node:path';
import { codeOf } from '../../../lib/shared/errors';
import { fs } from '../../../lib/main/files';
import type { BinSummary, BinVolume } from '../shared/bin';
import type { BinAccess } from './binAccess';
import {
  deletePaths,
  itemBytes,
  pathExists,
  summarizeVolumes,
} from './binTree';

const dsStore = '.DS_Store';
const finderCountScript =
  'tell application "Finder" to return count of items of trash';
const finderEmptyScript =
  'tell application "Finder"\n  if (count of items of trash) > 0 then empty trash\nend tell';
const defaultPollMillis = 150;
const defaultSettleTimeoutMillis = 5_000;
const stablePollLimit = 3;

interface MacBinEntry {
  readonly name: string;
  isSymbolicLink(): boolean;
}

export interface MacBinOptions {
  readonly home: string;
  readonly uid: number | undefined;
  readonly volumesRoot?: string;
  readonly runFinder?: (script: string) => Promise<string>;
  readonly readEntries?: (folder: string) => Promise<readonly MacBinEntry[]>;
  readonly pollMillis?: number;
  readonly settleTimeoutMillis?: number;
}

interface MacTrashRoot {
  readonly location: string;
  readonly trashDir: string;
  readonly primary: boolean;
}

function isPermissionError(error: unknown): boolean {
  const code = codeOf(error);
  return code === 'EPERM' || code === 'EACCES';
}

function runOsascript(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'osascript',
      ['-e', script],
      { encoding: 'utf8' },
      (error, stdout, stderr) => {
        if (error !== null) {
          const text = stderr.trim();
          reject(text !== '' ? new Error(text) : error);
          return;
        }
        resolve(stdout.trim());
      },
    );
  });
}

function pause(millis: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, millis));
}

async function safeTrashDir(root: MacTrashRoot): Promise<boolean> {
  const stats = await fs.promises.lstat(root.trashDir).catch((error) => {
    if (codeOf(error) === 'ENOENT' || !root.primary) {
      return undefined;
    }
    throw error;
  });
  return stats !== undefined && !stats.isSymbolicLink() && stats.isDirectory();
}

async function externalRoots(
  volumesRoot: string,
  uid: number | undefined,
): Promise<MacTrashRoot[]> {
  if (uid === undefined) {
    return [];
  }
  const entries = await fs.promises
    .readdir(volumesRoot, { withFileTypes: true })
    .catch(() => []);
  const roots: MacTrashRoot[] = [];
  const uidText = String(uid);
  for (const entry of entries) {
    const volumePath = path.join(volumesRoot, entry.name);
    const volumeStats = await fs.promises
      .lstat(volumePath)
      .catch(() => undefined);
    if (
      volumeStats === undefined ||
      volumeStats.isSymbolicLink() ||
      !volumeStats.isDirectory()
    ) {
      continue;
    }
    const trashDir = path.join(volumePath, '.Trashes', uidText);
    const trashStats = await fs.promises.lstat(trashDir).catch(() => undefined);
    if (
      trashStats !== undefined &&
      !trashStats.isSymbolicLink() &&
      trashStats.isDirectory()
    ) {
      roots.push({ location: volumePath, trashDir, primary: false });
    }
  }
  return roots;
}

async function queryRoot(
  root: MacTrashRoot,
  readEntries: (folder: string) => Promise<readonly MacBinEntry[]>,
): Promise<BinVolume> {
  if (!(await safeTrashDir(root))) {
    return { location: root.location, items: 0, bytes: 0 };
  }
  let entries;
  try {
    entries = await readEntries(root.trashDir);
  } catch (error) {
    if (codeOf(error) === 'ENOENT' || !root.primary) {
      return { location: root.location, items: 0, bytes: 0 };
    }
    throw error;
  }
  const userEntries = entries.filter((entry) => entry.name !== dsStore);
  let bytes = 0;
  for (const entry of userEntries) {
    bytes += await itemBytes(
      path.join(root.trashDir, entry.name),
      undefined,
      entry.isSymbolicLink(),
    );
  }
  return { location: root.location, items: userEntries.length, bytes };
}

async function emptyRoot(
  root: MacTrashRoot,
  readEntries: (folder: string) => Promise<readonly MacBinEntry[]>,
): Promise<string | undefined> {
  if (!(await safeTrashDir(root))) {
    return undefined;
  }
  let entries;
  try {
    entries = await readEntries(root.trashDir);
  } catch (error) {
    if (codeOf(error) === 'ENOENT' || !root.primary) {
      return undefined;
    }
    throw error;
  }
  const userEntries = entries.filter((entry) => entry.name !== dsStore);
  const targets = userEntries.map((entry) =>
    path.join(root.trashDir, entry.name),
  );
  const failure = await deletePaths(targets, root.trashDir);
  if (entries.some((entry) => entry.name === dsStore)) {
    let anyLeft = false;
    for (const target of targets) {
      if (await pathExists(target)) {
        anyLeft = true;
        break;
      }
    }
    if (!anyLeft) {
      await fs.promises
        .unlink(path.join(root.trashDir, dsStore))
        .catch(() => undefined);
    }
  }
  return failure;
}

export function macBin(options: MacBinOptions): BinAccess {
  const volumesRoot = options.volumesRoot ?? '/Volumes';
  const runFinder = options.runFinder ?? runOsascript;
  const pollMillis = options.pollMillis ?? defaultPollMillis;
  const settleTimeoutMillis =
    options.settleTimeoutMillis ?? defaultSettleTimeoutMillis;
  const readEntries =
    options.readEntries ??
    ((folder: string) => fs.promises.readdir(folder, { withFileTypes: true }));
  const homeRoot: MacTrashRoot = {
    location: '/',
    trashDir: path.join(options.home, '.Trash'),
    primary: true,
  };

  const queryFinder = async (): Promise<BinSummary> => {
    const raw = (await runFinder(finderCountScript)).trim();
    const count = Number.parseInt(raw, 10);
    if (!Number.isFinite(count) || count < 0 || !/^\d+$/.test(raw)) {
      throw new Error(`Unexpected Finder trash count: ${raw}`);
    }
    return { items: count, bytes: undefined, volumes: [] };
  };

  const settleFinderEmpty = async (): Promise<BinSummary> => {
    let current = await queryFinder();
    if (current.items === 0) {
      return current;
    }
    const deadline = Date.now() + settleTimeoutMillis;
    let unchanged = 0;
    while (
      current.items > 0 &&
      unchanged < stablePollLimit &&
      Date.now() < deadline
    ) {
      await pause(pollMillis);
      const next = await queryFinder();
      if (next.items < current.items) {
        unchanged = 0;
      } else {
        unchanged += 1;
      }
      current = next;
    }
    return current;
  };

  const queryDirect = async (): Promise<BinSummary> => {
    const primary = await queryRoot(homeRoot, readEntries);
    const extras = await externalRoots(volumesRoot, options.uid);
    const more = await Promise.all(
      extras.map((extra) => queryRoot(extra, readEntries)),
    );
    return summarizeVolumes([primary, ...more]);
  };

  return {
    query: async () => {
      try {
        return await queryDirect();
      } catch (error) {
        if (isPermissionError(error)) {
          return queryFinder();
        }
        throw error;
      }
    },
    empty: async () => {
      try {
        let firstFailure = await emptyRoot(homeRoot, readEntries);
        const extras = await externalRoots(volumesRoot, options.uid);
        for (const extra of extras) {
          const failure = await emptyRoot(extra, readEntries);
          firstFailure ??= failure;
        }
        const remaining = await queryDirect();
        return firstFailure === undefined
          ? { remaining }
          : { remaining, failedReason: firstFailure };
      } catch (error) {
        if (isPermissionError(error)) {
          await runFinder(finderEmptyScript);
          return { remaining: await settleFinderEmpty() };
        }
        throw error;
      }
    },
  };
}
