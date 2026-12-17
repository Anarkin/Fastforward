import { fsPromises as fs } from '../../../lib/main/files';
import { join } from 'node:path';
import { gitDirOf } from './gitDir';
import { maxGitOutput, runningGits, runGit, runGitBytes } from './run';
import { isFullHash } from '../../../lib/shared/hashes';
import { indexRev, revObject } from '../shared/fileRevs';

const batchInput = (list: readonly string[]) =>
  list.map((id) => `${id}\n`).join('');

const objectFormat = '%(objectname) %(objecttype) %(objectsize) %(objectmode)';

const keptCatFile = ['cat-file', `--batch-command=${objectFormat}`, '-Z'];

type ObjectInfo =
  | {
      readonly kind: 'found';
      readonly id: string;
      readonly type: string;
      readonly size: number;
      readonly mode: string;
    }
  | { readonly kind: 'missing' };

const nonNegativeInt = /^\d+$/;

export function parsedInfo(header: string): ObjectInfo {
  if (
    header.endsWith(' missing') ||
    header.endsWith(' ambiguous') ||
    header.endsWith(' submodule') ||
    header.endsWith(' excluded')
  ) {
    return { kind: 'missing' };
  }
  const parts = header.split(' ');
  const rawSize = parts[2] ?? '';
  const size = nonNegativeInt.test(rawSize) ? Number(rawSize) : -1;
  if (parts.length < 3 || !Number.isSafeInteger(size) || size < 0) {
    return { kind: 'missing' };
  }
  return {
    kind: 'found',
    id: parts[0] ?? '',
    type: parts[1] ?? '',
    size,
    mode: parts[3] ?? '',
  };
}

const fixedName = /^[0-9a-f]{40}(?:[0-9a-f]{24})?(?:$|:|\^1$)/;

const oneRequest = (name: string) => !/[\0\n]/.test(name);

const modeCheck = ['cat-file', '--batch-check=%(objectmode)', '-Z'];

const blobCheck = ['cat-file', `--batch-check=${objectFormat}`, '-Z'];

async function indexStamp(cwd: string): Promise<string | undefined> {
  const gitDir = await gitDirOf(cwd);
  const stats =
    gitDir === undefined
      ? undefined
      : await fs
          .stat(join(gitDir, 'index'), { bigint: true })
          .catch(() => undefined);
  return stats && `${stats.size} ${stats.mtimeNs} ${stats.ino}`;
}

async function keptIndexMode(
  gitPath: string,
  cwd: string,
  name: string,
): Promise<string | undefined> {
  const stamp = oneRequest(name) ? await indexStamp(cwd) : undefined;
  const git =
    stamp === undefined
      ? undefined
      : await runningGits.use(gitPath, cwd, modeCheck, stamp);
  return git
    ?.request(`${name}\0`, async (output) =>
      (await output.until(0)).toString('utf8'),
    )
    .catch(() => undefined);
}

export async function indexMode(
  gitPath: string,
  cwd: string,
  path: string,
): Promise<string> {
  const name = `:0:${path}`;
  return (
    (await keptIndexMode(gitPath, cwd, name)) ??
    (await runGit(gitPath, cwd, modeCheck, { input: `${name}\0` })).replace(
      /\0$/,
      '',
    )
  );
}

const mostKeptRead = 1024 * 1024;

async function keptInfo(
  gitPath: string,
  cwd: string,
  names: readonly string[],
  signal?: AbortSignal,
): Promise<ObjectInfo[] | undefined> {
  if (!names.every((name) => fixedName.test(name) && oneRequest(name))) {
    return undefined;
  }
  signal?.throwIfAborted();
  const git = await runningGits.use(gitPath, cwd, keptCatFile);
  if (git === undefined) {
    return undefined;
  }
  return git
    .request(
      names.map((name) => `info ${name}\0`).join(''),
      async (output) => {
        const infos: ObjectInfo[] = [];
        for (let index = 0; index < names.length; index++) {
          infos.push(parsedInfo((await output.until(0)).toString('utf8')));
        }
        return infos;
      },
      { signal },
    )
    .catch(() => {
      signal?.throwIfAborted();
      return undefined;
    });
}

export async function keptFirstParent(
  gitPath: string,
  cwd: string,
  hash: string,
  signal?: AbortSignal,
): Promise<string | undefined> {
  const [commit, parent] =
    (await keptInfo(gitPath, cwd, [hash, `${hash}^1`], signal)) ?? [];
  return commit?.kind === 'found' &&
    commit.type === 'commit' &&
    parent?.kind === 'found' &&
    parent.type === 'commit'
    ? parent.id
    : undefined;
}

async function keptContents(
  gitPath: string,
  cwd: string,
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, Buffer> | undefined> {
  if (ids.length === 0) {
    return new Map();
  }
  signal?.throwIfAborted();
  const git = await runningGits.use(gitPath, cwd, keptCatFile);
  if (git === undefined) {
    return undefined;
  }
  return git
    .request(
      ids.map((id) => `contents ${id}\0`).join(''),
      async (output) => {
        const read = new Map<string, Buffer>();
        for (const id of ids) {
          const header = parsedInfo((await output.until(0)).toString('utf8'));
          if (header.kind === 'found') {
            read.set(id, await output.take(header.size));
            await output.take(1);
          }
        }
        return read;
      },
      { signal },
    )
    .catch(() => {
      signal?.throwIfAborted();
      return undefined;
    });
}

async function keptObjects(
  gitPath: string,
  cwd: string,
  names: readonly string[],
  limit: number,
  signal?: AbortSignal,
): Promise<ObjectRead[] | undefined> {
  const infos = await keptInfo(gitPath, cwd, names, signal);
  if (infos === undefined) {
    return undefined;
  }
  const wanted = infos.flatMap((info) =>
    info.kind === 'found' && (info.type !== 'blob' || info.size <= limit)
      ? [info]
      : [],
  );
  if (wanted.reduce((sum, info) => sum + info.size, 0) > mostKeptRead) {
    return undefined;
  }
  const contents = await keptContents(
    gitPath,
    cwd,
    wanted.map((info) => info.id),
    signal,
  );
  if (contents === undefined) {
    return undefined;
  }
  return infos.map((info): ObjectRead => {
    if (info.kind === 'missing') {
      return info;
    }
    const content = contents.get(info.id);
    if (content !== undefined) {
      return {
        kind: 'object',
        id: info.id,
        type: info.type,
        mode: info.mode,
        content,
      };
    }
    return info.type === 'blob' && info.size > limit
      ? { kind: 'tooLarge' }
      : { kind: 'missing' };
  });
}

export async function blobSizes(
  gitPath: string,
  cwd: string,
  ids: readonly string[],
): Promise<Map<string, number>> {
  const sizes = new Map<string, number>();
  if (ids.length === 0) {
    return sizes;
  }
  const kept = await keptInfo(gitPath, cwd, ids);
  if (kept !== undefined) {
    for (const info of kept) {
      if (info.kind === 'found' && info.type === 'blob') {
        sizes.set(info.id, info.size);
      }
    }
    return sizes;
  }
  const checked = await runGit(gitPath, cwd, ['cat-file', '--batch-check'], {
    input: batchInput(ids),
  });
  for (const line of checked.split('\n')) {
    const [id, type, size] = line.split(' ');
    if (type === 'blob') {
      sizes.set(id, Number(size));
    }
  }
  return sizes;
}

export type ObjectRead =
  | {
      readonly kind: 'object';
      readonly id: string;
      readonly type: string;
      readonly mode: string;
      readonly content: Buffer;
    }
  | { readonly kind: 'tooLarge' }
  | { readonly kind: 'missing' };

const mostReadAtOnce = 128 * 1024 * 1024;

export async function readObjects(
  gitPath: string,
  cwd: string,
  names: readonly string[],
  limit: number,
  atOnce = Math.max(1, Math.floor(mostReadAtOnce / (limit + 1))),
  signal?: AbortSignal,
): Promise<ObjectRead[]> {
  const read: ObjectRead[] = [];
  for (let from = 0; from < names.length; from += atOnce) {
    signal?.throwIfAborted();
    read.push(
      ...(await objectsRead(
        gitPath,
        cwd,
        names.slice(from, from + atOnce),
        limit,
        signal,
      )),
    );
  }
  return read;
}

export function parseBatchObjects(output: Buffer, count: number): ObjectRead[] {
  const read: ObjectRead[] = [];
  let at = 0;
  while (at < output.length && read.length < count) {
    const end = output.indexOf(0, at);
    if (end === -1) {
      break;
    }
    const header = output.subarray(at, end).toString('utf8');
    at = end + 1;
    if (
      header.endsWith(' missing') ||
      header.endsWith(' ambiguous') ||
      header.endsWith(' submodule')
    ) {
      read.push({ kind: 'missing' });
      continue;
    }
    if (header.endsWith(' excluded')) {
      read.push({ kind: 'tooLarge' });
      continue;
    }
    const [id = '', type = '', size = '', mode = ''] = header.split(' ');
    const length = nonNegativeInt.test(size) ? Number(size) : -1;
    if (
      !Number.isSafeInteger(length) ||
      length < 0 ||
      at + length + 1 > output.length ||
      output[at + length] !== 0
    ) {
      break;
    }
    read.push({
      kind: 'object',
      id,
      type,
      mode,
      content: output.subarray(at, at + length),
    });
    at += length + 1;
  }
  return read;
}

const batchHeaderOverhead = 256;

export function batchMaxOutput(count: number, limit: number): number {
  return Math.max(maxGitOutput, count * (limit + batchHeaderOverhead));
}

async function objectsRead(
  gitPath: string,
  cwd: string,
  names: readonly string[],
  limit: number,
  signal?: AbortSignal,
): Promise<ObjectRead[]> {
  if (names.length === 0) {
    return [];
  }
  const kept = await keptObjects(gitPath, cwd, names, limit, signal);
  if (kept !== undefined) {
    return kept;
  }
  const output = await runGitBytes(
    gitPath,
    cwd,
    [
      'cat-file',
      '--batch=%(objectname) %(objecttype) %(objectsize) %(objectmode)',
      '-Z',
      `--filter=blob:limit=${limit + 1}`,
    ],
    {
      input: names.map((name) => `${name}\0`).join(''),
      signal,
      maxOutput: batchMaxOutput(names.length, limit),
    },
  );
  return parseBatchObjects(output, names.length);
}

export function blobOf(
  read: ObjectRead | undefined,
): Exclude<ObjectRead, { kind: 'missing' }> | undefined {
  return read?.kind === 'tooLarge' ||
    (read?.kind === 'object' && read.type === 'blob')
    ? read
    : undefined;
}

export async function blobAt(
  gitPath: string,
  cwd: string,
  rev: string,
  path: string,
): Promise<string | undefined> {
  const object = revObject(rev, path);
  if (!oneRequest(object)) {
    return undefined;
  }
  const checked = (
    await runGit(gitPath, cwd, blobCheck, {
      input: `${object}\0`,
    })
  ).replace(/\0$/, '');
  const info = parsedInfo(checked);
  return info.kind === 'found' && info.type === 'blob' && isFullHash(info.id)
    ? info.id
    : undefined;
}

export async function commitOf(
  gitPath: string,
  cwd: string,
  rev: string,
): Promise<string | undefined> {
  if (rev === indexRev) {
    return indexRev;
  }
  const id = (
    await runGit(
      gitPath,
      cwd,
      [
        'rev-parse',
        '--verify',
        '--quiet',
        '--end-of-options',
        `${rev}^{commit}`,
      ],
      { okExitCodes: [0, 1, 128] },
    )
  ).trim();
  return isFullHash(id) ? id : undefined;
}
