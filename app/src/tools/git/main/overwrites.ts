import { SentenceError } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { fsPromises } from '../../../lib/main/files';
import { repositoryFile } from './files';
import { lstatIfThere } from './fileStats';
import { chunkPathArgs, runScopedGit } from './indexOps';
import { runGit } from './run';
import { splitNul } from './splitNul';

const namedAtMost = 5;

const lookedAtOnce = 64;

const gitlinkMode = '160000';

const raw = ['--raw', '--no-renames', '--no-abbrev', '-z'];

interface Incoming {
  readonly path: string;
  readonly blob?: string;
  readonly submodule?: true;
}

function incomingIn(output: string): Incoming[] {
  const parts = splitNul(output);
  const incoming: Incoming[] = [];
  for (let at = 0; at + 1 < parts.length; at += 2) {
    const [oldMode, newMode, oldBlob, newBlob, status] = parts[at]
      .replace(/^:/, '')
      .split(' ');
    const [mode, blob] =
      status === 'A' ? [newMode, newBlob] : [oldMode, oldBlob];
    incoming.push({
      path: parts[at + 1],
      ...(mode === gitlinkMode ? { submodule: true } : { blob }),
    });
  }
  return incoming;
}

async function incomingOf(
  gitPath: string,
  root: string,
  args: readonly string[],
): Promise<Incoming[]> {
  return incomingIn(await runGit(gitPath, root, args));
}

const sameName = (one: string, other: string): boolean =>
  one.normalize('NFC').toLowerCase() === other.normalize('NFC').toLowerCase();

async function nestedReposIn(
  root: string,
  folder: string,
): Promise<readonly string[]> {
  const found: string[] = [];
  const pending = [folder];
  while (pending.length > 0) {
    const current = pending.pop();
    if (current === undefined) {
      continue;
    }
    const entries = await fsPromises
      .readdir(repositoryFile(root, current), { withFileTypes: true })
      .catch(() => []);
    if (entries.some((entry) => entry.name === '.git')) {
      found.push(current);
      continue;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        pending.push(`${current}/${entry.name}`);
      }
    }
  }
  return found;
}

class Standing {
  private readonly kinds = new Map<
    string,
    Promise<'folder' | 'other' | undefined>
  >();
  private readonly names = new Map<string, Promise<readonly string[]>>();

  constructor(private readonly root: string) {}

  private kindOf(file: string): Promise<'folder' | 'other' | undefined> {
    let kind = this.kinds.get(file);
    if (kind === undefined) {
      kind = lstatIfThere(repositoryFile(this.root, file)).then(
        (stats) => stats && (stats.isDirectory() ? 'folder' : 'other'),
        () => 'other',
      );
      this.kinds.set(file, kind);
    }
    return kind;
  }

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

  private async asOnDisk(file: string): Promise<string> {
    let found = '';
    for (const part of file.split('/')) {
      const names = await this.namesIn(found);
      const name = names.includes(part)
        ? part
        : (names.find((each) => sameName(each, part)) ?? part);
      found = found === '' ? name : `${found}/${name}`;
    }
    return found;
  }

  async at({ path: file, blob, submodule }: Incoming): Promise<
    | {
        readonly file: string;
        readonly blob: string | undefined;
        readonly nestedRepos?: readonly string[];
      }
    | undefined
  > {
    const parts = file.split('/');
    for (let length = 1; length < parts.length; length++) {
      const folder = parts.slice(0, length).join('/');
      const kind = await this.kindOf(folder);
      if (kind !== 'folder') {
        return kind && { file: await this.asOnDisk(folder), blob: undefined };
      }
    }
    const kind = await this.kindOf(file);
    if (kind === undefined || (submodule && kind === 'folder')) {
      return undefined;
    }
    const onDisk = await this.asOnDisk(file);
    if (kind === 'folder') {
      const nestedRepos = await nestedReposIn(this.root, onDisk);
      if (nestedRepos.length > 0) {
        return { file: onDisk, blob: undefined, nestedRepos };
      }
    }
    return { file: onDisk, blob };
  }
}

async function standingInTheWay(
  root: string,
  incoming: readonly Incoming[],
): Promise<{
  readonly standing: ReadonlyMap<string, string | undefined>;
  readonly nestedRepos: readonly string[];
}> {
  const standing = new Standing(root);
  const found = new Map<string, string | undefined>();
  const nestedRepos = new Set<string>();
  for (let start = 0; start < incoming.length; start += lookedAtOnce) {
    const batch = await Promise.all(
      incoming
        .slice(start, start + lookedAtOnce)
        .map((each) => standing.at(each)),
    );
    for (const each of batch) {
      if (each !== undefined) {
        for (const repo of each.nestedRepos ?? []) {
          nestedRepos.add(repo);
        }
        found.set(
          each.file,
          found.has(each.file) && found.get(each.file) !== each.blob
            ? undefined
            : each.blob,
        );
      }
    }
  }
  return { standing: found, nestedRepos: [...nestedRepos] };
}

async function hashesOf(
  gitPath: string,
  root: string,
  files: readonly string[],
): Promise<(string | undefined)[]> {
  const output = await runGit(gitPath, root, ['hash-object', '--', ...files], {
    runsUserCode: true,
  }).catch(() => undefined);
  if (output !== undefined) {
    return output.trim().split('\n');
  }
  if (files.length === 1) {
    return [undefined];
  }
  const half = Math.ceil(files.length / 2);
  return [
    ...(await hashesOf(gitPath, root, files.slice(0, half))),
    ...(await hashesOf(gitPath, root, files.slice(half))),
  ];
}

async function lostTo(
  gitPath: string,
  root: string,
  incoming: readonly Incoming[],
  which: readonly string[],
): Promise<{
  readonly files: string[];
  readonly nestedRepos: readonly string[];
}> {
  const { standing, nestedRepos } = await standingInTheWay(root, incoming);
  const others = (
    await runScopedGit(
      gitPath,
      root,
      ['ls-files', '--others', ...which, '-z'],
      [...standing.keys()],
    )
  )
    .flatMap(splitNul)
    .filter(Boolean);
  const hasBlob = (file: string) => standing.get(file) !== undefined;
  const lost = others.filter((file) => !hasBlob(file));
  for (const files of chunkPathArgs(others.filter(hasBlob))) {
    if (lost.length > namedAtMost) {
      break;
    }
    const hashes = await hashesOf(gitPath, root, files);
    lost.push(...files.filter((file, at) => hashes[at] !== standing.get(file)));
  }
  return { files: lost, nestedRepos };
}

export type BringsIn =
  | { readonly kind: 'merge' | 'rebase'; readonly target: string }
  | { readonly kind: 'pick' | 'revert'; readonly commit: string };

async function mergeBase(
  gitPath: string,
  root: string,
  target: string,
): Promise<string | undefined> {
  const output = await runGit(
    gitPath,
    root,
    ['merge-base', '--end-of-options', 'HEAD', target],
    { okExitCodes: [0, 1] },
  );
  return output.trim() || undefined;
}

async function firstParent(
  gitPath: string,
  root: string,
  commit: string,
): Promise<string | undefined> {
  const output = await runGit(
    gitPath,
    root,
    ['rev-parse', '--verify', '--quiet', '--end-of-options', `${commit}^1`],
    { okExitCodes: [0, 1, 128] },
  );
  return output.trim() || undefined;
}

async function replaysNothing(
  gitPath: string,
  root: string,
  target: string,
): Promise<boolean> {
  const [behind, merges] = await Promise.all([
    runGit(gitPath, root, [
      'rev-list',
      '--max-count=1',
      '--end-of-options',
      `HEAD..${target}`,
    ]),
    runGit(gitPath, root, [
      'rev-list',
      '--merges',
      '--max-count=1',
      '--end-of-options',
      `${target}..HEAD`,
    ]),
  ]);
  return behind.trim() === '' && merges.trim() === '';
}

async function replayedOver(
  gitPath: string,
  root: string,
  target: string,
  which: readonly string[] = [],
): Promise<Incoming[]> {
  const output = await runGit(gitPath, root, [
    'log',
    ...which,
    '--format=',
    '--no-show-signature',
    '--name-only',
    '--no-renames',
    '-z',
    '--end-of-options',
    `${target}..HEAD`,
  ]);
  const paths = splitNul(output).map((each) => each.replace(/^\n/, ''));
  return [...new Set(paths)].filter(Boolean).map((path) => ({ path }));
}

const diffed = (filter: string, from: string, to: string) => [
  'diff-tree',
  '-r',
  ...raw,
  `--diff-filter=${filter}`,
  '--end-of-options',
  from,
  to,
];

async function broughtIn(
  gitPath: string,
  root: string,
  bringing: BringsIn,
): Promise<readonly Incoming[]> {
  const list = (args: readonly string[]) => incomingOf(gitPath, root, args);
  const missingOf = (from: string) => list(diffed('A', 'HEAD', from));
  const changedSince = async (
    missing: readonly Incoming[],
    was: string,
    becomes: string,
  ) => {
    if (missing.length === 0) {
      return missing;
    }
    const changed = new Set(
      (await list(diffed('d', was, becomes))).map(({ path }) => path),
    );
    return missing.filter(({ path }) => changed.has(path));
  };
  switch (bringing.kind) {
    case 'merge': {
      const { target } = bringing;
      const [missing, base] = await Promise.all([
        missingOf(target),
        mergeBase(gitPath, root, target),
      ]);
      return base === undefined ? missing : changedSince(missing, base, target);
    }
    case 'rebase': {
      const { target } = bringing;
      if (await replaysNothing(gitPath, root, target)) {
        return [];
      }
      const [missing, replayed, written] = await Promise.all([
        missingOf(target),
        replayedOver(gitPath, root, target),
        replayedOver(gitPath, root, target, ['--diff-filter=d']),
      ]);
      const back = new Set([...missing, ...written].map(({ path }) => path));
      return [...missing, ...replayed.filter(({ path }) => back.has(path))];
    }
    case 'pick':
    case 'revert': {
      const { commit } = bringing;
      const parent = await firstParent(gitPath, root, commit);
      if (parent === undefined) {
        return bringing.kind === 'pick' ? missingOf(commit) : [];
      }
      const [was, becomes] =
        bringing.kind === 'pick' ? [parent, commit] : [commit, parent];
      return changedSince(await missingOf(becomes), was, becomes);
    }
    default:
      return bringing satisfies never;
  }
}

export async function keepIgnoredFiles(
  gitPath: string,
  root: string,
  bringing: BringsIn,
): Promise<void> {
  const incoming = await broughtIn(gitPath, root, bringing);
  const { files: lost } = await lostTo(gitPath, root, incoming, [
    '--ignored',
    '--exclude-standard',
  ]);
  if (lost.length > 0) {
    throw new SentenceError(strings.overwrites.ignored(lost));
  }
}

export async function keepUntrackedFiles(
  gitPath: string,
  root: string,
  commit: string,
): Promise<void> {
  const incoming = await incomingOf(gitPath, root, [
    'diff-index',
    ...raw,
    '--diff-filter=DT',
    '--end-of-options',
    commit,
  ]);
  const { files, nestedRepos } = await lostTo(gitPath, root, incoming, []);
  const lost = [...new Set([...nestedRepos.map((dir) => `${dir}/`), ...files])];
  if (lost.length > 0) {
    throw new SentenceError(strings.overwrites.untracked(lost));
  }
}

export async function keepIgnoredFilesForReset(
  gitPath: string,
  root: string,
  commit: string,
): Promise<void> {
  const incoming = await incomingOf(gitPath, root, [
    'diff-index',
    ...raw,
    '--diff-filter=DT',
    '--end-of-options',
    commit,
  ]);
  const { files: lost, nestedRepos } = await lostTo(gitPath, root, incoming, [
    '--ignored',
    '--exclude-standard',
  ]);
  if (lost.length > 0) {
    throw new SentenceError(strings.overwrites.ignored(lost));
  }
  if (nestedRepos.length > 0) {
    const asked = nestedRepos.map((dir) =>
      dir.startsWith(':') ? `./${dir}` : dir,
    );
    const ignoredOutput = await runGit(
      gitPath,
      root,
      ['check-ignore', '--no-index', '-z', '--stdin'],
      {
        input: asked.map((dir) => `${dir}\0`).join(''),
        okExitCodes: [0, 1],
        pathspecMagic: true,
      },
    );
    const ignoredNested = new Set(splitNul(ignoredOutput).filter(Boolean));
    const ignored = nestedRepos
      .filter((_dir, index) => ignoredNested.has(asked[index]))
      .map((dir) => `${dir}/`);
    if (ignored.length > 0) {
      throw new SentenceError(strings.overwrites.ignored(ignored));
    }
    throw new SentenceError(
      strings.overwrites.untracked(nestedRepos.map((dir) => `${dir}/`)),
    );
  }
}

export async function keepIgnoredFilesAtStashBase(
  gitPath: string,
  root: string,
  stashRef: string,
): Promise<void> {
  const base = await firstParent(gitPath, root, stashRef);
  if (base === undefined) {
    return;
  }
  const incoming = await incomingOf(gitPath, root, diffed('A', 'HEAD', base));
  const { files: lost } = await lostTo(gitPath, root, incoming, [
    '--ignored',
    '--exclude-standard',
  ]);
  if (lost.length > 0) {
    throw new SentenceError(strings.overwrites.ignored(lost));
  }
}

export async function shortNameOf(
  gitPath: string,
  root: string,
  ref: string,
): Promise<string> {
  const short = ref.replace(/^refs\/(?:heads|remotes|tags)\//, '');
  if (short === ref) {
    return ref;
  }
  const full = await runGit(
    gitPath,
    root,
    [
      'rev-parse',
      '--symbolic-full-name',
      '--verify',
      '--quiet',
      '--end-of-options',
      short,
    ],
    { okExitCodes: [0, 1, 128] },
  );
  return full.trim() === ref ? short : ref;
}
