import { fs } from './files';
import type { BigIntStats, FSWatcher } from './files';
import * as path from 'node:path';

export type WatchFolder = (
  folder: string,
  onChange: () => void,
  listed?: string,
) => () => void;

const changeDelay = 50;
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
  }: {
    readonly delay?: number;
    readonly settle?: number;
    readonly start?: StartWatching;
    readonly stat?: Stat;
  } = {},
): () => void {
  let pending: NodeJS.Timeout | undefined;
  let retrying: NodeJS.Timeout | undefined;
  let failures = 0;
  let stopped = false;
  let stopWatching: (() => void) | undefined;
  let watchedIdentity: string | undefined;
  let looking = false;
  const lookAgain = () => {
    if (looking || stopWatching === undefined) {
      return;
    }
    looking = true;
    void stat(folder)
      .then(
        (stats) => identityOf(stats) === watchedIdentity,
        () => false,
      )
      .then((same) => {
        looking = false;
        if (!same && !stopped && stopWatching !== undefined) {
          watchAgain();
        }
      });
  };
  const changed = () => {
    if (stopped) {
      return;
    }
    pending ??= setTimeout(() => {
      pending = undefined;
      onChange();
      lookAgain();
    }, delay);
  };
  const heard = (_event: string, name: string | null) => {
    if (name !== null && path.isAbsolute(name) && stopWatching !== undefined) {
      watchAgain();
    }
    changed();
  };
  const watchAnswered = (stamp: string): (() => void) | undefined => {
    const own = watched(start, folder, heard);
    if (own === undefined) {
      return undefined;
    }
    const settled = setTimeout(() => {
      void stat(folder).then(
        (stats) => stampOf(stats) !== stamp && changed(),
        () => changed(),
      );
    }, settle);
    own.on('error', () => {
      changed();
      watchAgain();
    });
    const parent = path.dirname(folder);
    const name = path.basename(folder);
    const around =
      parent === folder
        ? undefined
        : watched(start, parent, (_event, changedName) => {
            if (changedName === name) {
              changed();
            }
          });
    around?.on('error', () => around.close());
    return () => {
      clearTimeout(settled);
      own.close();
      around?.close();
    };
  };
  const begin = () =>
    void stat(folder).then(
      (stats) => {
        if (stopped) {
          return;
        }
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
        if (!stopped) {
          watchAgain();
        }
      },
    );
  const watchAgain = () => {
    stopWatching?.();
    stopWatching = undefined;
    clearTimeout(retrying);
    retrying = setTimeout(
      begin,
      Math.min(settle * 2 ** failures++, longestRetry),
    );
  };
  begin();
  return () => {
    stopped = true;
    clearTimeout(pending);
    clearTimeout(retrying);
    stopWatching?.();
  };
}
