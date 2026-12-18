import { brand } from '../src/lib/shared/brand.ts';
import { hasCode } from '../src/lib/shared/errors.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

export interface SevenZipPackage {
  readonly url: string;
  readonly sha256: string;
  readonly unpacked: string;
  readonly program: string;
  readonly files: readonly string[];
}

const release = 'https://github.com/ip7z/7zip/releases/download/26.06';

const sevenZipPackages: Partial<Record<string, SevenZipPackage>> = {
  'win32-x64': {
    url: `${release}/7z2606-x64.msi`,
    sha256: '6dc822569e777d9a3ecd5ffcbc22b55600af87e6c5d9810a64e8566cf5a4af9f',
    unpacked: path.join('Files', '7-Zip'),
    program: '7z.exe',
    files: ['7z.dll', 'License.txt'],
  },
  'darwin-arm64': {
    url: `${release}/7z2606-mac.tar.xz`,
    sha256: 'b6f17920b4240940461dac8ef4009891881ac44d2a5ead625ede2ec8472185dd',
    unpacked: '.',
    program: '7zz',
    files: ['License.txt'],
  },
  'linux-x64': {
    url: `${release}/7z2606-linux-x64.tar.xz`,
    sha256: '2b539cf067b2ad48e1baa5093dbaa8818b73542d1222a0ffde9dc5f2922ea62e',
    unpacked: '.',
    program: '7zz',
    files: ['License.txt'],
  },
};

const stampName = '.sha256';

const waitsBetweenDownloads = [2000, 5000, 10_000, 20_000];

const downloadTimeoutMs = 60_000;

async function downloaded(url: string): Promise<Uint8Array> {
  const response = await fetch(url, {
    signal: AbortSignal.timeout(downloadTimeoutMs),
  });
  if (!response.ok) {
    throw new Error(`Downloading ${url} failed with ${response.status}.`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

async function downloadedInTime(
  url: string,
  download: (url: string) => Promise<Uint8Array>,
  wait: (milliseconds: number) => Promise<void>,
): Promise<Uint8Array> {
  for (const milliseconds of waitsBetweenDownloads) {
    try {
      return await download(url);
    } catch (error) {
      console.warn(
        `${String(error)} Downloading it again in ${milliseconds / 1000} seconds.`,
      );
      await wait(milliseconds);
    }
  }
  return download(url);
}

function unpacked(file: string, into: string): void {
  if (file.endsWith('.msi')) {
    const run = spawnSync(
      'msiexec',
      ['/a', `"${file}"`, '/qn', `TARGETDIR="${into}"`],
      { stdio: 'ignore', windowsVerbatimArguments: true },
    );
    if (run.status !== 0) {
      throw new Error(`msiexec could not unpack ${file}: ${run.status}`);
    }
    return;
  }
  execFileSync('tar', ['-xJf', file, '-C', into], { stdio: 'ignore' });
}

export interface SevenZipFetch {
  readonly folder: string;
  readonly archives: string;
  readonly target: string;
  readonly packages?: Partial<Record<string, SevenZipPackage>>;
  readonly download?: (url: string) => Promise<Uint8Array>;
  readonly wait?: (milliseconds: number) => Promise<void>;
  readonly unpack?: (file: string, into: string) => void;
  readonly rename?: (from: string, to: string) => void;
}

function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function keptArchive(file: string, sha256: string): Uint8Array | undefined {
  try {
    const bytes = new Uint8Array(fs.readFileSync(file));
    return sha256Of(bytes) === sha256 ? bytes : undefined;
  } catch {
    return undefined;
  }
}

function removeQuietly(target: string): void {
  try {
    fs.rmSync(target, {
      recursive: true,
      force: true,
      maxRetries: 5,
      retryDelay: 50,
    });
  } catch {
    return;
  }
}

function isPresent(
  folder: string,
  sha256: string,
  files: readonly string[],
): boolean {
  const stamp = path.join(folder, stampName);
  try {
    return (
      fs.readFileSync(stamp, 'utf8') === sha256 &&
      files.every((file) => fs.existsSync(path.join(folder, file)))
    );
  } catch {
    return false;
  }
}

function writeFileAtomically(
  file: string,
  bytes: Uint8Array,
  sha256: string,
  rename: (from: string, to: string) => void,
): void {
  const staged = `${file}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(staged, bytes);
    try {
      rename(staged, file);
    } catch (error) {
      if (keptArchive(file, sha256) === undefined) {
        throw error;
      }
    }
  } finally {
    removeQuietly(staged);
  }
}

function replaceFolder(
  staged: string,
  target: string,
  ready: () => boolean,
  rename: (from: string, to: string) => void,
): void {
  const backup = path.join(
    path.dirname(target),
    `${path.basename(target)}.old-${process.pid}-${randomUUID()}`,
  );
  let movedAside = false;
  let discardBackup = false;
  try {
    try {
      rename(target, backup);
      movedAside = true;
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) {
        if (ready()) {
          return;
        }
        throw error;
      }
    }
    try {
      rename(staged, target);
      discardBackup = movedAside;
    } catch (error) {
      if (ready()) {
        discardBackup = movedAside;
        return;
      }
      if (movedAside) {
        try {
          rename(backup, target);
        } catch {
          if (ready()) {
            discardBackup = true;
            return;
          }
          throw error;
        }
      }
      throw error;
    }
  } finally {
    if (discardBackup) {
      removeQuietly(backup);
    }
  }
}

export async function ensureSevenZip({
  folder,
  archives,
  target,
  packages = sevenZipPackages,
  download = downloaded,
  wait = (milliseconds) => sleep(milliseconds),
  unpack = unpacked,
  rename = fs.renameSync,
}: SevenZipFetch): Promise<'present' | 'unpacked' | 'fetched' | 'unsupported'> {
  const wanted = packages[target];
  if (wanted === undefined) {
    return 'unsupported';
  }
  const targetFolder = path.resolve(folder);
  const files = [wanted.program, ...wanted.files];
  if (isPresent(targetFolder, wanted.sha256, files)) {
    return 'present';
  }
  const archive = path.join(archives, path.posix.basename(wanted.url));
  const kept = keptArchive(archive, wanted.sha256);
  const bytes = kept ?? (await downloadedInTime(wanted.url, download, wait));
  if (kept === undefined) {
    const sha256 = sha256Of(bytes);
    if (sha256 !== wanted.sha256) {
      throw new Error(
        `${wanted.url} has the SHA-256 ${sha256} rather than ${wanted.sha256}, so it is left out.`,
      );
    }
    fs.mkdirSync(archives, { recursive: true });
    writeFileAtomically(archive, bytes, wanted.sha256, rename);
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `${brand.slug}-7zip-`));
  let partial: string | undefined;
  try {
    const asset = path.join(work, path.posix.basename(wanted.url));
    fs.writeFileSync(asset, bytes);
    const into = path.join(work, 'unpacked');
    fs.mkdirSync(into);
    unpack(asset, into);
    fs.mkdirSync(path.dirname(targetFolder), { recursive: true });
    partial = fs.mkdtempSync(
      path.join(
        path.dirname(targetFolder),
        `${path.basename(targetFolder)}.partial-`,
      ),
    );
    for (const file of files) {
      fs.copyFileSync(
        path.join(into, wanted.unpacked, file),
        path.join(partial, file),
      );
    }
    fs.chmodSync(path.join(partial, wanted.program), 0o755);
    fs.writeFileSync(path.join(partial, stampName), wanted.sha256);
    replaceFolder(
      partial,
      targetFolder,
      () => isPresent(targetFolder, wanted.sha256, files),
      rename,
    );
  } finally {
    if (partial !== undefined) {
      removeQuietly(partial);
    }
    removeQuietly(work);
  }
  return kept === undefined ? 'fetched' : 'unpacked';
}
