import * as path from 'node:path';
import { maxLookedPathLength } from '../shared/partLooks';

export function sameRoot(a: string, b: string): boolean {
  return path.relative(a, b) === '';
}

const uncPath = /^[\\/]{2}/;
const devicePath = /^[\\/]{2}[.?][\\/]/;
const shareRoot = /^[\\/]{2}([^\\/]+)[\\/]([^\\/]+)/;
const driveAbsolute = /^[A-Za-z]:[\\/]/;
const localShares = new Set(['wsl.localhost']);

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
