import { fs } from './files';
import type { BigIntStats, FSWatcher } from './files';
import * as path from 'node:path';

export type WatchFolder = (
  folder: string,
  onChange: () => void,
  listed?: string,
) => () => void;

export const changeDelay = 50;
const settleDelay = 250;
const longestRetry = 60_000;

export type StartWatching = (
  folder: string,
  listener: (event: string, name: string | null) => void,
) => FSWatcher;

export const startWatching: StartWatching = (folder, listener) =>
  fs.watch(folder, { persistent: false }, listener);

export const startWatchingTree: StartWatching = (folder, listener) =>
  fs.watch(folder, { persistent: false, recursive: true }, listener);

export function watched(
  start: StartWatching,
  folder: string,
  listener: (event: string, name: string | null) => void,
): FSWatcher | undefined {
  try {
    return start(folder, listener);
  } catch {
    return undefined;
  }
}

type Stat = (folder: string) => Promise<BigIntStats>;

const statFolder: Stat = (folder) => fs.promises.stat(folder, { bigint: true });

function identityOf(stats: BigIntStats): string {
  return `${stats.ino}:${stats.birthtimeNs}`;
}

function stampOf(stats: BigIntStats): string {
  return `${stats.ino}:${stats.mtimeNs}`;
}

function normalizeWatchName(name: string, platform: NodeJS.Platform): string {
  return platform === 'win32' || platform === 'darwin'
    ? name.toLowerCase().normalize('NFC')
    : name;
}

export function folderIdentity(folder: string): Promise<string | undefined> {
  return statFolder(folder).then(identityOf, () => undefined);
}

export function folderStamp(folder: string): Promise<string | undefined> {
  return statFolder(folder).then(stampOf, () => undefined);
}

export function watchFolder(
  folder: string,
  onChange: () => void,
  listed?: string,
  {
    delay = changeDelay,
    settle = settleDelay,
    start = startWatching,
    stat = statFolder,
    platform = process.platform,
  }: {
    readonly delay?: number;
    readonly settle?: number;
    readonly start?: StartWatching;
    readonly stat?: Stat;
    readonly platform?: NodeJS.Platform;
  } = {},
): () => void {
  let pending: NodeJS.Timeout | undefined;
  let retrying: NodeJS.Timeout | undefined;
  let failures = 0;
  let stopped = false;
  let stopWatching: (() => void) | undefined;
  let watchedIdentity: string | undefined;
  let looking = false;
  let generation = 0;
  const lookAgain = () => {
    if (looking || stopWatching === undefined) {
      return;
    }
    const current = generation;
    looking = true;
    void stat(folder)
      .then(
        (stats) => identityOf(stats) === watchedIdentity,
        () => false,
      )
      .then((same) => {
        looking = false;
        if (
          !same &&
          !stopped &&
          current === generation &&
          stopWatching !== undefined
        ) {
          watchAgain();
        }
      });
  };
  const changed = () => {
    if (stopped) {
      return;
    }
    if (pending === undefined) {
      pending = setTimeout(() => {
        pending = undefined;
        onChange();
        lookAgain();
      }, delay);
      pending.unref();
    }
  };
  const watchAnswered = (stamp: string): (() => void) | undefined => {
    let active = true;
    const own = watched(start, folder, (_event, name) => {
      if (!active) {
        return;
      }
      if (
        name !== null &&
        path.isAbsolute(name) &&
        stopWatching !== undefined
      ) {
        watchAgain();
      }
      changed();
    });
    if (own === undefined) {
      return undefined;
    }
    const settled = setTimeout(() => {
      if (!active) {
        return;
      }
      void stat(folder).then(
        (stats) => active && stampOf(stats) !== stamp && changed(),
        () => active && changed(),
      );
    }, settle);
    settled.unref();
    own.on('error', () => {
      if (!active) {
        return;
      }
      changed();
      watchAgain();
    });
    const parent = path.dirname(folder);
    const name = normalizeWatchName(path.basename(folder), platform);
    const around =
      parent === folder
        ? undefined
        : watched(start, parent, (_event, changedName) => {
            if (
              active &&
              (changedName === null ||
                normalizeWatchName(changedName, platform) === name)
            ) {
              changed();
            }
          });
    around?.on('error', () => around.close());
    return () => {
      active = false;
      clearTimeout(settled);
      own.close();
      around?.close();
    };
  };
  const begin = () => {
    const attempt = ++generation;
    void stat(folder).then(
      (stats) => {
        if (stopped || attempt !== generation) {
          return;
        }
        stopWatching?.();
        stopWatching = undefined;
        watchedIdentity = identityOf(stats);
        stopWatching = watchAnswered(listed ?? stampOf(stats));
        if (stopWatching === undefined) {
          watchAgain();
        } else if (failures > 0) {
          failures = 0;
          changed();
        }
      },
      () => {
        if (!stopped && attempt === generation) {
          watchAgain();
        }
      },
    );
  };
  const watchAgain = () => {
    if (stopped) {
      return;
    }
    generation += 1;
    stopWatching?.();
    stopWatching = undefined;
    clearTimeout(retrying);
    retrying = setTimeout(
      begin,
      Math.min(settle * 2 ** failures++, longestRetry),
    );
    retrying.unref();
  };
  begin();
  return () => {
    stopped = true;
    generation += 1;
    clearTimeout(pending);
    clearTimeout(retrying);
    stopWatching?.();
    stopWatching = undefined;
  };
}
