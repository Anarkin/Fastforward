import { join } from 'node:path';
import { fsPromises } from '../../../lib/main/files';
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
import { repositoryIgnoresCase } from './refOps';
import { runGit } from './run';
import { splitNul } from './splitNul';

const literalPathspecs: NodeJS.ProcessEnv = { GIT_LITERAL_PATHSPECS: '1' };
const trimmedByWindows = /[. ]$/;
const newFileModeMarker = Buffer.from('\nnew file mode ');
const gitlinkMode = '160000';

const sameName = (one: string, other: string, ignoreCase: boolean): boolean =>
  ignoreCase
    ? one.normalize('NFC').toLowerCase() ===
      other.normalize('NFC').toLowerCase()
    : one.normalize('NFC') === other.normalize('NFC');

const pathKey = (file: string, ignoreCase: boolean): string =>
  ignoreCase ? file.normalize('NFC').toLowerCase() : file.normalize('NFC');

function isUnderFolder(
  entry: string,
  folder: string,
  ignoreCase: boolean,
): boolean {
  return pathKey(entry, ignoreCase).startsWith(
    `${pathKey(folder, ignoreCase)}/`,
  );
}

class OnDiskNames {
  private readonly names = new Map<string, Promise<readonly string[]>>();

  constructor(
    private readonly root: string,
    private readonly ignoreCase: boolean,
  ) {}

  private namesIn(folder: string): Promise<readonly string[]> {
    let names = this.names.get(folder);
    if (names === undefined) {
      names = fsPromises
        .readdir(folder === '' ? this.root : repositoryFile(this.root, folder))
        .catch(() => []);
      this.names.set(folder, names);
    }
    return names;
  }

  async path(file: string): Promise<string> {
    let found = '';
    for (const part of file.split('/')) {
      const names = await this.namesIn(found);
      const name = names.includes(part)
        ? part
        : (names.find((each) => sameName(each, part, this.ignoreCase)) ?? part);
      found = found === '' ? name : `${found}/${name}`;
    }
    return found;
  }
}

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
  ignoreCase: boolean,
  onDisk: OnDiskNames,
  indexedEntries: () => Promise<readonly string[]>,
): Promise<string | undefined> {
  const parts = deleted.split('/');
  for (let length = 1; length <= parts.length; length++) {
    const at = parts.slice(0, length).join('/');
    const stats = await lstatIfThere(repositoryFile(root, at));
    if (stats === undefined) {
      return undefined;
    }
    if (length < parts.length && !stats.isDirectory()) {
      return leaving.has(pathKey(at, ignoreCase))
        ? undefined
        : await onDisk.path(at);
    }
    if (length === parts.length && stats.isDirectory()) {
      const atOnDisk = await onDisk.path(at);
      const nested = join(repositoryFile(root, atOnDisk), '.git');
      if ((await lstatIfThere(nested)) !== undefined) {
        return `${atOnDisk}/`;
      }
      const [ignored, others, tracked] = await Promise.all([
        runGit(
          gitPath,
          root,
          [
            'ls-files',
            '--others',
            '--ignored',
            '--exclude-standard',
            '-z',
            '--',
            atOnDisk,
          ],
          { env: literalPathspecs },
        ).then(splitNul),
        runGit(
          gitPath,
          root,
          ['ls-files', '--others', '--exclude-standard', '-z', '--', atOnDisk],
          { env: literalPathspecs },
        ).then(splitNul),
        indexedEntries(),
      ]);
      return (
        ignored.find(Boolean) ??
        others.find(
          (entry) =>
            entry !== '' &&
            (entry.endsWith('/') || !leaving.has(pathKey(entry, ignoreCase))),
        ) ??
        tracked.find(
          (entry) =>
            isUnderFolder(entry, at, ignoreCase) &&
            !leaving.has(pathKey(entry, ignoreCase)),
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
  knownIgnoreCase?: boolean,
  knownOnDisk?: OnDiskNames,
): Promise<void> {
  const deleted = entries.filter(
    ({ status, submodule }) => status === 'D' && !submodule,
  );
  if (deleted.length === 0) {
    return;
  }
  const ignoreCase =
    knownIgnoreCase ?? (await repositoryIgnoresCase(gitPath, root));
  const left = new Set(leaving.map((entry) => pathKey(entry, ignoreCase)));
  const onDisk = knownOnDisk ?? new OnDiskNames(root, ignoreCase);
  let indexed: Promise<readonly string[]> | undefined;
  const indexedEntries = () =>
    (indexed ??= runGit(gitPath, root, ['ls-files', '-z']).then((output) =>
      splitNul(output).filter(Boolean),
    ));
  for (const { path: file } of deleted) {
    const obstacle = await obstacleTo(
      gitPath,
      root,
      file,
      left,
      ignoreCase,
      onDisk,
      indexedEntries,
    );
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
  const ignoreCase = await repositoryIgnoresCase(gitPath, root);
  const onDisk = new OnDiskNames(root, ignoreCase);
  const droppedOnDisk = [
    ...new Set(
      await Promise.all([...droppedInIndex].map((file) => onDisk.path(file))),
    ),
  ];
  const droppedOnDiskKeys = new Set(
    droppedOnDisk.map((file) => pathKey(file, ignoreCase)),
  );
  const ignoredNow = await runScopedGit(
    gitPath,
    root,
    ['ls-files', '--others', '--ignored', '--exclude-standard', '-z'],
    droppedOnDisk,
  );
  const leaving = [
    ...addedInIndex,
    ...untracked.filter((entry) => !submodules.has(entry)),
    ...ignoredNow
      .flatMap(splitNul)
      .filter((entry) => droppedOnDiskKeys.has(pathKey(entry, ignoreCase))),
  ];
  const targets = await trashTargets(root, leaving);
  await refuseObstacles(
    gitPath,
    root,
    diffEntries,
    leaving,
    ignoreCase,
    onDisk,
  );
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
