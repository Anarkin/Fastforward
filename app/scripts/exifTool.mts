import { brand } from '../src/lib/shared/brand.ts';
import { hasCode } from '../src/lib/shared/errors.ts';
import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

interface ExifToolEntry {
  readonly from: string;
  readonly to: string;
}

export interface ExifToolPackage {
  readonly url: string;
  readonly sha256: string;
  readonly program: string;
  readonly entries: readonly ExifToolEntry[];
}

const version = '13.65.0';

const perlPackage: ExifToolPackage = {
  url: `https://registry.npmjs.org/exiftool-vendored.pl/-/exiftool-vendored.pl-${version}.tgz`,
  sha256: '7d9e7ba967b5e06c39a8f56ff2c895eb18e75a37b621bf0c7b0ff9ec12084d0d',
  program: 'exiftool',
  entries: [
    { from: path.join('package', 'bin', 'exiftool'), to: 'exiftool' },
    { from: path.join('package', 'bin', 'lib'), to: 'lib' },
    { from: path.join('package', 'LICENSE'), to: 'LICENSE' },
  ],
};

const exifToolPackages: Partial<Record<string, ExifToolPackage>> = {
  'win32-x64': {
    url: `https://registry.npmjs.org/exiftool-vendored.exe/-/exiftool-vendored.exe-${version}.tgz`,
    sha256: 'f89f8aca0326f65d5bda255f476a424cdd108a560e558b641ecb18b47203a12e',
    program: 'exiftool.exe',
    entries: [
      { from: path.join('package', 'bin', 'exiftool.exe'), to: 'exiftool.exe' },
      {
        from: path.join('package', 'bin', 'exiftool_files'),
        to: 'exiftool_files',
      },
      { from: path.join('package', 'LICENSE'), to: 'LICENSE' },
    ],
  },
  'darwin-arm64': perlPackage,
  'linux-x64': perlPackage,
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

export function tarCommandOf(
  platform: NodeJS.Platform,
  env: NodeJS.ProcessEnv,
): string {
  return platform === 'win32'
    ? path.win32.join(
        env.SystemRoot ?? env.SYSTEMROOT ?? 'C:\\Windows',
        'System32',
        'tar.exe',
      )
    : 'tar';
}

function unpacked(file: string, into: string): void {
  execFileSync(
    tarCommandOf(process.platform, process.env),
    ['-xzf', file, '-C', into],
    {
      stdio: ['ignore', 'ignore', 'pipe'],
    },
  );
}

export interface ExifToolFetch {
  readonly folder: string;
  readonly archives: string;
  readonly target: string;
  readonly packages?: Partial<Record<string, ExifToolPackage>>;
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
  names: readonly string[],
): boolean {
  const stamp = path.join(folder, stampName);
  try {
    return (
      fs.readFileSync(stamp, 'utf8') === sha256 &&
      names.every((name) => fs.existsSync(path.join(folder, name)))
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

export async function ensureExifTool({
  folder,
  archives,
  target,
  packages = exifToolPackages,
  download = downloaded,
  wait = (milliseconds) => sleep(milliseconds),
  unpack = unpacked,
  rename = fs.renameSync,
}: ExifToolFetch): Promise<'present' | 'unpacked' | 'fetched' | 'unsupported'> {
  const wanted = packages[target];
  if (wanted === undefined) {
    return 'unsupported';
  }
  const targetFolder = path.resolve(folder);
  const names = wanted.entries.map((entry) => entry.to);
  if (isPresent(targetFolder, wanted.sha256, names)) {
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
  const work = fs.mkdtempSync(
    path.join(os.tmpdir(), `${brand.slug}-exiftool-`),
  );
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
    for (const entry of wanted.entries) {
      fs.cpSync(path.join(into, entry.from), path.join(partial, entry.to), {
        recursive: true,
      });
    }
    fs.chmodSync(path.join(partial, wanted.program), 0o755);
    fs.writeFileSync(path.join(partial, stampName), wanted.sha256);
    replaceFolder(
      partial,
      targetFolder,
      () => isPresent(targetFolder, wanted.sha256, names),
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
