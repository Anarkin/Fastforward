import { unquotePath } from '../../../components/diff/shared/unquotePath';
import { gitErrorText } from '../../../lib/main/errorText';
import type { StashMode } from '../shared/protocol';
import { headCommit } from './commitLookup';
import { hasUnmergedEntries, readInProgress } from './inProgressOps';
import {
  keepIgnoredFilesAtStashBase,
  keepIgnoredFilesForReset,
  keepUntrackedFiles,
} from './overwrites';
import { runGit } from './run';

export interface CreateStashAsk {
  readonly mode: StashMode;
  readonly message?: string | undefined;
  readonly includeUntracked: boolean;
  readonly keepIndex: boolean;
}

const trackedOverwrite =
  /Your local changes to the following files would be overwritten by checkout/i;

const untrackedOverwrite =
  /The following untracked working tree files would be (?:overwritten|removed) by checkout|Updating the following directories would lose untracked files in them/i;

const nothingToStash = /No local changes to save/i;

const pathChunkSize = 100;

function collidingPaths(said: string): string[] {
  const lines = said.split(/\r?\n/);
  const paths: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    if (!untrackedOverwrite.test(lines[index])) {
      continue;
    }
    let collected = false;
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next];
      if (line.startsWith('\t')) {
        const file = unquotePath(line.slice(1));
        if (file !== '') {
          paths.push(file);
          collected = true;
        }
      } else if (collected) {
        index = next - 1;
        break;
      }
    }
  }
  return paths;
}

async function hasIgnoredIn(
  gitPath: string,
  root: string,
  paths: readonly string[],
): Promise<boolean | undefined> {
  for (let start = 0; start < paths.length; start += pathChunkSize) {
    const output = await runGit(
      gitPath,
      root,
      [
        'ls-files',
        '--others',
        '--ignored',
        '--exclude-standard',
        '-z',
        '--',
        ...paths.slice(start, start + pathChunkSize),
      ],
      { okExitCodes: [0, 1] },
    ).catch(() => undefined);
    if (output === undefined) {
      return undefined;
    }
    if (output !== '') {
      return true;
    }
  }
  return false;
}

export async function isStashableDirtyCheckout(
  gitPath: string,
  root: string,
  error: unknown,
): Promise<boolean> {
  const said = gitErrorText(error);
  const tracked = trackedOverwrite.test(said);
  const untracked = untrackedOverwrite.test(said);
  if (!tracked && !untracked) {
    return false;
  }
  const [head, inProgress, conflicted] = await Promise.all([
    headCommit(gitPath, root).catch(() => undefined),
    readInProgress(gitPath, root).catch(() => undefined),
    hasUnmergedEntries(gitPath, root).catch(() => true),
  ]);
  if (head === undefined || inProgress !== undefined || conflicted) {
    return false;
  }
  if (!untracked) {
    return true;
  }
  const paths = [...new Set(collidingPaths(said))];
  if (paths.length === 0) {
    return false;
  }
  return (await hasIgnoredIn(gitPath, root, paths)) === false;
}

export async function pushStash(
  gitPath: string,
  root: string,
  { mode, message, includeUntracked, keepIndex }: CreateStashAsk,
): Promise<'saved' | 'nothing'> {
  if (mode !== 'staged') {
    if (includeUntracked) {
      await keepIgnoredFilesForReset(gitPath, root, 'HEAD');
    } else {
      await keepUntrackedFiles(gitPath, root, 'HEAD');
    }
  }
  const args = ['stash', 'push'];
  if (mode === 'staged') {
    args.push('--staged');
  } else {
    if (includeUntracked) {
      args.push('--include-untracked');
    }
    if (keepIndex) {
      args.push('--keep-index');
    }
  }
  const trimmed = message?.trim() ?? '';
  if (trimmed !== '') {
    args.push(`--message=${trimmed}`);
  }
  const output = await runGit(gitPath, root, args, {
    runsUserCode: true,
    writes: true,
    writesRefs: true,
    env: { LANGUAGE: 'C' },
    includeStdoutOnError: true,
  });
  return nothingToStash.test(output) ? 'nothing' : 'saved';
}

export async function applyOrPopStash(
  gitPath: string,
  root: string,
  stashRef: string,
  drop: boolean,
  options: { readonly index?: boolean } = {},
): Promise<'applied' | 'conflicts'> {
  const args = [
    'stash',
    drop ? 'pop' : 'apply',
    ...(options.index === true ? ['--index'] : []),
    '--end-of-options',
    stashRef,
  ];
  try {
    await runGit(gitPath, root, args, {
      runsUserCode: true,
      writes: true,
      writesRefs: drop,
      env: { LANGUAGE: 'C' },
      includeStdoutOnError: true,
    });
    return 'applied';
  } catch (error) {
    if (await hasUnmergedEntries(gitPath, root).catch(() => false)) {
      return 'conflicts';
    }
    throw error;
  }
}

export async function createBranchFromStash(
  gitPath: string,
  root: string,
  name: string,
  stashRef: string,
): Promise<void> {
  await keepIgnoredFilesAtStashBase(gitPath, root, stashRef);
  await runGit(
    gitPath,
    root,
    ['stash', 'branch', '--end-of-options', name, stashRef],
    {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      env: { LANGUAGE: 'C' },
      includeStdoutOnError: true,
    },
  );
}

export async function dropStashEntry(
  gitPath: string,
  root: string,
  stashRef: string,
): Promise<void> {
  await runGit(gitPath, root, ['stash', 'drop', '--end-of-options', stashRef], {
    writes: true,
    writesRefs: true,
    env: { LANGUAGE: 'C' },
  });
}
