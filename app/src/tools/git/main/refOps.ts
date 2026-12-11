import { gitErrorText } from '../../../lib/main/errorText';
import { runGit } from './run';

const unmergedBranch = /is not fully merged/i;

export async function commitExists(
  gitPath: string,
  root: string,
  commit: string,
): Promise<boolean> {
  const output = await runGit(
    gitPath,
    root,
    ['rev-parse', '--verify', '--quiet', `${commit}^{commit}`],
    { okExitCodes: [0, 1] },
  );
  return output.trim() !== '';
}

export async function repositoryIgnoresCase(
  gitPath: string,
  root: string,
): Promise<boolean> {
  const output = await runGit(
    gitPath,
    root,
    ['config', '--type=bool', '--get', 'core.ignorecase'],
    { okExitCodes: [0, 1] },
  );
  return output.trim() === 'true';
}

export async function createBranchAt(
  gitPath: string,
  root: string,
  name: string,
  commit: string,
  checkout: boolean,
): Promise<void> {
  if (checkout) {
    await runGit(
      gitPath,
      root,
      [
        'switch',
        '-q',
        '--no-overwrite-ignore',
        '--no-track',
        '-c',
        name,
        '--end-of-options',
        commit,
      ],
      {
        runsUserCode: true,
        writes: true,
        writesRefs: true,
        env: { LANGUAGE: 'C' },
      },
    );
    return;
  }
  await runGit(
    gitPath,
    root,
    ['branch', '--no-track', '--end-of-options', name, commit],
    { writes: true, writesRefs: true },
  );
}

export async function renameLocalBranch(
  gitPath: string,
  root: string,
  from: string,
  to: string,
  caseOnly = false,
): Promise<void> {
  await runGit(
    gitPath,
    root,
    ['branch', caseOnly ? '-M' : '-m', '--end-of-options', from, to],
    {
      writes: true,
      writesRefs: true,
    },
  );
}

export async function deleteLocalBranch(
  gitPath: string,
  root: string,
  name: string,
  force: boolean,
): Promise<'deleted' | 'unmerged'> {
  try {
    await runGit(
      gitPath,
      root,
      ['branch', force ? '-D' : '-d', '--end-of-options', name],
      { writes: true, writesRefs: true, env: { LANGUAGE: 'C' } },
    );
    return 'deleted';
  } catch (error) {
    if (!force && unmergedBranch.test(gitErrorText(error))) {
      return 'unmerged';
    }
    throw error;
  }
}

export async function createLocalTag(
  gitPath: string,
  root: string,
  name: string,
  commit: string,
  message?: string,
): Promise<void> {
  const annotated = message !== undefined && message.trim() !== '';
  if (annotated) {
    await runGit(
      gitPath,
      root,
      [
        'tag',
        '-a',
        '--cleanup=verbatim',
        '-F',
        '-',
        '--end-of-options',
        name,
        commit,
      ],
      {
        input: message,
        env: { GIT_EDITOR: ':' },
        runsUserCode: true,
        writes: true,
        writesRefs: true,
        includeStdoutOnError: true,
      },
    );
    return;
  }
  await runGit(
    gitPath,
    root,
    ['tag', '--no-sign', '--end-of-options', name, commit],
    { writes: true, writesRefs: true },
  );
}

export async function deleteLocalTag(
  gitPath: string,
  root: string,
  name: string,
): Promise<void> {
  await runGit(gitPath, root, ['tag', '-d', '--end-of-options', name], {
    writes: true,
    writesRefs: true,
  });
}
