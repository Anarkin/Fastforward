import { diffArgs } from '../../../components/diff/main/args';
import { systemCodePage } from '../../../components/encodings/main/codePages';
import { decodedText } from '../../../components/encodings/main/encodingDetection';
import type { ChangeArea } from '../shared/protocol';
import { headCommit } from './commitLookup';
import { mayNeedDecoding } from './decodedPatch';
import {
  maxFileSize,
  readBoundedRepositoryFile,
  repositoryFile,
} from './files';
import { lstatFollowingNoLink } from './fileStats';
import { blobOf, readObjects } from './objects';
import { patchBlobs, slicePatch, type LineSelection } from './patchSlice';
import { headerOf } from './patchText';
import { runGit, runGitBytes } from './run';
import { splitNul } from './splitNul';

const literalPathspecs: NodeJS.ProcessEnv = { GIT_LITERAL_PATHSPECS: '1' };
const sectionSplit = Buffer.from('\ndiff --git ');
const defaultScopeArgBudget = 16_000;

function windowsArgLength(arg: string): number {
  let extra = 3;
  for (let i = 0; i < arg.length; i++) {
    const ch = arg[i];
    if (ch === '"' || ch === '\\') {
      extra++;
    }
  }
  return arg.length + extra;
}

export function chunkPathArgs(
  paths: readonly string[],
  budget = defaultScopeArgBudget,
): string[][] {
  if (paths.length === 0) {
    return [];
  }
  const chunks: string[][] = [];
  let current: string[] = [];
  let size = 0;
  for (const entry of paths) {
    const cost = windowsArgLength(entry);
    if (current.length > 0 && size + cost > budget) {
      chunks.push(current);
      current = [entry];
      size = cost;
    } else {
      current.push(entry);
      size += cost;
    }
  }
  if (current.length > 0) {
    chunks.push(current);
  }
  return chunks;
}

export async function runScopedGit(
  gitPath: string,
  root: string,
  baseArgs: readonly string[],
  scope: readonly string[] | undefined,
  budget = defaultScopeArgBudget,
): Promise<string[]> {
  if (scope === undefined) {
    return [await runGit(gitPath, root, baseArgs, { env: literalPathspecs })];
  }
  const outputs: string[] = [];
  for (const chunk of chunkPathArgs(scope, budget)) {
    outputs.push(
      await runGit(gitPath, root, [...baseArgs, '--', ...chunk], {
        env: literalPathspecs,
      }),
    );
  }
  return outputs;
}

export function checkedPaths(cwd: string, paths: readonly string[]): string[] {
  const checked: string[] = [];
  for (const entry of paths) {
    if (entry === '' || entry.endsWith('/')) {
      const trimmed = entry.replace(/\/+$/, '');
      if (trimmed === '') {
        continue;
      }
      repositoryFile(cwd, trimmed);
      checked.push(trimmed);
    } else {
      repositoryFile(cwd, entry);
      checked.push(entry);
    }
  }
  return checked;
}

export async function stageAll(gitPath: string, root: string): Promise<void> {
  await runGit(gitPath, root, ['add', '-A', '--', '.'], {
    runsUserCode: true,
    writes: true,
    env: literalPathspecs,
  });
}

export async function stagePaths(
  gitPath: string,
  root: string,
  paths: readonly string[],
): Promise<void> {
  const checked = checkedPaths(root, paths);
  if (checked.length === 0) {
    return;
  }
  await runGit(
    gitPath,
    root,
    ['add', '-A', '--pathspec-from-file=-', '--pathspec-file-nul'],
    {
      input: nulPathspecInput(checked),
      runsUserCode: true,
      writes: true,
      env: literalPathspecs,
    },
  );
}

export function nulPathspecInput(paths: readonly string[]): Buffer {
  return Buffer.from(`${paths.join('\0')}\0`, 'utf8');
}

export async function unmergedSet(
  gitPath: string,
  root: string,
  scope?: readonly string[],
): Promise<Set<string>> {
  const outputs = await runScopedGit(
    gitPath,
    root,
    ['ls-files', '-u', '-z'],
    scope,
  );
  const unmerged = new Set<string>();
  for (const output of outputs) {
    for (const entry of splitNul(output)) {
      const tab = entry.indexOf('\t');
      if (tab !== -1) {
        unmerged.add(entry.slice(tab + 1));
      }
    }
  }
  return unmerged;
}

async function unstageScope(
  gitPath: string,
  root: string,
  scope: readonly string[] | undefined,
): Promise<void> {
  const [unmerged, head] = await Promise.all([
    unmergedSet(gitPath, root, scope),
    headCommit(gitPath, root),
  ]);
  if (head === undefined) {
    if (scope === undefined && unmerged.size === 0) {
      await runGit(gitPath, root, ['read-tree', '--empty'], { writes: true });
      return;
    }
    const indexedOutputs = await runScopedGit(
      gitPath,
      root,
      ['ls-files', '-z'],
      scope,
    );
    const toRemove = [
      ...new Set(
        indexedOutputs
          .flatMap(splitNul)
          .filter((entry) => entry !== '' && !unmerged.has(entry)),
      ),
    ];
    if (toRemove.length === 0) {
      return;
    }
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
        input: nulPathspecInput(toRemove),
        writes: true,
        env: literalPathspecs,
      },
    );
    return;
  }
  const stagedOutputs = await runScopedGit(
    gitPath,
    root,
    ['diff', '--cached', '--no-renames', '--name-only', '-z'],
    scope,
  );
  const toRestore = [
    ...new Set(
      stagedOutputs
        .flatMap(splitNul)
        .filter((entry) => entry !== '' && !unmerged.has(entry)),
    ),
  ];
  if (toRestore.length === 0) {
    return;
  }
  await runGit(
    gitPath,
    root,
    ['restore', '--staged', '--pathspec-from-file=-', '--pathspec-file-nul'],
    {
      input: nulPathspecInput(toRestore),
      writes: true,
      env: literalPathspecs,
    },
  );
}

export async function unstageAll(gitPath: string, root: string): Promise<void> {
  await unstageScope(gitPath, root, undefined);
}

export async function unstagePaths(
  gitPath: string,
  root: string,
  paths: readonly string[],
): Promise<void> {
  const checked = checkedPaths(root, paths);
  if (checked.length === 0) {
    return;
  }
  await unstageScope(gitPath, root, checked);
}

export interface ApplyLinesAsk {
  readonly path: string;
  readonly oldPath?: string | undefined;
  readonly area: ChangeArea;
  readonly selection: LineSelection;
  readonly blobs?:
    | {
        readonly old?: string | undefined;
        readonly new?: string | undefined;
      }
    | undefined;
}

export type ApplyLinesResult = 'applied' | 'stale' | 'empty';

function namedDashHeader(patch: Buffer, asked: string, file: string): Buffer {
  const marker = Buffer.from('\n@@');
  const hunks = patch.indexOf(marker);
  const header = hunks === -1 ? patch : patch.subarray(0, hunks);
  const replaced = Buffer.from(
    header.toString('utf8').replaceAll(`/${asked}`, `/${file}`),
    'utf8',
  );
  return hunks === -1
    ? replaced
    : Buffer.concat([replaced, patch.subarray(hunks)]);
}

function splitSections(raw: Buffer): Buffer[] {
  if (raw.length === 0) {
    return [];
  }
  const sections: Buffer[] = [];
  let start = 0;
  while (start < raw.length) {
    const next = raw.indexOf(sectionSplit, start);
    if (next === -1) {
      sections.push(raw.subarray(start));
      break;
    }
    sections.push(raw.subarray(start, next + 1));
    start = next + 1;
  }
  return sections;
}

function firstLineText(section: Buffer): string {
  const end = section.indexOf(0x0a);
  const line = end === -1 ? section : section.subarray(0, end);
  const trimmed =
    line.length > 0 && line[line.length - 1] === 0x0d
      ? line.subarray(0, line.length - 1)
      : line;
  return trimmed.toString('utf8');
}

function singleSectionOf(
  raw: Buffer,
  path: string,
  oldPath: string | undefined,
): Buffer | undefined {
  const expected = headerOf({ path, oldPath });
  const fallback =
    oldPath === undefined ? undefined : headerOf({ path, oldPath: undefined });
  const matched = splitSections(raw).filter((section) => {
    const first = firstLineText(section);
    return first === expected || first === fallback;
  });
  return matched.length === 1 ? matched[0] : undefined;
}

export async function rawFilePatch(
  gitPath: string,
  root: string,
  path: string,
  oldPath: string | undefined,
  area: ChangeArea,
): Promise<Buffer | undefined> {
  if (area === 'staged') {
    const scope = oldPath ? [oldPath, path] : [path];
    const diffed = await runGitBytes(
      gitPath,
      root,
      ['diff', '--cached', '-M', ...diffArgs, '--', ...scope],
      { env: literalPathspecs },
    );
    return singleSectionOf(diffed, path, oldPath);
  }
  const unmerged = await runGit(
    gitPath,
    root,
    ['ls-files', '-u', '-z', '--', path],
    { env: literalPathspecs },
  );
  if (unmerged !== '') {
    return undefined;
  }
  const tracked = await runGit(gitPath, root, ['ls-files', '-z', '--', path], {
    env: literalPathspecs,
  });
  const trackedEntries = splitNul(tracked).filter(Boolean);
  if (trackedEntries.length > 0) {
    if (trackedEntries.length !== 1 || trackedEntries[0] !== path) {
      return undefined;
    }
    const diffed = await runGitBytes(
      gitPath,
      root,
      ['diff', '--ours', '-M', ...diffArgs, '--', path],
      { env: literalPathspecs },
    );
    return singleSectionOf(diffed, path, undefined);
  }
  const untracked = await runGit(
    gitPath,
    root,
    ['ls-files', '--others', '--exclude-standard', '-z', '--', path],
    { env: literalPathspecs },
  );
  const untrackedEntries = splitNul(untracked).filter(Boolean);
  if (untrackedEntries.length !== 1 || untrackedEntries[0] !== path) {
    return undefined;
  }
  const disk = repositoryFile(root, path);
  const stats = await lstatFollowingNoLink(root, disk).catch(() => undefined);
  if (stats === undefined || !stats.isFile()) {
    return undefined;
  }
  const asked = path === '-' ? './-' : path;
  const diffed = await runGitBytes(
    gitPath,
    root,
    ['diff', '--no-index', ...diffArgs, '--', '/dev/null', asked],
    { okExitCodes: [0, 1] },
  );
  return asked === path ? diffed : namedDashHeader(diffed, asked, path);
}

const zeroBlob = /^0+$/u;

type SideBytes =
  | { readonly kind: 'bytes'; readonly content: Buffer }
  | { readonly kind: 'absent' }
  | { readonly kind: 'unsafe' };

async function readSideBlob(
  gitPath: string,
  root: string,
  id: string | undefined,
): Promise<SideBytes> {
  if (id === undefined || zeroBlob.test(id)) {
    return { kind: 'absent' };
  }
  const [read] = await readObjects(gitPath, root, [id], maxFileSize).catch(
    () => [],
  );
  const blob = blobOf(read);
  if (blob === undefined) {
    return { kind: 'absent' };
  }
  return blob.kind === 'tooLarge'
    ? { kind: 'unsafe' }
    : { kind: 'bytes', content: blob.content };
}

async function readSideDisk(
  root: string,
  filePath: string,
  newId: string | undefined,
): Promise<SideBytes> {
  if (newId === undefined || zeroBlob.test(newId)) {
    return { kind: 'absent' };
  }
  const read = await readBoundedRepositoryFile(root, filePath, maxFileSize);
  if (read.kind === 'missing') {
    return { kind: 'absent' };
  }
  return read.kind === 'file'
    ? { kind: 'bytes', content: read.content }
    : { kind: 'unsafe' };
}

export async function hasUnsafeLineEncoding(
  gitPath: string,
  root: string,
  raw: Buffer,
  area: ChangeArea,
  filePath: string,
): Promise<boolean> {
  if (!mayNeedDecoding(raw.toString('utf8'))) {
    return false;
  }
  const blobs = patchBlobs(raw);
  if (blobs === undefined) {
    return false;
  }
  const [oldSide, newSide, codePage] = await Promise.all([
    readSideBlob(gitPath, root, blobs.old),
    area === 'unstaged'
      ? readSideDisk(root, filePath, blobs.new)
      : readSideBlob(gitPath, root, blobs.new),
    systemCodePage(process.platform),
  ]);
  if (oldSide.kind === 'unsafe' || newSide.kind === 'unsafe') {
    return true;
  }
  const oldBytes = oldSide.kind === 'bytes' ? oldSide.content : undefined;
  const newBytes = newSide.kind === 'bytes' ? newSide.content : undefined;
  const oldDecoded =
    oldBytes === undefined ? undefined : decodedText(oldBytes, codePage);
  const newDecoded =
    newBytes === undefined ? undefined : decodedText(newBytes, codePage);
  if (
    (oldBytes !== undefined && oldDecoded === undefined) ||
    (newBytes !== undefined && newDecoded === undefined)
  ) {
    return true;
  }
  if (
    oldDecoded?.encoding === 'utf-16le' ||
    oldDecoded?.encoding === 'utf-16be' ||
    newDecoded?.encoding === 'utf-16le' ||
    newDecoded?.encoding === 'utf-16be'
  ) {
    return true;
  }
  return (
    oldDecoded !== undefined &&
    newDecoded !== undefined &&
    oldDecoded.encoding !== newDecoded.encoding
  );
}

export async function applyLineSelection(
  gitPath: string,
  root: string,
  ask: ApplyLinesAsk,
): Promise<ApplyLinesResult> {
  repositoryFile(root, ask.path);
  if (ask.oldPath !== undefined) {
    repositoryFile(root, ask.oldPath);
  }
  const raw = await rawFilePatch(
    gitPath,
    root,
    ask.path,
    ask.oldPath,
    ask.area,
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
  const reverse = ask.area === 'staged';
  const sliced = slicePatch(raw, ask.selection, reverse);
  if (sliced === undefined) {
    return 'empty';
  }
  if (await hasUnsafeLineEncoding(gitPath, root, raw, ask.area, ask.path)) {
    return 'empty';
  }
  await runGit(
    gitPath,
    root,
    [
      'apply',
      '--cached',
      '--unidiff-zero',
      '--whitespace=nowarn',
      ...(reverse ? ['--reverse'] : []),
      '-',
    ],
    { input: sliced, writes: true },
  );
  return 'applied';
}
