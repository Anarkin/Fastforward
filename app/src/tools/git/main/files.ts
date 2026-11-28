import type { ImageRead } from '../../../components/diff/main/imageReads';
import { fsPromises as fs } from '../../../lib/main/files';
import { isAbsolute, join, relative, sep } from 'node:path';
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
): Promise<Map<string, string>> {
  const texts = new Map<string, string>();
  const codePage = await systemCodePage(process.platform);
  for (const read of await readObjects(gitPath, cwd, ids, maxFileSize)) {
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
): Promise<FileContent> {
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
    const content = await fs.readFile(file);
    return (await linkCheckedOutAsFile(gitPath, cwd, path, content))
      ? linkContent(content.toString('utf8'))
      : toContent(content, id);
  }
  const [read] = await readObjects(
    gitPath,
    cwd,
    [`${hash}:${path}`],
    maxFileSize,
  );
  const blob = blobOf(read);
  if (blob?.kind === 'object') {
    return blob.mode === linkMode
      ? linkContent(blob.content.toString('utf8'))
      : toContent(blob.content, blob.id);
  }
  const entry = await runGit(gitPath, cwd, [
    'ls-tree',
    '-z',
    '--long',
    hash,
    '--',
    path,
  ]);
  const [mode, type, object, size] = entry
    .slice(0, entry.indexOf('\t'))
    .split(/ +/);
  if (!mode) {
    throw new Error(strings.errors.notInCommit(path, hash));
  }
  if (type === 'commit') {
    return submoduleContent(object);
  }
  return Number(size) > maxFileSize
    ? binaryContent(object)
    : toContent(
        await runGitBytes(gitPath, cwd, ['cat-file', 'blob', object]),
        object,
      );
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
    const stats = await lstatFollowingNoLink(cwd, file);
    if (!stats?.isFile()) {
      return { kind: 'missing' };
    }
    return stats.size > limit
      ? { kind: 'tooLarge' }
      : { kind: 'image', bytes: await fs.readFile(file) };
  }
  const blob = blobOf((await readObjects(gitPath, cwd, [id], limit))[0]);
  if (!blob) {
    return { kind: 'missing' };
  }
  return blob.kind === 'tooLarge'
    ? { kind: 'tooLarge' }
    : { kind: 'image', bytes: blob.content };
}

export async function cleanWorkingFile(
  gitPath: string,
  cwd: string,
  path: string,
  limit: number,
): Promise<Buffer | undefined> {
  const file = repositoryFile(cwd, path);
  const stats = await fs.stat(file).catch(() => undefined);
  if (stats?.isFile() !== true || stats.size > limit) {
    return undefined;
  }
  const id = (
    await runGit(gitPath, cwd, [
      'hash-object',
      '-w',
      `--path=${path}`,
      '--',
      file,
    ])
  ).trim();
  const [read] = await readObjects(gitPath, cwd, [id], limit);
  const blob = blobOf(read);
  return blob?.kind === 'object' ? blob.content : undefined;
}
