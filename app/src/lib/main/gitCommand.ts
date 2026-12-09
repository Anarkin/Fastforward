import { win32 } from 'node:path';
import { fs } from './files';
import { windowsEnvValue } from './paths';

export const gitGuards = [
  '-c',
  'safe.bareRepository=explicit',
  '-c',
  'protocol.ext.allow=never',
];

const elsewhere = [
  'GIT_DIR',
  'GIT_WORK_TREE',
  'GIT_INDEX_FILE',
  'GIT_OBJECT_DIRECTORY',
  'GIT_COMMON_DIR',
  'GIT_GLOB_PATHSPECS',
  'GIT_NOGLOB_PATHSPECS',
  'GIT_ICASE_PATHSPECS',
  'GIT_NAMESPACE',
  'GIT_ALTERNATE_OBJECT_DIRECTORIES',
  'GIT_QUARANTINE_PATH',
  'GIT_SHALLOW_FILE',
];

const ofTheLauncher =
  /^GIT_(?:CONFIG_(?:PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)|EXEC_PATH|REFLOG_ACTION)$/;

const askpassOfVsCode = /^VSCODE_GIT_(?:ASKPASS_|IPC_)/;

function envKey(name: string, platform: NodeJS.Platform): string {
  return platform === 'win32' ? name.toUpperCase() : name;
}

export function withEnvOverrides(
  base: NodeJS.ProcessEnv,
  overrides: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    if (value !== undefined) {
      env[key] = value;
    }
  }
  for (const [key, value] of Object.entries(overrides)) {
    if (platform === 'win32') {
      const upper = key.toUpperCase();
      for (const existing of Object.keys(env)) {
        if (existing.toUpperCase() === upper) {
          delete env[existing];
        }
      }
    }
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }
  return env;
}

export function inheritedEnv(
  sourceEnv: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  const env = { ...sourceEnv };
  const names = Object.keys(env);
  const askedByVsCode = names.some(
    (name) =>
      env[name] !== undefined && askpassOfVsCode.test(envKey(name, platform)),
  );
  for (const name of names) {
    const normalized = envKey(name, platform);
    if (
      env[name] === undefined ||
      elsewhere.includes(normalized) ||
      ofTheLauncher.test(normalized) ||
      askpassOfVsCode.test(normalized) ||
      (askedByVsCode && normalized === 'GIT_ASKPASS')
    ) {
      delete env[name];
    }
  }
  return env;
}

export function gitEnv(
  pathspecMagic = false,
  sourceEnv: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): NodeJS.ProcessEnv {
  return withEnvOverrides(
    inheritedEnv(sourceEnv, platform),
    {
      GIT_OPTIONAL_LOCKS: '0',
      LC_ALL: 'C',
      GIT_FLUSH: '0',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ADVICE: '0',
      GIT_NO_LAZY_FETCH: '1',
      GIT_LITERAL_PATHSPECS: pathspecMagic ? '0' : '1',
    },
    platform,
  );
}

export interface GitCommand {
  readonly command: string;
  readonly env: NodeJS.ProcessEnv;
}

const msystems = ['ucrt64', 'clangarm64', 'mingw64', 'mingw32'];

export function realGit(
  launcher: string,
  env: NodeJS.ProcessEnv = process.env,
  platform = process.platform,
  exists: (file: string) => boolean = fs.existsSync,
): GitCommand | undefined {
  const { dir, base } = win32.parse(launcher);
  const root = win32.dirname(dir);
  const msystem = msystems.find((name) =>
    exists(win32.join(root, name, 'bin', 'git.exe')),
  );
  if (
    platform !== 'win32' ||
    base.toLowerCase() !== 'git.exe' ||
    win32.basename(dir).toLowerCase() !== 'cmd' ||
    !exists(win32.join(root, 'usr', 'bin', 'sh.exe')) ||
    msystem === undefined
  ) {
    return undefined;
  }
  const pathKey =
    Object.keys(env).findLast(
      (key) => key.toUpperCase() === 'PATH' && env[key] !== undefined,
    ) ??
    Object.keys(env).find((key) => key.toUpperCase() === 'PATH') ??
    'PATH';
  const homeDrive = windowsEnvValue(env, 'HOMEDRIVE');
  const homePath = windowsEnvValue(env, 'HOMEPATH');
  const drive =
    homeDrive === undefined || homePath === undefined
      ? undefined
      : homeDrive + homePath;
  const home =
    windowsEnvValue(env, 'HOME') ??
    (drive !== undefined && exists(drive)
      ? drive
      : windowsEnvValue(env, 'USERPROFILE'));
  return {
    command: win32.join(root, msystem, 'bin', 'git.exe'),
    env: {
      MSYSTEM: msystem.toUpperCase(),
      [pathKey]: [
        win32.join(root, msystem, 'bin'),
        win32.join(root, 'usr', 'bin'),
        ...(home === undefined ? [] : [win32.join(home, 'bin')]),
        ...(env[pathKey] === undefined ? [] : [env[pathKey]]),
      ].join(';'),
    },
  };
}

const realGits = new Map<string, GitCommand>();

export function gitCommand(gitPath: string): GitCommand {
  let found = realGits.get(gitPath);
  if (found === undefined) {
    found = realGit(gitPath) ?? { command: gitPath, env: {} };
    realGits.set(gitPath, found);
  }
  return found;
}
