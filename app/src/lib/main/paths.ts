import * as path from 'node:path';
import { maxLookedPathLength } from '../shared/partLooks';

export function sameRoot(a: string, b: string): boolean {
  return path.relative(a, b) === '';
}

const uncPath = /^[\\/]{2}/;
const devicePath = /^[\\/]{2}[.?][\\/]/;
const shareRoot = /^[\\/]{2}([^\\/]+)[\\/]([^\\/]+)/;
const driveAbsolute = /^[A-Za-z]:[\\/]/;
const windowsReservedDevice =
  /^(?:con|prn|aux|nul|com[1-9\u00b9\u00b2\u00b3]|lpt[1-9\u00b9\u00b2\u00b3])(?:\s*(?:\..*)?)$/i;
const localShares = new Set(['wsl.localhost']);

export function isDevicePath(
  rawPath: string,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (/^\\\\[.?]\\/.test(rawPath)) {
    return true;
  }
  if (platform !== 'win32') {
    return false;
  }
  if (devicePath.test(rawPath)) {
    return true;
  }
  for (const segment of rawPath.split(/[\\/]+/)) {
    if (segment === '') {
      continue;
    }
    const base = segment.replace(/:.*$/, '').trimEnd();
    if (windowsReservedDevice.test(base)) {
      return true;
    }
  }
  return false;
}

export function isLocalShare(server: string): boolean {
  return localShares.has(server.toLowerCase());
}

export function shareServerOf(value: string): string | undefined {
  if (value.includes('\0') || devicePath.test(value)) {
    return undefined;
  }
  const matched = shareRoot.exec(value);
  if (matched === null) {
    return undefined;
  }
  const [, server = '', share = ''] = matched;
  if (server === '.' || server === '..' || share === '.' || share === '..') {
    return undefined;
  }
  return server.toLowerCase();
}

export function isAllowedPath(
  value: unknown,
  allowedShare: (server: string) => boolean = () => false,
  platform: NodeJS.Platform = process.platform,
): value is string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > maxLookedPathLength ||
    value.includes('\0')
  ) {
    return false;
  }
  if (platform !== 'win32') {
    return value.startsWith('/') && !value.startsWith('//');
  }
  if (devicePath.test(value)) {
    return false;
  }
  if (uncPath.test(value)) {
    const server = shareServerOf(value);
    return server !== undefined && allowedShare(server);
  }
  return driveAbsolute.test(value);
}

export function windowsEnvValue(
  env: NodeJS.ProcessEnv,
  name: string,
): string | undefined {
  const upper = name.toUpperCase();
  const key = Object.keys(env).findLast(
    (each) => each.toUpperCase() === upper && env[each] !== undefined,
  );
  return key === undefined ? undefined : env[key];
}

export function splitWindowsPath(value: string): string[] {
  const entries: string[] = [];
  let current = '';
  let quoted = false;
  for (const char of value) {
    if (char === '"') {
      quoted = !quoted;
    } else if (char === path.win32.delimiter && !quoted) {
      entries.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  entries.push(current);
  return entries;
}
