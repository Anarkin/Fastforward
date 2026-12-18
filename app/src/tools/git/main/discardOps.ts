import { join } from 'node:path';
import { SentenceError } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { saveFile } from '../../../lib/main/fileSaving';
import { headCommit } from './commitLookup';
import { maxFileSize, readRegularFile, repositoryFile } from './files';
import { lstatFollowingNoLink, lstatIfThere } from './fileStats';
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
      throw new SentenceError(strings.discard.binTrimsPath(rel));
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

async function droppedFromIndex(
  gitPath: string,
  root: string,
  paths: readonly string[],
): Promise<void> {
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
    { input: nulPathspecInput(paths), writes: true, env: literalPathspecs },
  );
}

async function obstacleTo(
  gitPath: string,
  root: string,
  deleted: string,
  leaving: ReadonlySet<string>,
): Promise<string | undefined> {
  const parts = deleted.split('/');
  for (let length = 1; length <= parts.length; length++) {
    const at = parts.slice(0, length).join('/');
    const stats = await lstatIfThere(repositoryFile(root, at));
    if (stats === undefined) {
      return undefined;
    }
    if (length < parts.length && !stats.isDirectory()) {
      return leaving.has(at) ? undefined : at;
    }
    if (length === parts.length && stats.isDirectory()) {
      const nested = join(repositoryFile(root, at), '.git');
      if ((await lstatIfThere(nested)) !== undefined) {
        return `${at}/`;
      }
      const [ignored, others] = await Promise.all(
        [['--ignored', '--exclude-standard'], ['--exclude-standard']].map(
          async (which) =>
            splitNul(
              await runGit(
                gitPath,
                root,
                ['ls-files', '--others', ...which, '-z', '--', at],
                { env: literalPathspecs },
              ),
            ),
        ),
      );
      return (
        ignored.find(Boolean) ??
        others.find(
          (entry) =>
            entry !== '' && (entry.endsWith('/') || !leaving.has(entry)),
        )
      );
    }
  }
  return undefined;
}

async function refuseObstacles(
  gitPath: string,
  root: string,
  entries: readonly RawDiffEntry[],
  leaving: readonly string[],
): Promise<void> {
  const left = new Set(leaving);
  for (const { path: file, status, submodule } of entries) {
    if (status !== 'D' || submodule) {
      continue;
    }
    const obstacle = await obstacleTo(gitPath, root, file, left);
    if (obstacle !== undefined) {
      throw new SentenceError(strings.discard.inTheWay(file, obstacle));
    }
  }
}

async function discardUnstagedScope(
  gitPath: string,
  root: string,
  scope: readonly string[] | undefined,
  trashItem: (file: string) => Promise<void>,
  exact = false,
): Promise<void> {
  const exactSet = exact && scope !== undefined ? new Set(scope) : undefined;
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
  const modifiedEntries = modifiedOutputs
    .flatMap(parseRawDiffZ)
    .filter((entry) => exactSet === undefined || exactSet.has(entry.path));
  const submodules = new Set(
    modifiedEntries
      .filter((entry) => entry.submodule)
      .map((entry) => entry.path),
  );
  const changed = modifiedEntries.filter(
    (entry) =>
      !entry.submodule &&
      !submodules.has(entry.path) &&
      !unmerged.has(entry.path),
  );
  const newInIndex = new Set(
    changed.filter(({ status }) => status === 'A').map((entry) => entry.path),
  );
  const toRestore = [
    ...new Set(
      changed
        .map((entry) => entry.path)
        .filter((each) => !newInIndex.has(each)),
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
            !submodules.has(entry) &&
            (exactSet === undefined || exactSet.has(entry)),
        ),
    ),
  ];
  const targets = await trashTargets(root, [...toTrash, ...newInIndex]);
  await refuseObstacles(gitPath, root, changed, toTrash);
  if (newInIndex.size > 0) {
    await droppedFromIndex(gitPath, root, [...newInIndex]);
  }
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
  options: { readonly exact?: boolean } = {},
): Promise<void> {
  const checked = checkedPaths(root, paths);
  if (checked.length === 0) {
    return;
  }
  await discardUnstagedScope(
    gitPath,
    root,
    checked,
    trashItem,
    options.exact === true,
  );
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
      await droppedFromIndex(gitPath, root, indexed);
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
  const changedHere = new Set(inHeadChanged);
  const droppedInIndex = new Set(
    parseRawDiffZ(cachedRaw)
      .filter(
        ({ path: file, status }) => status === 'D' && changedHere.has(file),
      )
      .map((entry) => entry.path),
  );
  const ignoredNow = await runScopedGit(
    gitPath,
    root,
    ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'],
    [...droppedInIndex],
  );
  const leaving = [
    ...addedInIndex,
    ...untracked.filter((entry) => !submodules.has(entry)),
    ...ignoredNow
      .flatMap(splitNul)
      .filter((entry) => droppedInIndex.has(entry)),
  ];
  const targets = await trashTargets(root, leaving);
  await refuseObstacles(gitPath, root, diffEntries, leaving);
  if (addedInIndex.size > 0) {
    await droppedFromIndex(gitPath, root, [...addedInIndex]);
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

type OneEnding = '\n' | '\r\n';

function oneEndingOf(text: string): OneEnding | undefined {
  const lines = text.split('\n').length - 1;
  const returns = text.split('\r\n').length - 1;
  return lines === 0
    ? undefined
    : returns === 0
      ? '\n'
      : returns === lines
        ? '\r\n'
        : undefined;
}

async function keepingLineEndings(
  file: string,
  change: () => Promise<unknown>,
): Promise<void> {
  const textOf = async () =>
    (await readRegularFile(file, maxFileSize))?.toString('latin1') ?? '';
  const before = oneEndingOf(await textOf());
  await change();
  if (before === undefined) {
    return;
  }
  const text = await textOf();
  if (text === '') {
    return;
  }
  const kept = text.replaceAll(/\r?\n/g, before);
  if (kept !== text) {
    await saveFile(file, Buffer.from(kept, 'latin1'));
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
  if (await hasUnsafeLineEncoding(gitPath, root, raw, 'unstaged', ask.path)) {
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
  if (sliced.includes(newFileModeMarker)) {
    if (tracked !== '') {
      await droppedFromIndex(gitPath, root, [ask.path]);
    }
    await trashUntracked(root, [ask.path], trashItem);
    return 'applied';
  }
  const apply = () =>
    runGit(
      gitPath,
      root,
      ['apply', '--reverse', '--unidiff-zero', '--whitespace=nowarn', '-'],
      { input: sliced, writes: true },
    );
  if (sliced.includes('\r\n')) {
    await apply();
  } else {
    await keepingLineEndings(repositoryFile(root, ask.path), apply);
  }
  return 'applied';
}
