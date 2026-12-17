import { gitErrorText } from '../../../lib/main/errorText';
import { upstreamName } from './refReads';
import {
  keepIgnoredFiles,
  keepUntrackedFiles,
  shortNameOf,
} from './overwrites';
import { runGit } from './run';
import { splitNul } from './splitNul';

export type Upstream =
  | { readonly kind: 'detached' }
  | { readonly kind: 'none'; readonly branch: string }
  | { readonly kind: 'gone'; readonly branch: string; readonly name: string }
  | {
      readonly kind: 'found';
      readonly branch: string;
      readonly ref: string;
      readonly name: string;
      readonly commit: string;
      readonly remote: string;
      readonly remoteRef: string;
    };

export async function readUpstream(
  gitPath: string,
  cwd: string,
  named?: string,
): Promise<Upstream> {
  const ref =
    named === undefined
      ? (
          await runGit(gitPath, cwd, ['symbolic-ref', '-q', 'HEAD'], {
            okExitCodes: [0, 1],
          })
        ).trim()
      : `refs/heads/${named}`;
  if (!ref.startsWith('refs/heads/')) {
    return { kind: 'detached' };
  }
  const branch = ref.slice('refs/heads/'.length);
  const [upstream = '', name = '', remote = '', remoteRef = ''] = splitNul(
    (
      await runGit(gitPath, cwd, [
        'for-each-ref',
        '--format=%(upstream)%00%(upstream:short)%00%(upstream:remotename)%00%(upstream:remoteref)',
        ref,
      ])
    ).trim(),
  );
  if (!upstream) {
    return { kind: 'none', branch };
  }
  const display = upstreamName(upstream, name);
  const commit = await commitOf(gitPath, cwd, upstream);
  return commit
    ? {
        kind: 'found',
        branch,
        ref: upstream,
        name: display,
        commit,
        remote,
        remoteRef,
      }
    : { kind: 'gone', branch, name: display };
}

export async function commitOf(
  gitPath: string,
  cwd: string,
  ref: string,
): Promise<string | undefined> {
  return (
    (
      await runGit(
        gitPath,
        cwd,
        [
          'rev-parse',
          '--verify',
          '--quiet',
          '--end-of-options',
          `${ref}^{commit}`,
        ],
        { okExitCodes: [0, 1] },
      )
    ).trim() || undefined
  );
}

export async function aheadBehind(
  gitPath: string,
  cwd: string,
  ref: string,
  upstream: string,
): Promise<{ ahead: number; behind: number }> {
  let output: string;
  try {
    output = await runGit(gitPath, cwd, [
      'rev-list',
      '--left-right',
      '--count',
      '--end-of-options',
      `${ref}...${upstream}`,
      '--',
    ]);
  } catch (error) {
    const exist = await Promise.all(
      [ref, upstream].map((name) =>
        runGit(
          gitPath,
          cwd,
          ['rev-parse', '--verify', '--quiet', '--end-of-options', name],
          { okExitCodes: [0, 1] },
        ).then((hash) => hash.trim() !== ''),
      ),
    );
    if (exist.every(Boolean)) {
      throw error;
    }
    return { ahead: 0, behind: 0 };
  }
  const [ahead, behind] = output.trim().split(/\s+/).map(Number);
  return { ahead: ahead || 0, behind: behind || 0 };
}

export async function fastForward(
  gitPath: string,
  cwd: string,
  ref: string,
): Promise<void> {
  await runGit(
    gitPath,
    cwd,
    ['merge', '--ff-only', '--no-overwrite-ignore', '--end-of-options', ref],
    {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      includeStdoutOnError: true,
    },
  );
}

export async function mergeUpstream(
  gitPath: string,
  cwd: string,
  ref: string,
): Promise<void> {
  await keepIgnoredFiles(gitPath, cwd, { kind: 'merge', target: ref });
  await runGit(
    gitPath,
    cwd,
    [
      'merge',
      '--no-ff',
      '--no-edit',
      '--no-overwrite-ignore',
      '--end-of-options',
      await shortNameOf(gitPath, cwd, ref),
    ],
    {
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      includeStdoutOnError: true,
    },
  );
}

export async function rebaseUpstream(
  gitPath: string,
  cwd: string,
  ref: string,
  autostash: boolean,
): Promise<void> {
  await keepIgnoredFiles(gitPath, cwd, { kind: 'rebase', target: ref });
  if (autostash) {
    await keepUntrackedFiles(gitPath, cwd, 'HEAD');
  }
  await runGit(
    gitPath,
    cwd,
    [
      'rebase',
      autostash ? '--autostash' : '--no-autostash',
      '--end-of-options',
      ref,
    ],
    {
      env: { GIT_EDITOR: ':' },
      runsUserCode: true,
      writes: true,
      writesRefs: true,
      includeStdoutOnError: true,
    },
  );
}

export type MovedBranch = 'moved' | 'inUse' | 'movedOn';

const branchInUse = /^fatal: refusing to fetch into branch /m;

const branchMovedOn = /\[rejected\][^\n]*\(non-fast-forward\)/;

export async function moveBranch(
  gitPath: string,
  cwd: string,
  branch: string,
  to: string,
): Promise<MovedBranch> {
  try {
    await runGit(
      gitPath,
      cwd,
      [
        'fetch',
        '--no-write-fetch-head',
        '--no-tags',
        '--no-prune',
        '--no-recurse-submodules',
        '--no-auto-maintenance',
        '--end-of-options',
        '.',
        `${to}:refs/heads/${branch}`,
      ],
      { writes: true, writesRefs: true },
    );
    return 'moved';
  } catch (error) {
    const said = gitErrorText(error);
    if (branchInUse.test(said)) {
      return 'inUse';
    }
    if (branchMovedOn.test(said)) {
      return 'movedOn';
    }
    throw error;
  }
}

export async function remoteDefaultBranches(
  gitPath: string,
  cwd: string,
): Promise<string[]> {
  const output = await runGit(gitPath, cwd, [
    'for-each-ref',
    '--format=%(refname)%00%(symref)',
    'refs/remotes/',
  ]);
  return output.split('\n').flatMap((line) => {
    const [refname, symref] = splitNul(line);
    return refname?.endsWith('/HEAD') && symref?.startsWith('refs/remotes/')
      ? [symref.slice('refs/remotes/'.length)]
      : [];
  });
}

export async function onNoRef(
  gitPath: string,
  cwd: string,
  commit: string,
): Promise<string[]> {
  const output = await runGit(gitPath, cwd, [
    'rev-list',
    '--not',
    '--branches',
    '--remotes',
    '--tags',
    'HEAD',
    '--not',
    '--end-of-options',
    commit,
    '--',
  ]);
  return output.split('\n').filter(Boolean);
}
