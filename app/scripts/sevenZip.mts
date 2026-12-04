import { brand } from '../src/lib/shared/brand.ts';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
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

async function downloaded(url: string): Promise<Uint8Array> {
  const response = await fetch(url);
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
}

function sha256Of(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function keptArchive(file: string, sha256: string): Uint8Array | undefined {
  if (!fs.existsSync(file)) {
    return undefined;
  }
  const bytes = new Uint8Array(fs.readFileSync(file));
  return sha256Of(bytes) === sha256 ? bytes : undefined;
}

export async function ensureSevenZip({
  folder,
  archives,
  target,
  packages = sevenZipPackages,
  download = downloaded,
  wait = (milliseconds) => sleep(milliseconds),
  unpack = unpacked,
}: SevenZipFetch): Promise<'present' | 'unpacked' | 'fetched' | 'unsupported'> {
  const wanted = packages[target];
  if (wanted === undefined) {
    return 'unsupported';
  }
  const files = [wanted.program, ...wanted.files];
  const stamp = path.join(folder, stampName);
  if (
    fs.existsSync(stamp) &&
    fs.readFileSync(stamp, 'utf8') === wanted.sha256 &&
    files.every((file) => fs.existsSync(path.join(folder, file)))
  ) {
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
    fs.writeFileSync(archive, bytes);
  }
  const work = fs.mkdtempSync(path.join(os.tmpdir(), `${brand.slug}-7zip-`));
  try {
    const asset = path.join(work, path.posix.basename(wanted.url));
    fs.writeFileSync(asset, bytes);
    const into = path.join(work, 'unpacked');
    fs.mkdirSync(into);
    unpack(asset, into);
    const partial = `${folder}.partial`;
    fs.rmSync(partial, { recursive: true, force: true });
    fs.mkdirSync(partial, { recursive: true });
    for (const file of files) {
      fs.copyFileSync(
        path.join(into, wanted.unpacked, file),
        path.join(partial, file),
      );
    }
    fs.chmodSync(path.join(partial, wanted.program), 0o755);
    fs.writeFileSync(path.join(partial, stampName), wanted.sha256);
    fs.rmSync(folder, { recursive: true, force: true });
    fs.renameSync(partial, folder);
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
  return kept === undefined ? 'fetched' : 'unpacked';
}
