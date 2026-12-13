import { fsPromises as fs } from '../../../lib/main/files';
import * as path from 'node:path';
import type { InProgressKind, RefInfo, Tracking } from '../shared/protocol';
import { inProgressFromStates, operationStatePaths } from './inProgressOps';
import { runGit } from './run';
import { splitNul } from './splitNul';
import { listStashes, type Stash } from './stashes';

export interface Head {
  readonly name?: string;
  readonly commit?: string;
}

export interface Refs {
  readonly head: Head | undefined;
  readonly refs: readonly RefInfo[];
  readonly remotes: readonly string[];
  readonly inProgress: InProgressKind | undefined;
  readonly stashes: readonly Stash[];
  readonly dates: ReadonlyMap<string, number>;
  readonly shallow: string;
  readonly commitGraph: boolean;
}

export async function readRefs(gitPath: string, root: string): Promise<Refs> {
  const [
    { head, shallow, commitGraph, inProgress },
    { refs, dates },
    remotes,
    stashes,
  ] = await Promise.all([
    readHeadAndShallow(gitPath, root),
    listRefs(gitPath, root),
    listRemotes(gitPath, root),
    listStashes(gitPath, root),
  ]);
  return {
    head,
    refs: refs.map((ref) => withRemote(ref, remotes)),
    remotes,
    inProgress,
    stashes,
    dates,
    shallow,
    commitGraph,
  };
}

export async function readHead(
  gitPath: string,
  root: string,
): Promise<Head | undefined> {
  return (await headAndGitPaths(gitPath, root)).head;
}

async function readHeadAndShallow(
  gitPath: string,
  root: string,
): Promise<{
  head: Head | undefined;
  shallow: string;
  commitGraph: boolean;
  inProgress: InProgressKind | undefined;
}> {
  const { head, shallowFile, commitGraphFiles, operationFiles } =
    await headAndGitPaths(gitPath, root);
  const [shallow, graphs, states] = await Promise.all([
    fs.readFile(path.resolve(root, shallowFile), 'utf8').catch(() => ''),
    Promise.all(
      commitGraphFiles.map((file) =>
        fs.access(path.resolve(root, file)).then(
          () => true,
          () => false,
        ),
      ),
    ),
    Promise.all(
      operationFiles.map((file) =>
        fs.access(path.resolve(root, file)).then(
          () => true,
          () => false,
        ),
      ),
    ),
  ]);
  const inProgress = inProgressFromStates(states);
  return { head, shallow, commitGraph: graphs.includes(true), inProgress };
}

const commitGraphFiles = [
  'objects/info/commit-graph',
  'objects/info/commit-graphs/commit-graph-chain',
];

async function headAndGitPaths(
  gitPath: string,
  root: string,
): Promise<{
  head: Head | undefined;
  shallowFile: string;
  commitGraphFiles: string[];
  operationFiles: string[];
}> {
  const [branch, pathsAndHash] = await Promise.all([
    runGit(gitPath, root, ['symbolic-ref', '-q', 'HEAD'], {
      okExitCodes: [0, 1],
    }),
    runGit(
      gitPath,
      root,
      [
        'rev-parse',
        ...['shallow', ...commitGraphFiles, ...operationStatePaths].flatMap(
          (file) => ['--git-path', file],
        ),
        '--verify',
        '--quiet',
        'HEAD',
      ],
      { okExitCodes: [0, 1] },
    ),
  ]);
  const [shallowFile, ...rest] = pathsAndHash.trim().split('\n');
  const graphs = rest.slice(0, commitGraphFiles.length);
  const operations = rest.slice(
    commitGraphFiles.length,
    commitGraphFiles.length + operationStatePaths.length,
  );
  const hash = rest[commitGraphFiles.length + operationStatePaths.length];
  const ref = branch.trim();
  const name = ref.startsWith('refs/heads/')
    ? ref.slice('refs/heads/'.length)
    : undefined;
  return {
    head:
      name || hash
        ? {
            ...(name !== undefined && { name }),
            ...(hash !== undefined && { commit: hash }),
          }
        : undefined,
    shallowFile,
    commitGraphFiles: graphs,
    operationFiles: operations,
  };
}

function withRemote(ref: RefInfo, remotes: readonly string[]): RefInfo {
  if (ref.kind !== 'remote') {
    return ref;
  }
  const remote = remotes
    .filter((name) => ref.name.startsWith(`${name}/`))
    .reduce<string | undefined>(
      (longest, name) =>
        longest === undefined || name.length > longest.length ? name : longest,
      undefined,
    );
  return remote === undefined ? ref : { ...ref, remote };
}

const pushesAsked = 100;

export function upstreamName(full: string, short: string): string {
  return full.startsWith('refs/remotes/')
    ? full.slice('refs/remotes/'.length)
    : short;
}

async function listRefs(
  gitPath: string,
  root: string,
): Promise<{ refs: RefInfo[]; dates: Map<string, number> }> {
  const output = await runGit(gitPath, root, [
    'for-each-ref',
    '--format=%(refname)%00%(objectname)%00%(objecttype)%00%(*objectname)%00%(*objecttype)%00%(committerdate:unix)%00%(*committerdate:unix)%00%(symref)%00%(upstream)%00%(upstream:short)%00%(upstream:track,nobracket)%00%(push)',
    'refs/heads',
    'refs/remotes',
    'refs/tags',
  ]);
  const dates = new Map<string, number>();
  const pushed = new Map<string, string>();
  const refs = output.split('\n').flatMap((line): RefInfo[] => {
    const [
      refname,
      object,
      type,
      peeled,
      peeledType,
      date,
      peeledDate,
      symref,
      upstreamRef,
      upstreamShort,
      track,
      pushRef,
    ] = splitNul(line);
    if (!refname || !object || (peeled ? peeledType : type) !== 'commit') {
      return [];
    }
    const commit = peeled || object;
    dates.set(commit, Number(peeled ? peeledDate : date));
    if (refname.startsWith('refs/heads/')) {
      const name = refname.slice('refs/heads/'.length);
      const upstream =
        upstreamRef || upstreamShort
          ? upstreamName(upstreamRef ?? '', upstreamShort ?? '')
          : '';
      if (pushRef && upstreamRef && pushRef !== upstreamRef) {
        pushed.set(refname, pushRef);
      }
      return [
        upstream
          ? {
              kind: 'branch',
              name,
              commit,
              tracking: trackingOf(upstream, track),
            }
          : { kind: 'branch', name, commit },
      ];
    }
    if (refname.startsWith('refs/remotes/')) {
      const name = refname.slice('refs/remotes/'.length);
      return symref ? [] : [{ kind: 'remote', name, commit }];
    }
    return [{ kind: 'tag', name: refname.slice('refs/tags/'.length), commit }];
  });
  const pushes = await pushesApart(gitPath, root, pushed);
  return {
    refs: refs.map((ref) => {
      const push = ref.kind === 'branch' ? pushes.get(ref.name) : undefined;
      return push === undefined ? ref : { ...ref, push };
    }),
    dates,
  };
}

async function pushesApart(
  gitPath: string,
  root: string,
  pushed: ReadonlyMap<string, string>,
): Promise<ReadonlyMap<string, Tracking>> {
  if (pushed.size === 0) {
    return new Map();
  }
  const output = await runGit(gitPath, root, [
    'for-each-ref',
    '--format=%(refname)%00%(push:track,nobracket)',
    ...(pushed.size > pushesAsked ? ['refs/heads'] : pushed.keys()),
  ]);
  return new Map(
    output.split('\n').flatMap((line) => {
      const [refname = '', track = ''] = splitNul(line);
      const ref = pushed.get(refname);
      return ref === undefined
        ? []
        : [
            [
              refname.slice('refs/heads/'.length),
              trackingOf(upstreamName(ref, ref), track),
            ] as const,
          ];
    }),
  );
}

function trackingOf(upstream: string, track = ''): Tracking {
  if (track === 'gone') {
    return { upstream, gone: true };
  }
  const count = (pattern: RegExp) => Number(pattern.exec(track)?.[1] ?? 0);
  return {
    upstream,
    ahead: count(/ahead (\d+)/),
    behind: count(/behind (\d+)/),
  };
}

export async function listRemotes(
  gitPath: string,
  root: string,
): Promise<string[]> {
  return (await runGit(gitPath, root, ['remote'])).split('\n').filter(Boolean);
}
