import type { ChildProcess } from 'node:child_process';
import { fsPromises } from '../../../lib/main/files';
import { join } from 'node:path';
import { commonDirOf, gitDirOf } from './gitDir';
import { sameRoot } from '../../../lib/main/paths';
import { koffiOnWindows, processHolderAt } from '../../../lib/main/processHold';
import { stopTree } from '../../../lib/main/processTree';
import { GitChild } from './spawnedGit';

interface Write {
  readonly cwd: string;
  readonly since: number;
}

interface RefWrite extends Write {
  readonly localRefs: boolean;
}

const running = new Map<GitChild, Promise<void>>();
const writing = new Map<GitChild, Write>();
export const writingRefs = new Map<GitChild, RefWrite>();
const deferredRefLocks: { readonly common: string; readonly ref: RefWrite }[] =
  [];
const shutdownRefs: RefWrite[] = [];
let shuttingDown = 0;
const writeTime = 30_000;
let writesDeadline: number | undefined;

async function commonDirFor(cwd: string): Promise<string | undefined> {
  const gitDir = await gitDirOf(cwd);
  return gitDir === undefined ? undefined : commonDirOf(gitDir);
}

async function hasOtherWriterFor(
  common: string,
  excluding?: GitChild,
): Promise<boolean> {
  const active = [
    ...[...writing.entries()].filter(([child]) => child !== excluding),
    ...[...writingRefs.entries()].filter(([child]) => child !== excluding),
  ];
  if (active.length === 0) {
    return false;
  }
  const commons = await Promise.all(
    active.map(([, write]) => commonDirFor(write.cwd)),
  );
  return commons.some(
    (other) => other !== undefined && sameRoot(other, common),
  );
}

async function flushDeferredRefLocks(): Promise<void> {
  if (shuttingDown > 0 || deferredRefLocks.length === 0) {
    return;
  }
  const pending = [...deferredRefLocks];
  for (const entry of pending) {
    if (shuttingDown > 0) {
      return;
    }
    if (await hasOtherWriterFor(entry.common)) {
      continue;
    }
    const index = deferredRefLocks.indexOf(entry);
    if (index !== -1) {
      deferredRefLocks.splice(index, 1);
      await removeRefLocks(entry.ref);
    }
  }
}

export function keptRunning(child: GitChild, write?: Write): GitChild {
  running.set(
    child,
    new Promise((resolve) => {
      const done = () => {
        running.delete(child);
        if (writing.delete(child) && writing.size === 0) {
          writesDeadline = undefined;
        }
        writingRefs.delete(child);
        if (shuttingDown === 0 && deferredRefLocks.length > 0) {
          void flushDeferredRefLocks();
        }
        resolve();
      };
      child.once('close', done);
      child.once('error', done);
    }),
  );
  if (write) {
    writing.set(child, write);
  }
  return child;
}

export async function writesEnded(waitTime = writeTime): Promise<void> {
  if (writing.size === 0) {
    return;
  }
  const deadline = Math.min(
    writesDeadline ?? Infinity,
    performance.now() + waitTime,
  );
  writesDeadline = deadline;
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(
      () => resolve('late'),
      Math.max(0, deadline - performance.now()),
    ).unref();
  });
  try {
    while (writing.size > 0) {
      const ended = await Promise.race([
        Promise.all(
          [...writing.keys()].flatMap((child) => running.get(child) ?? []),
        ),
        late,
      ]);
      if (ended === 'late') {
        return;
      }
    }
  } finally {
    clearTimeout(timer);
  }
}

export function writesRunning(): boolean {
  return writing.size > 0;
}

async function everyWriteEnded(): Promise<void> {
  while (writing.size > 0) {
    await Promise.all(
      [...writing.keys()].flatMap((child) => running.get(child) ?? []),
    );
  }
}

export async function stopEveryGit(waitTime = writeTime): Promise<void> {
  shuttingDown++;
  try {
    await Promise.all([
      Number.isFinite(waitTime) ? writesEnded(waitTime) : everyWriteEnded(),
      ...[...running.keys()]
        .filter((child) => !writing.has(child))
        .map((child) => stopGit(child)),
    ]);
    const unfinished = [...writing.values()];
    await Promise.all([...running.keys()].map((child) => stopGit(child)));
    await Promise.all(stopping.values());
    const refsToClean = [
      ...shutdownRefs.splice(0),
      ...deferredRefLocks.splice(0).map((entry) => entry.ref),
    ];
    if (process.platform === 'win32') {
      await Promise.all([
        ...unfinished.map(removeIndexLock),
        ...refsToClean.map(removeRefLocks),
      ]);
    }
  } finally {
    shuttingDown--;
  }
}

async function removeIndexLock({ cwd, since }: Write): Promise<void> {
  const gitDir = await gitDirOf(cwd);
  if (gitDir !== undefined) {
    await removeLockSince(join(gitDir, 'index.lock'), since);
  }
}

const remoteRefsLockedIn = [
  join('refs', 'remotes'),
  join('refs', 'tags'),
  'reftable',
];

const localRefsLockedIn = [join('refs', 'heads')];

const lockedBesideRemoteRefs = [
  'packed-refs.lock',
  'shallow.lock',
  'config.lock',
];

const lockedBesideLocalRefs = [join('refs', 'stash.lock')];

async function removeRefLocks({
  cwd,
  since,
  localRefs,
}: RefWrite): Promise<void> {
  const gitDir = await gitDirOf(cwd);
  if (gitDir === undefined) {
    return;
  }
  const common = await commonDirOf(gitDir);
  const folders = localRefs
    ? [...remoteRefsLockedIn, ...localRefsLockedIn]
    : remoteRefsLockedIn;
  const beside = localRefs
    ? [...lockedBesideRemoteRefs, ...lockedBesideLocalRefs]
    : lockedBesideRemoteRefs;
  const inFolders = await Promise.all(
    folders.map(async (folder) =>
      (
        await fsPromises
          .readdir(join(common, folder), { recursive: true })
          .catch(() => [])
      )
        .filter((entry) => entry.endsWith('.lock'))
        .map((entry) => join(common, folder, entry)),
    ),
  );
  await Promise.all(
    [
      ...(localRefs ? [join(gitDir, 'HEAD.lock')] : []),
      ...beside.map((lock) => join(common, lock)),
      ...inFolders.flat(),
    ].map((lock) => removeLockSince(lock, since)),
  );
}

export function leftByStopped(lockedAt: number, since: number): boolean {
  return lockedAt >= since - 1000;
}

async function removeLockSince(lock: string, since: number): Promise<void> {
  const locked = await fsPromises.lstat(lock).catch(() => undefined);
  if (locked !== undefined && leftByStopped(locked.mtimeMs, since)) {
    await fsPromises
      .rm(lock, { force: true, maxRetries: 10 })
      .catch(() => undefined);
  }
}

type StoppableGit =
  | GitChild
  | Pick<
      ChildProcess,
      'pid' | 'exitCode' | 'signalCode' | 'stdout' | 'stderr' | 'kill'
    >;

export const stopping = new Map<StoppableGit, Promise<void>>();

const held = processHolderAt(koffiOnWindows());

export const inputEndWait = 1000;

export function stopGit(
  child: StoppableGit,
  platform = process.platform,
): Promise<void> {
  return stoppedOnce(child, () => endGit(child, platform));
}

export function stopGitByInput(child: GitChild): Promise<void> {
  return stoppedOnce(child, () => endedByInput(child));
}

function stoppedOnce(
  child: StoppableGit,
  stop: () => Promise<void>,
): Promise<void> {
  let stopped = stopping.get(child);
  if (stopped === undefined) {
    stopped = stop().finally(() => stopping.delete(child));
    stopping.set(child, stopped);
  }
  return stopped;
}

async function endedByInput(child: GitChild): Promise<void> {
  child.stdin.end();
  const closed = running.get(child);
  if (closed === undefined) {
    return;
  }
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<'late'>((resolve) => {
    timer = setTimeout(() => resolve('late'), inputEndWait);
  });
  try {
    if ((await Promise.race([closed, late])) === 'late') {
      await endGit(child, process.platform);
    }
  } finally {
    clearTimeout(timer);
  }
}

async function endGit(
  child: StoppableGit,
  platform: NodeJS.Platform,
): Promise<void> {
  const refsLeft =
    child instanceof GitChild &&
    child.exitCode === null &&
    child.signalCode === null
      ? writingRefs.get(child)
      : undefined;
  child.stdout?.destroy();
  child.stderr?.destroy();
  await (child instanceof GitChild
    ? child.stop()
    : stopTree(child, platform, held));
  if (refsLeft !== undefined && platform === 'win32') {
    if (shuttingDown > 0) {
      shutdownRefs.push(refsLeft);
    } else {
      const common = await commonDirFor(refsLeft.cwd);
      if (common === undefined) {
        return;
      }
      const excluding = child instanceof GitChild ? child : undefined;
      if (await hasOtherWriterFor(common, excluding)) {
        deferredRefLocks.push({ common, ref: refsLeft });
        if (
          shuttingDown === 0 &&
          !(await hasOtherWriterFor(common, excluding))
        ) {
          await flushDeferredRefLocks();
        }
      } else {
        await removeRefLocks(refsLeft);
      }
    }
  }
}
