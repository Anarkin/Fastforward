import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import type { ImageRead } from '../../../components/diff/main/imageReads';
import { fs as syncFs, fsPromises as fs } from '../../../lib/main/files';
import { isMissing } from '../../../lib/main/missing';
import { isFullHash } from '../../../lib/shared/hashes';
import {
  maxImageSize,
  type ImageSource,
} from '../../../components/diff/shared/imageSources';
import { linkMode } from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import { headCommit } from './commitLookup';
import { blobOf, indexMode, readObjects } from './objects';
import { runGit, runGitBytes } from './run';
import { lstatFollowingNoLink } from './fileStats';
import { decodedText } from '../../../components/encodings/main/encodingDetection';
import { systemCodePage } from '../../../components/encodings/main/codePages';

export const maxFileSize = 2 * 1024 * 1024;

const binaryProbe = 8000;

interface FileContent {
  readonly content: string;
  readonly binary: boolean;
  readonly id?: string;
  readonly link?: true;
}

const binaryContent = (id: string): FileContent => ({
  content: '',
  binary: true,
  id,
});

const linkContent = (target: string): FileContent => ({
  content: target,
  binary: false,
  link: true,
});

const maxLinkTarget = 4096;

async function linkCheckedOutAsFile(
  gitPath: string,
  cwd: string,
  path: string,
  content: Buffer,
): Promise<boolean> {
  if (
    content.length === 0 ||
    content.length > maxLinkTarget ||
    content.includes(0x0a) ||
    content.includes(0)
  ) {
    return false;
  }
  return (await indexMode(gitPath, cwd, path)) === linkMode;
}

export function isBinary(buffer: Buffer): boolean {
  return buffer.subarray(0, binaryProbe).includes(0);
}

async function toContent(buffer: Buffer, id: string): Promise<FileContent> {
  const decoded = decodedText(buffer, await systemCodePage(process.platform));
  return decoded === undefined
    ? binaryContent(id)
    : { content: decoded.text, binary: false };
}

function submoduleContent(hash: string | undefined): FileContent {
  return {
    content: hash ? `Subproject commit ${hash}\n` : '',
    binary: false,
  };
}

export async function readBlobs(
  gitPath: string,
  cwd: string,
  ids: readonly string[],
  signal?: AbortSignal,
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const codePage = await systemCodePage(process.platform);
  for (const read of await readObjects(
    gitPath,
    cwd,
    ids,
    maxFileSize,
    undefined,
    signal,
  )) {
    const blob = blobOf(read);
    const decoded =
      blob?.kind === 'object' ? decodedText(blob.content, codePage) : undefined;
    if (blob?.kind === 'object' && decoded !== undefined) {
      texts.set(blob.id, decoded.text);
    }
  }
  return texts;
}

export async function readFile(
  gitPath: string,
  cwd: string,
  hash: string | undefined,
  path: string,
  signal?: AbortSignal,
): Promise<FileContent> {
  signal?.throwIfAborted();
  if (hash === undefined) {
    const file = repositoryFile(cwd, path);
    const stats = await lstatFollowingNoLink(cwd, file);
    if (!stats) {
      return { content: '', binary: false };
    }
    if (stats.isSymbolicLink()) {
      const target = await fs.readlink(file);
      return linkContent(
        process.platform === 'win32' ? target.replaceAll('\\', '/') : target,
      );
    }
    if (stats.isDirectory()) {
      const checkedOut = await fs.stat(join(file, '.git')).then(
        () => true,
        () => false,
      );
      return submoduleContent(
        checkedOut ? await headCommit(gitPath, file) : undefined,
      );
    }
    if (!stats.isFile()) {
      return { content: '', binary: false };
    }
    const id = `${stats.size}-${stats.mtimeMs}`;
    if (stats.size > maxFileSize) {
      return binaryContent(id);
    }
    const read = await readRegularResult(file, maxFileSize);
    signal?.throwIfAborted();
    if (read.kind === 'tooLarge') {
      return binaryContent(id);
    }
    if (read.kind !== 'file') {
      return { content: '', binary: false };
    }
    return (await linkCheckedOutAsFile(gitPath, cwd, path, read.content))
      ? linkContent(read.content.toString('utf8'))
      : toContent(read.content, id);
  }
  if (path === '') {
    throw new Error(strings.errors.notInCommit(path, hash));
  }
  const [read] = await readObjects(
    gitPath,
    cwd,
    [`${hash}:${path}`],
    maxFileSize,
    undefined,
    signal,
  );
  const blob = blobOf(read);
  if (blob?.kind === 'object') {
    return blob.mode === linkMode
      ? linkContent(blob.content.toString('utf8'))
      : toContent(blob.content, blob.id);
  }
  const entry = await runGit(
    gitPath,
    cwd,
    ['ls-tree', '-z', '--long', hash, '--', path],
    { env: { GIT_LITERAL_PATHSPECS: '1' }, signal },
  );
  const first = entry.split('\0')[0] ?? '';
  const tab = first.indexOf('\t');
  if (tab === -1 || first.slice(tab + 1) !== path) {
    throw new Error(strings.errors.notInCommit(path, hash));
  }
  const [mode, type, object, size] = first.slice(0, tab).split(/ +/);
  if (!mode || !object) {
    throw new Error(strings.errors.notInCommit(path, hash));
  }
  if (type === 'commit') {
    return submoduleContent(object);
  }
  if (type !== 'blob') {
    throw new Error(strings.errors.notInCommit(path, hash));
  }
  return Number(size) > maxFileSize
    ? binaryContent(object)
    : toContent(
        await runGitBytes(gitPath, cwd, ['cat-file', 'blob', object], {
          signal,
        }),
        object,
      );
}

export function hasGitSegment(filePath: string): boolean {
  return filePath.split(/[\\/]/).some((part) => part.toLowerCase() === '.git');
}

export function repositoryFile(cwd: string, path: string): string {
  const file = join(cwd, path);
  const [first] = relative(cwd, file).split(sep);
  if (isAbsolute(path) || first === '..') {
    throw new Error(strings.errors.outsideRepository(path));
  }
  return file;
}

export async function readImage(
  gitPath: string,
  cwd: string,
  { path, id, disk }: Omit<ImageSource, 'root'>,
  limit = maxImageSize,
): Promise<ImageRead> {
  if (disk) {
    const file = repositoryFile(cwd, path);
    if (hasGitSegment(path)) {
      return { kind: 'missing' };
    }
    const stats = await lstatFollowingNoLink(cwd, file);
    if (!stats?.isFile()) {
      return { kind: 'missing' };
    }
    if (stats.size > limit) {
      return { kind: 'tooLarge' };
    }
    const read = await readRegularResult(file, limit);
    if (read.kind === 'tooLarge') {
      return { kind: 'tooLarge' };
    }
    return read.kind === 'file'
      ? { kind: 'image', bytes: read.content }
      : { kind: 'missing' };
  }
  const blob = blobOf((await readObjects(gitPath, cwd, [id], limit))[0]);
  if (!blob) {
    return { kind: 'missing' };
  }
  return blob.kind === 'tooLarge'
    ? { kind: 'tooLarge' }
    : { kind: 'image', bytes: blob.content };
}

const inflated = async (raw: Buffer): Promise<Buffer> => {
  const { inflate } = await import('node:zlib');
  return promisify(inflate)(raw);
};

const openRegularFlags =
  syncFs.constants.O_RDONLY |
  (syncFs.constants.O_NOFOLLOW ?? 0) |
  (syncFs.constants.O_NONBLOCK ?? 0);

function quotedGitPath(value: string): string {
  return `"${value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')}"`;
}

type RegularReadResult =
  | { readonly kind: 'file'; readonly content: Buffer }
  | { readonly kind: 'missing' | 'tooLarge' | 'notFile' };

async function readRegularResult(
  file: string,
  limit: number,
): Promise<RegularReadResult> {
  const handle = await fs.open(file, openRegularFlags).catch(() => undefined);
  if (handle === undefined) {
    return { kind: 'missing' };
  }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      return { kind: 'notFile' };
    }
    if (stats.size > limit) {
      return { kind: 'tooLarge' };
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const buffer = Buffer.allocUnsafe(Math.min(limit + 1, 64 * 1024));
    for (;;) {
      const { bytesRead } = await handle.read(
        buffer,
        0,
        Math.min(buffer.length, limit + 1 - total),
        null,
      );
      if (bytesRead === 0) {
        return { kind: 'file', content: Buffer.concat(chunks, total) };
      }
      total += bytesRead;
      if (total > limit) {
        return { kind: 'tooLarge' };
      }
      chunks.push(Buffer.from(buffer.subarray(0, bytesRead)));
    }
  } catch {
    return { kind: 'missing' };
  } finally {
    await handle.close().catch(() => undefined);
  }
}

export async function readRegularFile(
  file: string,
  limit: number,
): Promise<Buffer | undefined> {
  const read = await readRegularResult(file, limit);
  return read.kind === 'file' ? read.content : undefined;
}

async function disabledFilterEnv(
  gitPath: string,
  cwd: string,
): Promise<NodeJS.ProcessEnv | undefined> {
  const raw = await runGitBytes(
    gitPath,
    cwd,
    [
      'config',
      '-z',
      '--get-regexp',
      '^filter\\..*\\.(clean|process|required)$',
    ],
    { okExitCodes: [0, 1] },
  );
  const keys = new Set<string>();
  let start = 0;
  while (start < raw.length) {
    const end = raw.indexOf(0, start);
    if (end === -1) {
      return undefined;
    }
    const entry = raw.subarray(start, end);
    const newline = entry.indexOf(0x0a);
    const rawKey = newline === -1 ? entry : entry.subarray(0, newline);
    const key = rawKey.toString('utf8');
    if (key.length === 0 || !Buffer.from(key, 'utf8').equals(rawKey)) {
      return undefined;
    }
    keys.add(key);
    start = end + 1;
  }
  if (keys.size === 0) {
    return {};
  }
  const env: NodeJS.ProcessEnv = { GIT_CONFIG_COUNT: String(keys.size) };
  let index = 0;
  for (const key of keys) {
    env[`GIT_CONFIG_KEY_${index}`] = key;
    env[`GIT_CONFIG_VALUE_${index}`] = key.endsWith('.required') ? 'false' : '';
    index++;
  }
  return env;
}

async function looseBlob(
  objectsDir: string,
  id: string,
  limit: number,
): Promise<Buffer | undefined | 'missing'> {
  const raw = await fs
    .readFile(join(objectsDir, id.slice(0, 2), id.slice(2)))
    .catch((error: unknown) => {
      if (isMissing(error)) {
        return undefined;
      }
      throw error;
    });
  if (raw === undefined) {
    return 'missing';
  }
  const unpacked = await inflated(raw);
  const nul = unpacked.indexOf(0);
  if (nul === -1) {
    return undefined;
  }
  const content = unpacked.subarray(nul + 1);
  return content.length <= limit ? content : undefined;
}

export type BoundedFileRead =
  | { readonly kind: 'file'; readonly content: Buffer }
  | { readonly kind: 'missing' | 'tooLarge' | 'notFile' };

export async function readBoundedRepositoryFile(
  cwd: string,
  path: string,
  limit = maxFileSize,
): Promise<BoundedFileRead> {
  const file = repositoryFile(cwd, path);
  const stats = await lstatFollowingNoLink(cwd, file);
  if (stats === undefined) {
    return { kind: 'missing' };
  }
  if (!stats.isFile()) {
    return { kind: 'notFile' };
  }
  if (stats.size > limit) {
    return { kind: 'tooLarge' };
  }
  return readRegularResult(file, limit);
}

export async function cleanWorkingFile(
  gitPath: string,
  cwd: string,
  path: string,
  limit: number,
): Promise<Buffer | undefined> {
  const file = repositoryFile(cwd, path);
  const stats = await lstatFollowingNoLink(cwd, file);
  if (stats?.isFile() !== true || stats.size > limit) {
    return undefined;
  }
  const bytes = await readRegularFile(file, limit);
  if (bytes === undefined) {
    return undefined;
  }
  const [filterEnv, objectsPath] = await Promise.all([
    disabledFilterEnv(gitPath, cwd),
    runGit(gitPath, cwd, ['rev-parse', '--git-path', 'objects']),
  ]);
  if (filterEnv === undefined) {
    return undefined;
  }
  const repoPath = relative(cwd, file).split(sep).join('/');
  const objectsDir = resolve(cwd, objectsPath.replace(/\r?\n$/, ''));
  const temporaryObjects = await fs.mkdtemp(join(tmpdir(), 'git-clean-'));
  try {
    const id = (
      await runGit(
        gitPath,
        cwd,
        ['hash-object', '-w', '--stdin', `--path=${repoPath}`],
        {
          input: bytes,
          env: {
            ...filterEnv,
            GIT_OBJECT_DIRECTORY: temporaryObjects,
            GIT_ALTERNATE_OBJECT_DIRECTORIES: quotedGitPath(objectsDir),
          },
        },
      )
    ).trim();
    if (!isFullHash(id)) {
      return undefined;
    }
    const written = await looseBlob(temporaryObjects, id, limit);
    if (written !== 'missing') {
      return written;
    }
    const [read] = await readObjects(gitPath, cwd, [id], limit);
    const blob = blobOf(read);
    return blob?.kind === 'object' ? blob.content : undefined;
  } finally {
    await fs
      .rm(temporaryObjects, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 50,
      })
      .catch(() => undefined);
  }
}
