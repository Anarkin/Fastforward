import * as path from 'node:path';
import { fsPromises } from '../../../lib/main/files';
import { isFullHash } from '../../../lib/shared/hashes';
import { headCommit } from './commitLookup';
import { fileInRepository } from './repository';
import { runGit } from './run';
import { blobAt } from './objects';
import type {
  FileHistoryListed,
  ListedVersion,
} from '../../../components/versions/shared/versions';

function versionsOf(log: string, root: string): ListedVersion[] {
  const tokens = log.split('\0');
  const versions: ListedVersion[] = [];
  let index = 0;
  while (index + 2 < tokens.length) {
    const hash = tokens[index];
    if (!isFullHash(hash)) {
      index += 1;
      continue;
    }
    const time = tokens[index + 1];
    const subject = tokens[index + 2];
    index += 3;
    const change = tokens[index];
    if (change === undefined || !change.startsWith('\n')) {
      continue;
    }
    const status = change.trim();
    index += 1;
    const oldPath = tokens[index];
    if (oldPath === undefined) {
      break;
    }
    index += 1;
    const renamed = /^[RC]/.test(status);
    const named = renamed ? tokens[index] : oldPath;
    if (renamed) {
      if (named === undefined) {
        break;
      }
      index += 1;
    }
    if (status !== '' && named !== undefined) {
      versions.push({
        rev: hash,
        path: path.join(root, ...named.split('/')),
        date: Number(time) * 1000,
        subject,
        gone: status === 'D',
      });
    }
  }
  return versions;
}

async function diskId(
  gitPath: string,
  root: string,
  file: string,
): Promise<string | undefined> {
  const full = path.join(root, file);
  const stats = await fsPromises.lstat(full).catch(() => undefined);
  if (stats === undefined) {
    return undefined;
  }
  if (stats.isSymbolicLink()) {
    const target =
      process.platform === 'win32'
        ? await fsPromises
            .readlink(full)
            .then((value) => value.replaceAll('\\', '/'))
            .catch(() => undefined)
        : await fsPromises.readlink(full, 'buffer').catch(() => undefined);
    if (target === undefined) {
      return undefined;
    }
    return runGit(gitPath, root, ['hash-object', '--stdin'], {
      input: target,
    }).then(
      (id) => id.trim(),
      () => undefined,
    );
  }
  if (!stats.isFile()) {
    return undefined;
  }
  return runGit(gitPath, root, ['hash-object', '--', file]).then(
    (id) => id.trim(),
    () => undefined,
  );
}

async function readHistoryLog(
  gitPath: string,
  root: string,
  file: string,
): Promise<string> {
  try {
    return await runGit(gitPath, root, [
      'log',
      '--follow',
      '--diff-merges=first-parent',
      '-z',
      '--name-status',
      '--format=%H%x00%ct%x00%s',
      '--',
      file,
    ]);
  } catch (error) {
    if ((await headCommit(gitPath, root)) === undefined) {
      return '';
    }
    throw error;
  }
}

export async function fileHistory(
  gitPath: string,
  file: string,
): Promise<FileHistoryListed | undefined> {
  const at = await fileInRepository(gitPath, file);
  if (at === undefined) {
    return undefined;
  }
  const [log, onDisk, inIndex, atHead] = await Promise.all([
    readHistoryLog(gitPath, at.root, at.path),
    diskId(gitPath, at.root, at.path),
    blobAt(gitPath, at.root, 'index', at.path),
    blobAt(gitPath, at.root, 'HEAD', at.path),
  ]);
  const versions = versionsOf(log, at.root);
  const [newest] = versions;
  return {
    versions,
    staged: inIndex !== undefined && inIndex !== onDisk && inIndex !== atHead,
    changed:
      newest === undefined ||
      newest.gone ||
      onDisk === undefined ||
      onDisk !== atHead,
  };
}
