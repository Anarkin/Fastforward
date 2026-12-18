import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { maxRefName } from './protocol';

const forbiddenChars = /[~^:?*[\\\s]/;

function hasForbiddenChar(name: string): boolean {
  if (forbiddenChars.test(name)) {
    return true;
  }
  for (let index = 0; index < name.length; index++) {
    const code = name.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

export function refNameProblem(
  name: string,
  kind: 'branch' | 'tag',
): Sentence | undefined {
  if (name === '') {
    return strings.refForm.noName;
  }
  if (name.length > maxRefName) {
    return strings.refForm.nameTooLong(maxRefName);
  }
  if (name.startsWith('-')) {
    return strings.refForm.startsWithDash;
  }
  if (name.startsWith('/') || name.endsWith('/') || name.includes('//')) {
    return strings.refForm.badSlashes;
  }
  if (name === '@') {
    return strings.refForm.reservedAt;
  }
  if (kind === 'branch' && name === 'HEAD') {
    return strings.refForm.reservedHead;
  }
  if (name.includes('..')) {
    return strings.refForm.doubleDot;
  }
  if (name.includes('@{')) {
    return strings.refForm.reflogSyntax;
  }
  if (name.endsWith('.')) {
    return strings.refForm.trailingDot;
  }
  if (hasForbiddenChar(name)) {
    return strings.refForm.badCharacters;
  }
  for (const part of name.split('/')) {
    if (part.startsWith('.')) {
      return strings.refForm.dotStart;
    }
    if (part.endsWith('.lock')) {
      return strings.refForm.lockEnd;
    }
  }
  return undefined;
}

export function isValidRemoteTagName(name: string): boolean {
  if (
    name === '' ||
    name.length > maxRefName ||
    name.startsWith('/') ||
    name.endsWith('/') ||
    name.includes('//') ||
    name === '@' ||
    name.includes('..') ||
    name.includes('@{') ||
    name.endsWith('.') ||
    hasForbiddenChar(name)
  ) {
    return false;
  }
  return name
    .split('/')
    .every((part) => !part.startsWith('.') && !part.endsWith('.lock'));
}

export function isValidRemoteBranchName(name: string): boolean {
  return name !== 'HEAD' && isValidRemoteTagName(name);
}

export function ignoresRefCase(platform: string | undefined): boolean {
  return platform === 'win32' || platform === 'darwin';
}

function refCollision(
  name: string,
  existing: readonly string[],
  kind: 'branch' | 'tag',
  ignoresCase: boolean,
): Sentence | undefined {
  if (existing.includes(name)) {
    return kind === 'branch'
      ? strings.refForm.branchExists(name)
      : strings.refForm.tagExists(name);
  }
  const key = (value: string) => (ignoresCase ? value.toLowerCase() : value);
  const target = key(name);
  if (ignoresCase) {
    const alike = existing.find((other) => other.toLowerCase() === target);
    if (alike !== undefined) {
      return kind === 'branch'
        ? strings.refForm.branchAlikeButCase(alike)
        : strings.refForm.tagAlikeButCase(alike);
    }
  }
  const conflict = existing.find((other) => {
    const otherKey = key(other);
    return (
      otherKey.startsWith(`${target}/`) || target.startsWith(`${otherKey}/`)
    );
  });
  if (conflict !== undefined) {
    return kind === 'branch'
      ? strings.refForm.branchConflictsWith(conflict)
      : strings.refForm.tagConflictsWith(conflict);
  }
  return undefined;
}

export function createBranchProblem(
  name: string,
  existingBranches: readonly string[],
  ignoresCase: boolean,
): Sentence | undefined {
  return (
    refNameProblem(name, 'branch') ??
    refCollision(name, existingBranches, 'branch', ignoresCase)
  );
}

export function renameBranchProblem(
  to: string,
  from: string,
  existingBranches: readonly string[],
  ignoresCase: boolean,
): Sentence | undefined {
  const format = refNameProblem(to, 'branch');
  if (format !== undefined || to === from) {
    return format;
  }
  const others = existingBranches.filter((branch) => branch !== from);
  return refCollision(to, others, 'branch', ignoresCase);
}

export function createTagProblem(
  name: string,
  existingTags: readonly string[],
  ignoresCase: boolean,
): Sentence | undefined {
  return (
    refNameProblem(name, 'tag') ??
    refCollision(name, existingTags, 'tag', ignoresCase)
  );
}
