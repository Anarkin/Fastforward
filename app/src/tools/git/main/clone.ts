import { hasCode } from '../../../lib/shared/errors';
import { fsPromises as fs } from '../../../lib/main/files';
import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { fileURLToPath } from 'node:url';
import { urlProblem, type CloneProgress } from '../shared/clone';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import { isAllowedPath } from '../../../lib/main/paths';
import { isFolder } from './folders';
import { quietFor, remoteTimeout } from './transfers';
import { runGit } from './run';

const progressLine =
  /^(?:remote: )?([^:]+):\s+(\d{1,3})% \(\d+\/\d+\)(?:, (.+))?$/;

export function progressOf(line: string): CloneProgress | undefined {
  const match = progressLine.exec(line.trim().replace(/,? done\.$/, ''));
  if (!match) {
    return undefined;
  }
  const [, phase, percent, detail] = match;
  return {
    phase,
    percent: Number(percent),
    ...(detail !== undefined && { detail }),
  };
}

export function progressReader(
  onProgress: (progress: CloneProgress) => void,
): (chunk: Buffer) => void {
  const decoder = new StringDecoder('utf8');
  let pending = '';
  return (chunk) => {
    const lines = (pending + decoder.write(chunk)).split(/[\r\n]/);
    pending = lines.pop() ?? '';
    for (const line of lines) {
      const progress = progressOf(line);
      if (progress) {
        onProgress(progress);
      }
    }
  };
}

const uncLike = /^[\\/]{2}/;
const fileScheme = /^file:\/\//i;
const fileAuthority = /^file:\/\/([^/\\]+)/i;

export function cloneUrlProblem(
  url: string,
  allowedShare: (server: string) => boolean = () => false,
  platform: NodeJS.Platform = process.platform,
): Sentence | undefined {
  const basic = urlProblem(url);
  if (basic !== undefined) {
    return basic;
  }
  const trimmed = url.trim();
  if (fileScheme.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      const authority = fileAuthority.exec(trimmed)?.[1]?.toLowerCase();
      if (
        parsed.search !== '' ||
        parsed.hash !== '' ||
        parsed.username !== '' ||
        parsed.password !== '' ||
        parsed.port !== '' ||
        (platform === 'win32' &&
          authority !== undefined &&
          !allowedShare(authority))
      ) {
        return strings.clone.urlUnsupported;
      }
      const target = fileURLToPath(parsed, { windows: platform === 'win32' });
      return isAllowedPath(target, allowedShare, platform)
        ? undefined
        : strings.clone.urlUnsupported;
    } catch {
      return strings.clone.urlUnsupported;
    }
  }
  if (
    uncLike.test(trimmed) &&
    !isAllowedPath(trimmed, allowedShare, platform)
  ) {
    return strings.clone.urlUnsupported;
  }
  return undefined;
}

export async function cloneTargetProblem(
  folder: string,
  name: string,
  allowedShare: (server: string) => boolean = () => false,
  platform: NodeJS.Platform = process.platform,
): Promise<Sentence | undefined> {
  if (!isAllowedPath(folder, allowedShare, platform)) {
    return strings.clone.notFullPath(folder);
  }
  if (!(await isFolder(folder))) {
    return strings.clone.noFolder(folder);
  }
  const target = path.join(folder, name);
  try {
    const stats = await fs.lstat(target);
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      return strings.clone.taken(target);
    }
    const entries = await fs.readdir(target);
    return entries.length === 0 ? undefined : strings.clone.taken(target);
  } catch (error) {
    return hasCode(error, 'ENOENT') ? undefined : strings.clone.taken(target);
  }
}

export function cloningFolder(target: string): string {
  return path.join(
    path.dirname(target),
    `.${path.basename(target)}.cloning-${randomBytes(4).toString('hex')}`,
  );
}

async function makeWritable(item: string): Promise<void> {
  const stats = await fs.lstat(item).catch(() => undefined);
  if (stats === undefined || stats.isSymbolicLink()) {
    return;
  }
  if (stats.isDirectory()) {
    if (process.platform === 'win32') {
      await fs.chmod(item, 0o777).catch(() => undefined);
    } else if ((stats.mode & 0o700) !== 0o700) {
      await fs
        .chmod(item, (stats.mode & 0o7777) | 0o700)
        .catch(() => undefined);
    }
    const entries = await fs
      .readdir(item, { withFileTypes: true })
      .catch(() => []);
    for (const entry of entries) {
      if (!entry.isSymbolicLink()) {
        await makeWritable(path.join(item, entry.name));
      }
    }
    return;
  }
  if (process.platform === 'win32' && (stats.mode & 0o200) === 0) {
    await fs.chmod(item, 0o666).catch(() => undefined);
  }
}

export async function removeClone(cloned: string): Promise<void> {
  if (process.platform === 'win32') {
    await makeWritable(cloned);
  }
  try {
    await fs.rm(cloned, { recursive: true, force: true, maxRetries: 10 });
  } catch (error) {
    if (!hasCode(error, 'EPERM') && !hasCode(error, 'EACCES')) {
      throw error;
    }
    await makeWritable(cloned);
    await fs.rm(cloned, { recursive: true, force: true, maxRetries: 10 });
  }
}

const placeAttempts = 10;

const placeRetryDelay = 100;

export async function placeClone(
  cloned: string,
  target: string,
): Promise<boolean> {
  const existing = await fs.lstat(target).catch(() => undefined);
  if (
    existing !== undefined &&
    !existing.isSymbolicLink() &&
    existing.isDirectory()
  ) {
    await fs.rmdir(target).catch(() => undefined);
  }
  const taken = () =>
    fs.lstat(target).then(
      () => true,
      () => false,
    );
  for (let attempt = 1; ; attempt += 1) {
    if (await taken()) {
      return false;
    }
    try {
      await fs.rename(cloned, target);
      return true;
    } catch {
      if (attempt === placeAttempts) {
        return false;
      }
      await new Promise((resolve) => setTimeout(resolve, placeRetryDelay));
    }
  }
}

export async function cloneRepository(
  gitPath: string,
  folder: string,
  url: string,
  name: string,
  {
    timeout = remoteTimeout,
    stop = new AbortController().signal,
    onProgress = () => undefined,
  }: {
    readonly timeout?: number;
    readonly stop?: AbortSignal;
    readonly onProgress?: (progress: CloneProgress) => void;
  } = {},
): Promise<void> {
  const quiet = quietFor(timeout);
  try {
    await runGit(
      gitPath,
      folder,
      [
        '-c',
        'protocol.allow=never',
        '-c',
        'protocol.http.allow=always',
        '-c',
        'protocol.https.allow=always',
        '-c',
        'protocol.ssh.allow=always',
        '-c',
        'protocol.git.allow=always',
        '-c',
        'protocol.file.allow=always',
        'clone',
        '--progress',
        '--end-of-options',
        url,
        name,
      ],
      {
        signal: AbortSignal.any([quiet.stalled, stop]),
        runsUserCode: true,
        onActivity: quiet.heard,
        onErrorOutput: progressReader(onProgress),
        progress: true,
      },
    );
  } catch (error) {
    if (quiet.stalled.aborted) {
      throw new Error(strings.errors.cloneStalled(Math.round(timeout / 1000)), {
        cause: error,
      });
    }
    throw error;
  } finally {
    quiet.end();
  }
}
