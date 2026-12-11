import { strings } from '../../../lib/shared/strings';
import { headCommit } from './commitLookup';
import { repositoryFile } from './files';
import { lstatFollowingNoLink } from './fileStats';
import {
  checkedPaths,
  hasUnsafeLineEncoding,
  nulPathspecInput,
  rawFilePatch,
  runScopedGit,
  unmergedSet,
  type ApplyLinesResult,
} from './indexOps';
import { patchBlobs, slicePatch, type LineSelection } from './patchSlice';
import { runGit } from './run';
import { splitNul } from './splitNul';

const literalPathspecs: NodeJS.ProcessEnv = { GIT_LITERAL_PATHSPECS: '1' };
const trimmedByWindows = /[. ]$/;
const newFileModeMarker = Buffer.from('\nnew file mode ');
const gitlinkMode = '160000';

interface RawDiffEntry {
  readonly path: string;
  readonly status: string;
  readonly submodule: boolean;
}

function parseRawDiffZ(output: string): RawDiffEntry[] {
  const parts = splitNul(output);
  const entries: RawDiffEntry[] = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const header = parts[i];
    const file = parts[i + 1];
    if (!header.startsWith(':') || file === '') {
      continue;
    }
    const [oldMode, newMode, , , status = ''] = header.slice(1).split(' ');
    entries.push({
      path: file,
      status,
      submodule: oldMode === gitlinkMode || newMode === gitlinkMode,
    });
  }
  return entries;
}

function parseStagedZ(output: string): {
  readonly files: string[];
  readonly submodules: Set<string>;
} {
  const files = new Set<string>();
  const submodules = new Set<string>();
  for (const entry of splitNul(output)) {
    const tab = entry.indexOf('\t');
    if (tab === -1) {
      continue;
    }
    const file = entry.slice(tab + 1);
    if (file === '') {
      continue;
    }
    const mode = entry.slice(0, entry.indexOf(' '));
    if (mode === gitlinkMode) {
      submodules.add(file);
    } else {
      files.add(file);
    }
  }
  return { files: [...files], submodules };
}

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
    if (exists === undefined || exists.isDirectory()) {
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
  const [unmerged, modifiedOutputs, untrackedOutputs] = await Promise.all([
    unmergedSet(gitPath, root, scope),
    runScopedGit(
      gitPath,
      root,
      ['diff', '--ours', '--no-renames', '--raw', '-z'],
      scope,
    ),
    runScopedGit(
      gitPath,
      root,
      ['ls-files', '--others', '--exclude-standard', '-z'],
      scope,
    ),
  ]);
  const modifiedEntries = modifiedOutputs.flatMap(parseRawDiffZ);
  const submodules = new Set(
    modifiedEntries
      .filter((entry) => entry.submodule)
      .map((entry) => entry.path),
  );
  const toRestore = [
    ...new Set(
      modifiedEntries
        .filter(
          (entry) =>
            !entry.submodule &&
            !submodules.has(entry.path) &&
            !unmerged.has(entry.path),
        )
        .map((entry) => entry.path),
    ),
  ];
  const toTrash = [
    ...new Set(
      untrackedOutputs
        .flatMap(splitNul)
        .filter(
          (entry) =>
            entry !== '' &&
            !entry.endsWith('/') &&
            !unmerged.has(entry) &&
            !submodules.has(entry),
        ),
    ),
  ];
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
    const stagedRaw = await runGit(gitPath, root, [
      'ls-files',
      '--stage',
      '-z',
    ]);
    const staged = parseStagedZ(stagedRaw);
    const indexed = staged.files.filter(
      (entry) => !unmerged.has(entry) && !staged.submodules.has(entry),
    );
    const safeUntracked = untracked.filter(
      (entry) => !staged.submodules.has(entry),
    );
    const targets = await trashTargets(root, [...indexed, ...safeUntracked]);
    if (unmerged.size === 0 && staged.submodules.size === 0) {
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

  const [cachedRaw, worktreeRaw] = await Promise.all([
    runGit(gitPath, root, ['diff', '--cached', '--no-renames', '--raw', '-z']),
    runGit(gitPath, root, ['diff', '--no-renames', '--raw', '-z', 'HEAD']),
  ]);
  const diffEntries = [
    ...parseRawDiffZ(cachedRaw),
    ...parseRawDiffZ(worktreeRaw),
  ];
  const submodules = new Set(
    diffEntries.filter((entry) => entry.submodule).map((entry) => entry.path),
  );
  const addedInIndex = new Set(
    diffEntries
      .filter(
        (entry) =>
          entry.status === 'A' &&
          !entry.submodule &&
          !submodules.has(entry.path) &&
          !unmerged.has(entry.path),
      )
      .map((entry) => entry.path),
  );
  const inHeadChanged = [
    ...new Set(
      diffEntries
        .filter(
          (entry) =>
            !entry.submodule &&
            !submodules.has(entry.path) &&
            !unmerged.has(entry.path) &&
            !addedInIndex.has(entry.path),
        )
        .map((entry) => entry.path),
    ),
  ];
  const safeUntracked = untracked.filter((entry) => !submodules.has(entry));
  const targets = await trashTargets(root, [...addedInIndex, ...safeUntracked]);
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
  if (await hasUnsafeLineEncoding(gitPath, root, raw, 'unstaged', ask.path)) {
    return 'empty';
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
