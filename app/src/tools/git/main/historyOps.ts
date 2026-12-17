import type { MergeMode, RebaseMode, ResetMode } from '../shared/protocol';
import { hasUnmergedEntries, readInProgress } from './inProgressOps';
import {
  keepIgnoredFiles,
  keepUntrackedFiles,
  shortNameOf,
} from './overwrites';
import { runGit } from './run';

const alreadyUpToDate = /Already up to date\./i;
const rebaseUpToDate = /is up to date\./i;

const operationEnv: NodeJS.ProcessEnv = {
  LANGUAGE: 'C',
  GIT_EDITOR: ':',
};

export type MergeOutcome = 'merged' | 'upToDate' | 'squashed' | 'conflicts';

export type RebaseOutcome =
  'rebased' | 'upToDate' | 'conflicts' | 'autostashConflicts';

async function parentCount(
  gitPath: string,
  root: string,
  commit: string,
): Promise<number> {
  const output = await runGit(gitPath, root, [
    'rev-list',
    '--parents',
    '-n',
    '1',
    '--end-of-options',
    commit,
  ]);
  const tokens = output.trim().split(/\s+/).filter(Boolean);
  return Math.max(0, tokens.length - 1);
}

export async function mergeTarget(
  gitPath: string,
  root: string,
  refSpec: string,
  mode: MergeMode,
): Promise<MergeOutcome> {
  await keepIgnoredFiles(gitPath, root, { kind: 'merge', target: refSpec });
  const merged = await shortNameOf(gitPath, root, refSpec);
  const args =
    mode === 'squash'
      ? [
          'merge',
          '--ff',
          '--squash',
          '--no-overwrite-ignore',
          '--end-of-options',
          merged,
        ]
      : mode === 'no-ff'
        ? [
            'merge',
            '--no-ff',
            '--no-edit',
            '--no-overwrite-ignore',
            '--end-of-options',
            merged,
          ]
        : [
            'merge',
            '--ff',
            '--no-edit',
            '--no-overwrite-ignore',
            '--end-of-options',
            merged,
          ];
  try {
    const output = await runGit(gitPath, root, args, {
      runsUserCode: true,
      writes: true,
      writesRefs: mode !== 'squash',
      env: operationEnv,
      includeStdoutOnError: true,
    });
    if (alreadyUpToDate.test(output)) {
      return 'upToDate';
    }
    return mode === 'squash' ? 'squashed' : 'merged';
  } catch (error) {
    if (await hasUnmergedEntries(gitPath, root).catch(() => false)) {
      return 'conflicts';
    }
    throw error;
  }
}

export async function rebaseOnto(
  gitPath: string,
  root: string,
  refSpec: string,
  mode: RebaseMode,
): Promise<RebaseOutcome> {
  await keepIgnoredFiles(gitPath, root, { kind: 'rebase', target: refSpec });
  if (mode === 'autostash') {
    await keepUntrackedFiles(gitPath, root, 'HEAD');
  }
  const args = [
    'rebase',
    mode === 'autostash' ? '--autostash' : '--no-autostash',
    '--end-of-options',
    refSpec,
  ];
  try {
    const output = await runGit(gitPath, root, args, {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      env: operationEnv,
      includeStdoutOnError: true,
    });
    if (
      mode === 'autostash' &&
      (await hasUnmergedEntries(gitPath, root).catch(() => false))
    ) {
      return 'autostashConflicts';
    }
    return rebaseUpToDate.test(output) ? 'upToDate' : 'rebased';
  } catch (error) {
    const unmerged = await hasUnmergedEntries(gitPath, root).catch(() => false);
    if (unmerged) {
      if (
        (await readInProgress(gitPath, root).catch(() => undefined)) ===
        'rebase'
      ) {
        return 'conflicts';
      }
      if (mode === 'autostash') {
        return 'autostashConflicts';
      }
    }
    throw error;
  }
}

export async function cherryPickCommit(
  gitPath: string,
  root: string,
  commit: string,
): Promise<'picked' | 'conflicts'> {
  await keepIgnoredFiles(gitPath, root, { kind: 'pick', commit });
  const parents = await parentCount(gitPath, root, commit);
  const args = [
    'cherry-pick',
    ...(parents > 1 ? ['-m', '1'] : []),
    '--end-of-options',
    commit,
  ];
  try {
    await runGit(gitPath, root, args, {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      env: operationEnv,
      includeStdoutOnError: true,
    });
    return 'picked';
  } catch (error) {
    if (await hasUnmergedEntries(gitPath, root).catch(() => false)) {
      return 'conflicts';
    }
    throw error;
  }
}

export async function revertCommit(
  gitPath: string,
  root: string,
  commit: string,
): Promise<'reverted' | 'conflicts'> {
  await keepIgnoredFiles(gitPath, root, { kind: 'revert', commit });
  const parents = await parentCount(gitPath, root, commit);
  const args = [
    'revert',
    '--no-edit',
    ...(parents > 1 ? ['-m', '1'] : []),
    '--end-of-options',
    commit,
  ];
  try {
    await runGit(gitPath, root, args, {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      env: operationEnv,
      includeStdoutOnError: true,
    });
    return 'reverted';
  } catch (error) {
    if (await hasUnmergedEntries(gitPath, root).catch(() => false)) {
      return 'conflicts';
    }
    throw error;
  }
}

export async function resetToCommit(
  gitPath: string,
  root: string,
  commit: string,
  mode: ResetMode,
): Promise<void> {
  if (mode === 'hard') {
    await keepUntrackedFiles(gitPath, root, commit);
  }
  await runGit(
    gitPath,
    root,
    ['reset', `--${mode}`, '--end-of-options', commit],
    {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      env: { LANGUAGE: 'C' },
      includeStdoutOnError: true,
    },
  );
}
