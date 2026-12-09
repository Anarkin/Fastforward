import { strings } from '../../../lib/shared/strings';
import { headCommit } from './commitLookup';
import { repositoryFile } from './files';
import { lstatFollowingNoLink } from './fileStats';
import {
  checkedPaths,
  nulPathspecInput,
  rawFilePatch,
  unmergedSet,
  type ApplyLinesResult,
} from './indexOps';
import { patchBlobs, slicePatch, type LineSelection } from './patchSlice';
import { runGit } from './run';
import { splitNul } from './splitNul';

const literalPathspecs: NodeJS.ProcessEnv = { GIT_LITERAL_PATHSPECS: '1' };
const trimmedByWindows = /[. ]$/;
const newFileModeMarker = Buffer.from('\nnew file mode ');

export interface DiscardLinesAsk {
  readonly path: string;
  readonly selection: LineSelection;
  readonly blobs?:
    | {
        readonly old?: string | undefined;
        readonly new?: string | undefined;
      }
    | undefined;
}

export function binTrims(file: string, platform: NodeJS.Platform): boolean {
  return (
    platform === 'win32' &&
    file
      .split(/[\\/]/)
      .slice(1)
      .some(
        (part) => part !== '.' && part !== '..' && trimmedByWindows.test(part),
      )
  );
}

async function trashTargets(
  root: string,
  paths: readonly string[],
): Promise<readonly string[]> {
  const unique = [...new Set(paths)];
  const targets: string[] = [];
  for (const rel of unique) {
    if (rel === '' || rel.endsWith('/')) {
      continue;
    }
    const full = repositoryFile(root, rel);
    const exists = await lstatFollowingNoLink(root, full).catch(
      () => undefined,
    );
    if (exists === undefined) {
      continue;
    }
    if (binTrims(full, process.platform)) {
      throw new Error(strings.discard.binTrimsPath(rel));
    }
    targets.push(full);
  }
  return targets;
}

async function trashUntracked(
  root: string,
  paths: readonly string[],
  trashItem: (file: string) => Promise<void>,
): Promise<void> {
  const targets = await trashTargets(root, paths);
  for (const full of targets) {
    await trashItem(full);
  }
}

async function discardUnstagedScope(
  gitPath: string,
  root: string,
  scope: readonly string[] | undefined,
  trashItem: (file: string) => Promise<void>,
): Promise<void> {
  const tail = scope === undefined ? [] : ['--', ...scope];
  const [unmerged, modifiedRaw, untrackedRaw] = await Promise.all([
    unmergedSet(gitPath, root, scope),
    runGit(gitPath, root, ['diff', '--ours', '--name-only', '-z', ...tail], {
      env: literalPathspecs,
    }),
    runGit(
      gitPath,
      root,
      ['ls-files', '--others', '--exclude-standard', '-z', ...tail],
      { env: literalPathspecs },
    ),
  ]);
  const toRestore = splitNul(modifiedRaw).filter(
    (entry) => entry !== '' && !unmerged.has(entry),
  );
  const toTrash = splitNul(untrackedRaw).filter(
    (entry) => entry !== '' && !entry.endsWith('/') && !unmerged.has(entry),
  );
  const targets = await trashTargets(root, toTrash);
  for (const full of targets) {
    await trashItem(full);
  }
  if (toRestore.length > 0) {
    await runGit(
      gitPath,
      root,
      [
        'restore',
        '--worktree',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      {
        input: nulPathspecInput(toRestore),
        runsUserCode: true,
        writes: true,
        env: literalPathspecs,
      },
    );
  }
}

export async function discardUnstagedPaths(
  gitPath: string,
  root: string,
  paths: readonly string[],
  trashItem: (file: string) => Promise<void>,
): Promise<void> {
  const checked = checkedPaths(root, paths);
  if (checked.length === 0) {
    return;
  }
  await discardUnstagedScope(gitPath, root, checked, trashItem);
}

export async function discardAllUnstaged(
  gitPath: string,
  root: string,
  trashItem: (file: string) => Promise<void>,
): Promise<void> {
  await discardUnstagedScope(gitPath, root, undefined, trashItem);
}

export async function discardAllChanges(
  gitPath: string,
  root: string,
  trashItem: (file: string) => Promise<void>,
): Promise<void> {
  const [unmerged, head, untrackedRaw] = await Promise.all([
    unmergedSet(gitPath, root),
    headCommit(gitPath, root),
    runGit(gitPath, root, ['ls-files', '--others', '--exclude-standard', '-z']),
  ]);
  const untracked = splitNul(untrackedRaw).filter(
    (entry) => entry !== '' && !entry.endsWith('/') && !unmerged.has(entry),
  );
  if (head === undefined) {
    const indexedRaw = await runGit(gitPath, root, ['ls-files', '-z']);
    const indexed = splitNul(indexedRaw).filter(
      (entry) => entry !== '' && !unmerged.has(entry),
    );
    const targets = await trashTargets(root, [...indexed, ...untracked]);
    if (unmerged.size === 0) {
      await runGit(gitPath, root, ['read-tree', '--empty'], { writes: true });
    } else if (indexed.length > 0) {
      await runGit(
        gitPath,
        root,
        [
          'rm',
          '-rf',
          '--cached',
          '--quiet',
          '--ignore-unmatch',
          '--pathspec-from-file=-',
          '--pathspec-file-nul',
        ],
        {
          input: nulPathspecInput(indexed),
          writes: true,
          env: literalPathspecs,
        },
      );
    }
    for (const full of targets) {
      await trashItem(full);
    }
    return;
  }

  const [addedRaw, addedHeadRaw, cachedRaw, worktreeRaw] = await Promise.all([
    runGit(gitPath, root, [
      'diff',
      '--cached',
      '--no-renames',
      '--diff-filter=A',
      '--name-only',
      '-z',
    ]),
    runGit(gitPath, root, [
      'diff',
      '--no-renames',
      '--diff-filter=A',
      '--name-only',
      '-z',
      'HEAD',
    ]),
    runGit(gitPath, root, [
      'diff',
      '--cached',
      '--no-renames',
      '--name-only',
      '-z',
    ]),
    runGit(gitPath, root, [
      'diff',
      '--no-renames',
      '--name-only',
      '-z',
      'HEAD',
    ]),
  ]);
  const addedInIndex = new Set(
    [...splitNul(addedRaw), ...splitNul(addedHeadRaw)].filter(
      (entry) => entry !== '' && !unmerged.has(entry),
    ),
  );
  const inHeadChanged = [
    ...new Set([...splitNul(cachedRaw), ...splitNul(worktreeRaw)]),
  ].filter(
    (entry) => entry !== '' && !unmerged.has(entry) && !addedInIndex.has(entry),
  );
  const targets = await trashTargets(root, [...addedInIndex, ...untracked]);
  if (addedInIndex.size > 0) {
    await runGit(
      gitPath,
      root,
      [
        'rm',
        '-rf',
        '--cached',
        '--quiet',
        '--ignore-unmatch',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      {
        input: nulPathspecInput([...addedInIndex]),
        writes: true,
        env: literalPathspecs,
      },
    );
  }
  for (const full of targets) {
    await trashItem(full);
  }
  if (inHeadChanged.length > 0) {
    await runGit(
      gitPath,
      root,
      [
        'restore',
        '--source=HEAD',
        '--staged',
        '--worktree',
        '--pathspec-from-file=-',
        '--pathspec-file-nul',
      ],
      {
        input: nulPathspecInput(inHeadChanged),
        runsUserCode: true,
        writes: true,
        env: literalPathspecs,
      },
    );
  }
}

export async function discardLineSelection(
  gitPath: string,
  root: string,
  ask: DiscardLinesAsk,
  trashItem: (file: string) => Promise<void>,
): Promise<ApplyLinesResult> {
  repositoryFile(root, ask.path);
  const raw = await rawFilePatch(
    gitPath,
    root,
    ask.path,
    undefined,
    'unstaged',
  );
  if (raw === undefined || raw.length === 0) {
    return ask.blobs !== undefined ? 'stale' : 'empty';
  }
  if (ask.blobs !== undefined) {
    const actual = patchBlobs(raw);
    if (
      actual === undefined ||
      actual.old !== ask.blobs.old ||
      actual.new !== ask.blobs.new
    ) {
      return 'stale';
    }
  }
  const sliced = slicePatch(raw, ask.selection, true);
  if (sliced === undefined) {
    return 'empty';
  }
  const tracked = await runGit(
    gitPath,
    root,
    ['ls-files', '-z', '--', ask.path],
    {
      env: literalPathspecs,
    },
  );
  if (tracked === '' && sliced.includes(newFileModeMarker)) {
    await trashUntracked(root, [ask.path], trashItem);
    return 'applied';
  }
  await runGit(
    gitPath,
    root,
    ['apply', '--reverse', '--unidiff-zero', '--whitespace=nowarn', '-'],
    { input: sliced, writes: true },
  );
  return 'applied';
}
