import type { RenamePair } from './changeFiles';

interface StemAndExt {
  readonly stem: string;
  readonly ext: string;
  readonly dotExt: string;
}

export function splitStemAndExt(name: string, folder: boolean): StemAndExt {
  if (folder) {
    return { stem: name, ext: '', dotExt: '' };
  }
  const dot = name.lastIndexOf('.');
  if (dot <= 0) {
    return { stem: name, ext: '', dotExt: '' };
  }
  return {
    stem: name.slice(0, dot),
    ext: name.slice(dot + 1),
    dotExt: name.slice(dot),
  };
}

function lastSeparatorIndex(
  relative: string,
  platform: string | undefined,
): number {
  return platform === 'win32'
    ? Math.max(relative.lastIndexOf('/'), relative.lastIndexOf('\\'))
    : relative.lastIndexOf('/');
}

export function relativeDirOf(relative: string, platform?: string): string {
  const slash = lastSeparatorIndex(relative, platform);
  return slash === -1 ? '' : relative.slice(0, slash);
}

export function relativeBaseOf(relative: string, platform?: string): string {
  const slash = lastSeparatorIndex(relative, platform);
  return slash === -1 ? relative : relative.slice(slash + 1);
}

export function isSafeRelative(relative: string, platform?: string): boolean {
  if (relative === '' || relative.includes('\0')) {
    return false;
  }
  if (platform === 'win32') {
    if (/^[\\/]/.test(relative) || /^[A-Za-z]:/.test(relative)) {
      return false;
    }
    const parts = relative.split(/[\\/]/);
    return parts.every((part) => part !== '' && part !== '.' && part !== '..');
  }
  if (relative.startsWith('/')) {
    return false;
  }
  const parts = relative.split('/');
  return parts.every((part) => part !== '' && part !== '.' && part !== '..');
}

export function joinRelative(
  dir: string,
  name: string,
  separator = '/',
): string {
  if (dir === '') {
    return name;
  }
  return `${dir}${separator}${name}`;
}

export function separatorOf(
  relative: string,
  platform: string | undefined,
): string {
  if (platform === 'win32' && relative.includes('\\')) {
    return '\\';
  }
  if (relative.includes('/')) {
    return '/';
  }
  return platform === 'win32' ? '\\' : '/';
}

export function keyForPlatform(
  name: string,
  platform: string | undefined,
): string {
  return platform === 'win32' || platform === 'darwin'
    ? name.normalize('NFC').toLowerCase()
    : name;
}

function normalizedPrefixKey(
  relative: string,
  platform: string | undefined,
): string {
  const unified =
    platform === 'win32' ? relative.replaceAll('\\', '/') : relative;
  return keyForPlatform(unified, platform);
}

function depthOfRelative(
  relative: string,
  platform: string | undefined,
): number {
  const pattern = platform === 'win32' ? /[\\/]+/ : /\/+/;
  return relative.split(pattern).filter(Boolean).length;
}

function sliceAfterSegments(
  relative: string,
  segmentCount: number,
  platform: string | undefined,
): string {
  const isSeparator = (char: string) =>
    char === '/' || (platform === 'win32' && char === '\\');
  let index = 0;
  let seen = 0;
  while (index < relative.length) {
    while (index < relative.length && isSeparator(relative[index])) {
      index++;
    }
    if (index >= relative.length) {
      break;
    }
    while (index < relative.length && !isSeparator(relative[index])) {
      index++;
    }
    seen++;
    if (seen === segmentCount) {
      return relative.slice(index);
    }
  }
  return '';
}

export function remapRelative(
  relative: string,
  completed: readonly RenamePair[],
  platform: string | undefined,
): string {
  const groups: RenamePair[][] = [];
  let currentDepth: number | undefined;
  for (const pair of completed) {
    const depth = depthOfRelative(pair.from, platform);
    if (depth !== currentDepth) {
      groups.push([pair]);
      currentDepth = depth;
    } else {
      groups.at(-1)?.push(pair);
    }
  }
  let current = relative;
  for (const group of groups) {
    const currentKey = normalizedPrefixKey(current, platform);
    for (const pair of group) {
      const fromKey = normalizedPrefixKey(pair.from, platform);
      if (currentKey === fromKey) {
        current = pair.to;
        break;
      }
      const prefix = `${fromKey}/`;
      if (currentKey.startsWith(prefix)) {
        const rest = sliceAfterSegments(
          current,
          depthOfRelative(pair.from, platform),
          platform,
        );
        current = `${pair.to}${rest}`;
        break;
      }
    }
  }
  return current;
}

function rootSegmentsOf(
  rootFolder: string,
  platform: string | undefined,
): string[] {
  const splitPattern = platform === 'win32' ? /[\\/]+/ : /\/+/;
  if (platform !== 'win32') {
    return rootFolder.split(splitPattern).filter(Boolean);
  }
  let rest = rootFolder;
  const extendedUnc = /^[\\/]{2}[?.][\\/]UNC[\\/]+[^\\/]+[\\/]+[^\\/]+/i.exec(
    rest,
  );
  if (extendedUnc !== null) {
    rest = rest.slice(extendedUnc[0].length);
  } else {
    const extendedDrive = /^[\\/]{2}[?.][\\/][A-Za-z]:/.exec(rest);
    if (extendedDrive !== null) {
      rest = rest.slice(extendedDrive[0].length);
    } else {
      const uncRoot = /^[\\/]{2}[^\\/]+[\\/]+[^\\/]+/.exec(rest);
      if (uncRoot !== null) {
        rest = rest.slice(uncRoot[0].length);
      } else {
        rest = rest.replace(/^[A-Za-z]:/, '');
      }
    }
  }
  return rest.split(splitPattern).filter(Boolean);
}

export function parentNameOf(
  rootFolder: string,
  relative: string,
  depth = 1,
  platform?: string,
): string {
  if (!Number.isInteger(depth) || depth < 1) {
    return '';
  }
  const splitPattern = platform === 'win32' ? /[\\/]+/ : /\/+/;
  const rootParts = rootSegmentsOf(rootFolder, platform);
  const relDir = relativeDirOf(relative, platform);
  const relParts =
    relDir === '' ? [] : relDir.split(splitPattern).filter(Boolean);
  const combined = [...rootParts, ...relParts];
  return combined.at(-depth) ?? '';
}
