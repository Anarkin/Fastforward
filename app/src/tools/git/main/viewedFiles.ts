import { fsPromises as fs } from '../../../lib/main/files';
import { basename, dirname, join } from 'node:path';
import { isFullHash } from '../../../lib/shared/hashes';
import { isFileRev } from '../shared/fileRevs';
import { fileInRepository } from './repository';
import {
  forbiddenCharacters,
  forbiddenEnd,
  reservedNames,
} from '../shared/windowsNames';
import { hasGitSegment, repositoryFile } from './files';
import { lstatFollowingNoLink, lstatIfThere } from './fileStats';
import { blobAt, blobOf, readObjects } from './objects';

export const maxViewedSize = 256 * 1024 * 1024;

export type ViewedFile =
  | { readonly kind: 'file'; readonly file: string }
  | { readonly kind: 'missing' | 'tooLarge' };

export async function viewedFile(
  gitPath: string,
  cwd: string,
  path: string,
  blob: string | undefined,
  copies: string,
): Promise<ViewedFile> {
  const file = repositoryFile(cwd, path);
  if (blob === undefined) {
    if (hasGitSegment(path)) {
      return { kind: 'missing' };
    }
    return (await lstatFollowingNoLink(cwd, file))?.isFile()
      ? { kind: 'file', file }
      : { kind: 'missing' };
  }
  if (!isFullHash(blob)) {
    return { kind: 'missing' };
  }
  const copy = join(copies, blob.toLowerCase(), copyName(basename(file)));
  const key = copyKey(copy);
  const copying = copiesBeingWritten.get(key);
  if (copying !== undefined) {
    return copying;
  }
  const written = copied(gitPath, cwd, blob, copy).finally(() =>
    copiesBeingWritten.delete(key),
  );
  copiesBeingWritten.set(key, written);
  return written;
}

function copyKey(file: string): string {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? file.toLowerCase()
    : file;
}

const copiesBeingWritten = new Map<string, Promise<ViewedFile>>();

export async function versionCopy(
  gitPath: string,
  file: string,
  rev: string,
  copies: string,
): Promise<ViewedFile> {
  if (!isFileRev(rev)) {
    return { kind: 'missing' };
  }
  const at = await fileInRepository(gitPath, file);
  if (at === undefined) {
    return { kind: 'missing' };
  }
  const blob = await blobAt(gitPath, at.root, rev, at.path);
  return blob === undefined
    ? { kind: 'missing' }
    : viewedFile(gitPath, at.root, at.path, blob, copies);
}

const unnamedOnWindows = new RegExp(forbiddenCharacters.source, 'gu');

function copyName(name: string): string {
  if (process.platform !== 'win32') {
    return name;
  }
  const kept = name
    .replaceAll(unnamedOnWindows, '_')
    .replace(forbiddenEnd, (end) => '_'.repeat(end.length));
  return reservedNames.test(kept) ? `_${kept}` : kept;
}

async function copied(
  gitPath: string,
  cwd: string,
  blob: string,
  copy: string,
): Promise<ViewedFile> {
  if ((await lstatIfThere(copy))?.isFile()) {
    return { kind: 'file', file: copy };
  }
  const read = blobOf(
    (await readObjects(gitPath, cwd, [blob], maxViewedSize))[0],
  );
  if (read === undefined) {
    return { kind: 'missing' };
  }
  if (read.kind === 'tooLarge') {
    return { kind: 'tooLarge' };
  }
  await fs.mkdir(dirname(copy), { recursive: true });
  const written = `${copy}.part`;
  try {
    await fs.writeFile(written, read.content);
    await fs.rename(written, copy);
  } catch (error) {
    await fs.rm(written, { force: true }).catch(() => undefined);
    throw error;
  }
  return { kind: 'file', file: copy };
}
