import { gitErrorText } from '../../../lib/main/errorText';
import { runGit } from './run';

const worktreeEnv: NodeJS.ProcessEnv = { LANGUAGE: 'C' };
const dirtyWorktreeError = /contains modified or untracked files/i;

export type WorktreeAddPlan =
  | {
      readonly kind: 'existing';
      readonly target: string;
      readonly branch: string;
    }
  | {
      readonly kind: 'new';
      readonly target: string;
      readonly branch: string;
      readonly startPoint: string;
      readonly track: boolean;
    }
  | {
      readonly kind: 'detach';
      readonly target: string;
      readonly commit: string;
    };

export async function addWorktree(
  gitPath: string,
  repository: string,
  plan: WorktreeAddPlan,
): Promise<void> {
  const args =
    plan.kind === 'existing'
      ? ['worktree', 'add', '--no-guess-remote', '--', plan.target, plan.branch]
      : plan.kind === 'new'
        ? [
            'worktree',
            'add',
            plan.track ? '--track' : '--no-track',
            '-b',
            plan.branch,
            '--',
            plan.target,
            plan.startPoint,
          ]
        : ['worktree', 'add', '--detach', '--', plan.target, plan.commit];
  await runGit(gitPath, repository, args, {
    runsUserCode: true,
    writes: true,
    writesRefs: true,
    env: worktreeEnv,
    includeStdoutOnError: true,
  });
}

export async function removeWorktree(
  gitPath: string,
  cwd: string,
  targetRoot: string,
  force: boolean,
  gitDir?: string,
): Promise<'removed' | 'dirty'> {
  const args = [
    ...(gitDir !== undefined ? [`--git-dir=${gitDir}`] : []),
    'worktree',
    'remove',
    ...(force ? ['--force'] : []),
    '--',
    targetRoot,
  ];
  try {
    await runGit(gitPath, cwd, args, {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      env: worktreeEnv,
      includeStdoutOnError: true,
    });
    return 'removed';
  } catch (error) {
    if (!force && dirtyWorktreeError.test(gitErrorText(error))) {
      return 'dirty';
    }
    throw error;
  }
}
