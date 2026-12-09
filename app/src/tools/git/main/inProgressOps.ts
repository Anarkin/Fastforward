import * as path from 'node:path';
import { fsPromises as fs } from '../../../lib/main/files';
import type { InProgressKind, OperationStep } from '../shared/protocol';
import { runGit } from './run';

export const operationStatePaths = [
  'MERGE_HEAD',
  'rebase-merge',
  'rebase-apply/rebasing',
] as const;

export type FinishOperationResult =
  'done' | 'conflicts' | 'autostashConflicts' | 'hasConflicts' | 'inactive';

function exists(file: string): Promise<boolean> {
  return fs.access(file).then(
    () => true,
    () => false,
  );
}

export function inProgressFromStates(
  states: readonly boolean[],
): InProgressKind | undefined {
  const [hasMerge, hasRebaseMerge, hasRebaseApply] = states;
  if (hasRebaseMerge || hasRebaseApply) {
    return 'rebase';
  }
  return hasMerge ? 'merge' : undefined;
}

export async function readInProgressInDir(
  gitDir: string,
): Promise<InProgressKind | undefined> {
  const states = await Promise.all(
    operationStatePaths.map((file) => exists(path.join(gitDir, file))),
  );
  return inProgressFromStates(states);
}

export async function readInProgress(
  gitPath: string,
  root: string,
): Promise<InProgressKind | undefined> {
  const output = await runGit(
    gitPath,
    root,
    [
      'rev-parse',
      ...operationStatePaths.flatMap((file) => ['--git-path', file]),
    ],
    { okExitCodes: [0, 1] },
  );
  const paths = output.trim().split('\n');
  if (paths.length < operationStatePaths.length) {
    return undefined;
  }
  const states = await Promise.all(
    paths
      .slice(0, operationStatePaths.length)
      .map((file) => exists(path.resolve(root, file))),
  );
  return inProgressFromStates(states);
}

export async function hasUnmergedEntries(
  gitPath: string,
  root: string,
): Promise<boolean> {
  const output = await runGit(gitPath, root, ['ls-files', '-u', '-z']);
  return output !== '';
}

export async function finishOperation(
  gitPath: string,
  root: string,
  kind: InProgressKind,
  step: OperationStep,
): Promise<FinishOperationResult> {
  const active = await readInProgress(gitPath, root);
  if (active !== kind) {
    return 'inactive';
  }
  if (kind === 'merge') {
    if (step !== 'abort') {
      return 'inactive';
    }
    await runGit(gitPath, root, ['merge', '--abort'], {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
    });
    return 'done';
  }
  if (step === 'abort') {
    await runGit(gitPath, root, ['rebase', '--abort'], {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
    });
    return 'done';
  }
  if (step === 'continue' && (await hasUnmergedEntries(gitPath, root))) {
    return 'hasConflicts';
  }
  const flag = step === 'continue' ? '--continue' : '--skip';
  try {
    await runGit(gitPath, root, ['rebase', flag], {
      env: { GIT_EDITOR: ':' },
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      includeStdoutOnError: true,
    });
    return (await hasUnmergedEntries(gitPath, root))
      ? 'autostashConflicts'
      : 'done';
  } catch (error) {
    const unmerged = await hasUnmergedEntries(gitPath, root);
    if (unmerged && (await readInProgress(gitPath, root)) === 'rebase') {
      return 'conflicts';
    }
    if (unmerged) {
      return 'autostashConflicts';
    }
    throw error;
  }
}
