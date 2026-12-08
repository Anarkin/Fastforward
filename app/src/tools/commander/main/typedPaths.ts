import { isAllowedPath, shareServerOf } from '../../../lib/main/paths';
import type { BookmarkSystem } from './bookmarks';

export interface PathTyping extends BookmarkSystem {
  readonly variable: (name: string) => string | undefined;
  readonly home: string | undefined;
  readonly knownFolder:
    ((name: string) => Promise<string | undefined>) | undefined;
}

const windowsPathVariables = new Set([
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'HOME',
  'APPDATA',
  'LOCALAPPDATA',
  'TEMP',
  'TMP',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMW6432',
  'PROGRAMDATA',
  'COMMONPROGRAMFILES',
  'COMMONPROGRAMFILES(X86)',
  'COMMONPROGRAMW6432',
  'SYSTEMROOT',
  'WINDIR',
  'SYSTEMDRIVE',
  'PUBLIC',
  'ALLUSERSPROFILE',
  'ONEDRIVE',
  'ONEDRIVECOMMERCIAL',
  'ONEDRIVECONSUMER',
]);

const posixPathVariables = new Set([
  'HOME',
  'TMPDIR',
  'TEMP',
  'TMP',
  'XDG_CONFIG_HOME',
  'XDG_DATA_HOME',
  'XDG_CACHE_HOME',
  'XDG_STATE_HOME',
  'XDG_RUNTIME_DIR',
  'XDG_DOWNLOAD_DIR',
  'XDG_DOCUMENTS_DIR',
  'XDG_DESKTOP_DIR',
]);

export function pathVariable(
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform,
): (name: string) => string | undefined {
  if (platform !== 'win32') {
    return (name) => (posixPathVariables.has(name) ? env[name] : undefined);
  }
  return (name) => {
    const upper = name.toUpperCase();
    if (!windowsPathVariables.has(upper)) {
      return undefined;
    }
    if (env[name] !== undefined) {
      return env[name];
    }
    if (env[upper] !== undefined) {
      return env[upper];
    }
    const key = Object.keys(env).find((each) => each.toUpperCase() === upper);
    return key === undefined ? undefined : env[key];
  };
}

const quoted = /^"[^"]*"$/;
const driveAlone = /^[a-z]:$/i;
const windowsVariable = /%([^%]+)%/g;
const posixVariable = /\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*))/g;
const windowsHome = /^~(?=$|[\\/])/;
const posixHome = /^~(?=$|\/)/;
const knownName = /^shell:([A-Za-z0-9 _-]+)([\\/].*)?$/i;
const uncPrefix = /^[\\/]{2}/;

function withVariables(
  typed: string,
  { platform, variable }: PathTyping,
): string {
  return platform === 'win32'
    ? typed.replaceAll(
        windowsVariable,
        (whole, name: string) => variable(name) ?? whole,
      )
    : typed.replaceAll(
        posixVariable,
        (whole, braced: string | undefined, bare: string | undefined) =>
          variable(braced ?? bare ?? '') ?? whole,
      );
}

function withHome(typed: string, { platform, home }: PathTyping): string {
  const tilde = platform === 'win32' ? windowsHome : posixHome;
  return home !== undefined && tilde.test(typed)
    ? `${home}${typed.slice(1)}`
    : typed;
}

async function withKnownFolder(
  typed: string,
  { platform, knownFolder }: PathTyping,
): Promise<string> {
  const known = platform === 'win32' ? knownName.exec(typed) : null;
  if (known === null || knownFolder === undefined) {
    return typed;
  }
  const [, name = '', rest = ''] = known;
  const folder = await knownFolder(`shell:${name}`);
  return folder === undefined ? typed : `${folder}${rest}`;
}

export async function typedPath(
  typed: string,
  from: string,
  system: PathTyping,
): Promise<string | undefined> {
  const trimmed = typed.trim();
  const unquoted = quoted.test(trimmed) ? trimmed.slice(1, -1).trim() : trimmed;
  if (unquoted === '' || unquoted.includes('\0')) {
    return undefined;
  }
  const whole = await withKnownFolder(
    withHome(withVariables(unquoted, system), system),
    system,
  );
  const pathPlatform = system.paths.sep === '\\' ? 'win32' : 'linux';
  if (
    whole.includes('\0') ||
    (pathPlatform === 'win32' &&
      uncPrefix.test(whole) &&
      shareServerOf(whole) === undefined)
  ) {
    return undefined;
  }
  const resolved = system.paths.resolve(
    from,
    system.platform === 'win32' && driveAlone.test(whole)
      ? `${whole}\\`
      : whole,
  );
  return isAllowedPath(resolved, () => true, pathPlatform)
    ? resolved
    : undefined;
}
