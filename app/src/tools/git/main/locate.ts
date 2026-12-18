import { execFile } from 'node:child_process';
import { fs } from '../../../lib/main/files';
import {
  isAllowedPath,
  splitWindowsPath,
  windowsEnvValue,
} from '../../../lib/main/paths';
import * as path from 'node:path';

export const minimumGitVersion = [2, 52] as const;

interface FoundGit {
  readonly path: string;
  readonly version: string;
}

export type GitSearch =
  | ({ readonly kind: 'found' } & FoundGit)
  | { readonly kind: 'missing' }
  | ({ readonly kind: 'tooOld' } & FoundGit);

export async function findGit(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
  readVersion: (gitPath: string) => Promise<string> = versionOutput,
): Promise<GitSearch> {
  const candidate = onPath('git', env, platform);
  if (!candidate) {
    return { kind: 'missing' };
  }
  const version = parseVersion(await readVersion(candidate));
  if (!version) {
    return { kind: 'missing' };
  }
  return isSupported(version)
    ? { kind: 'found', path: candidate, version }
    : { kind: 'tooOld', path: candidate, version };
}

export function onPath(
  command: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
  isFile: (file: string, windows: boolean) => boolean = isExecutable,
): string | undefined {
  const windows = platform === 'win32';
  const rawPath = windows
    ? (windowsEnvValue(env, 'PATH') ?? '')
    : (env.PATH ?? '');
  const folders = (
    windows ? splitWindowsPath(rawPath) : rawPath.split(':')
  ).filter((folder) => isAllowedPath(folder, () => false, platform));
  const parsedExtensions = windows
    ? (windowsEnvValue(env, 'PATHEXT') ?? '.EXE;.COM')
        .split(';')
        .filter((extension) => /^\.(?:exe|com)$/i.test(extension))
    : [''];
  const extensions =
    windows && parsedExtensions.length === 0
      ? ['.EXE', '.COM']
      : parsedExtensions;
  for (const folder of folders) {
    for (const extension of extensions) {
      const name = command + extension.toLowerCase();
      const file = windows
        ? path.win32.join(folder, name)
        : path.posix.join(folder, name);
      if (isFile(file, windows)) {
        return file;
      }
    }
  }
  return undefined;
}

function isExecutable(file: string, windows: boolean): boolean {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) {
      return false;
    }
    if (!windows) {
      fs.accessSync(file, fs.constants.X_OK);
    }
    return true;
  } catch {
    return false;
  }
}

type RunFile = (
  file: string,
  args: readonly string[],
  options: { windowsHide: boolean; timeout: number },
  callback: (error: Error | null, stdout: string) => void,
) => void;

export function versionOutput(
  gitPath: string,
  run: RunFile = execFile,
): Promise<string> {
  return new Promise((resolve) => {
    try {
      run(
        gitPath,
        ['--version'],
        { windowsHide: true, timeout: 10_000 },
        (error, stdout) => resolve(error ? '' : stdout),
      );
    } catch {
      resolve('');
    }
  });
}

export function parseVersion(output: string): string | undefined {
  return /^git version (\d+\.\d+(?:\.\d+)?)/.exec(output.trim())?.[1];
}

export function isSupported(version: string): boolean {
  const [major = 0, minor = 0] = version.split('.').map(Number);
  const [needMajor, needMinor] = minimumGitVersion;
  return major > needMajor || (major === needMajor && minor >= needMinor);
}
