import { createHash } from 'node:crypto';
import { fsPromises } from '../../../lib/main/files';
import { basename, dirname } from 'node:path';
import type { Compared } from '../../../shell/main/savedTabs';
import { maxImageSize } from '../../../components/diff/shared/imageSources';
import { patchByteBudget } from '../../../components/diff/shared/patchBudget';
import {
  diffArgs,
  diffOptionArgs,
  type PatchScope,
} from '../../../components/diff/main/args';
import { withOutsideGit } from '../../../components/diff/main/outside';
import type { ImageRead } from '../../../components/diff/main/imageReads';

interface GitRunOptions {
  readonly okExitCodes: readonly number[];
  readonly readsNoRepository: true;
  readonly env: NodeJS.ProcessEnv;
  readonly signal: AbortSignal | undefined;
  readonly onErrorOutput: (chunk: Buffer) => void;
  readonly onRetry?: () => void;
}

export type GitRun = (
  cwd: string,
  args: readonly string[],
  options: GitRunOptions,
) => Promise<string>;

export const compareMaxBytes = patchByteBudget;

export class CompareTooLarge extends Error {}

export class CompareNotFile extends Error {}

export function checkedPatch(patch: string, errors: string): string {
  const said = errors
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '' && !line.startsWith('warning:'))
    .join('\n');
  if (patch === '' && said !== '') {
    throw new Error(said);
  }
  return patch;
}

export function comparedNames({
  old,
  new: changed,
}: Compared): readonly [string, string] {
  const oldName = basename(old);
  const newName = basename(changed);
  return oldName === newName && old !== changed
    ? [
        `${basename(dirname(old))}/${oldName}`,
        `${basename(dirname(changed))}/${newName}`,
      ]
    : [oldName, newName];
}

const modeOf = (mode: number) => ((mode & 0o100) !== 0 ? '100755' : '100644');

async function regularFileStats(
  compared: Compared,
  limit = compareMaxBytes,
): Promise<{
  readonly files: readonly [string, string];
  readonly modes: readonly [string, string];
}> {
  const files = await Promise.all(
    [compared.old, compared.new].map((file) => fsPromises.realpath(file)),
  );
  const stats = await Promise.all(
    files.map(async (file) => {
      const info = await fsPromises.stat(file);
      if (!info.isFile()) {
        throw new CompareNotFile();
      }
      return info;
    }),
  );
  if (stats.reduce((sum, info) => sum + info.size, 0) > limit) {
    throw new CompareTooLarge();
  }
  return {
    files: [files[0] ?? compared.old, files[1] ?? compared.new],
    modes: [modeOf(stats[0]?.mode ?? 0), modeOf(stats[1]?.mode ?? 0)],
  };
}

async function regularFiles(
  compared: Compared,
  limit = compareMaxBytes,
): Promise<readonly [string, string]> {
  return (await regularFileStats(compared, limit)).files;
}

export async function comparedText(
  read: Compared,
  side: 'old' | 'new',
  originals: Compared = read,
): Promise<string | undefined> {
  try {
    const checked = await regularFiles(originals, compareMaxBytes);
    const [old, changed] =
      read === originals ? checked : await regularFiles(read, Infinity);
    return await fsPromises.readFile(side === 'old' ? old : changed, 'utf8');
  } catch {
    return undefined;
  }
}

function objectId(bytes: Buffer, length: number): string {
  return createHash(length === 64 ? 'sha256' : 'sha1')
    .update(`blob ${bytes.length}\0`)
    .update(bytes)
    .digest('hex');
}

export async function comparedImage(
  compared: Compared,
  path: string,
  id: string,
  limit = maxImageSize,
  read: Compared = compared,
): Promise<ImageRead> {
  const names = comparedNames(compared);
  const sides = [read.old, read.new].filter((_, side) => names[side] === path);
  for (const side of sides) {
    const file = await fsPromises.realpath(side).catch(() => undefined);
    const stats = file === undefined ? undefined : await fsPromises.stat(file);
    if (file === undefined || stats?.isFile() !== true) {
      continue;
    }
    if (stats.size > limit) {
      return { kind: 'tooLarge' };
    }
    const bytes = await fsPromises.readFile(file);
    if (objectId(bytes, id.length) === id) {
      return { kind: 'image', bytes };
    }
  }
  return { kind: 'missing' };
}

async function bytesAlike(
  files: Compared,
  limit = compareMaxBytes,
): Promise<boolean> {
  const [old, changed] = await regularFiles(files, limit);
  const [oldBytes, newBytes] = await Promise.all([
    fsPromises.readFile(old),
    fsPromises.readFile(changed),
  ]);
  return oldBytes.equals(newBytes);
}

export type FilesAlike = 'identical' | 'encoding' | 'whitespace';

export async function filesAlike(
  compared: Compared,
  read: Compared = compared,
): Promise<FilesAlike> {
  if (await bytesAlike(compared, compareMaxBytes)) {
    return 'identical';
  }
  return (await bytesAlike(read, Infinity)) ? 'encoding' : 'whitespace';
}

function needsQuoting(value: string): boolean {
  if (value.includes(' b/')) {
    return true;
  }
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f || code === 0x22 || code === 0x5c) {
      return true;
    }
  }
  return false;
}

function quotePatchPath(value: string): string {
  let out = '"';
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (char === '\\') {
      out += '\\\\';
    } else if (char === '"') {
      out += '\\"';
    } else if (char === '\t') {
      out += '\\t';
    } else if (char === '\n') {
      out += '\\n';
    } else if (char === '\r') {
      out += '\\r';
    } else if (code < 0x20 || code === 0x7f) {
      out += `\\${code.toString(8).padStart(3, '0')}`;
    } else {
      out += char;
    }
  }
  return `${out}"`;
}

const patchPath = (prefix: string, name: string): string =>
  needsQuoting(name) ? quotePatchPath(`${prefix}${name}`) : `${prefix}${name}`;

function headerLine(line: string, old: string, changed: string): string {
  if (line.startsWith('diff --git ')) {
    return `diff --git ${patchPath('a/', old)} ${patchPath('b/', changed)}`;
  }
  if (line.startsWith('--- ') && line !== '--- /dev/null') {
    return `--- ${patchPath('a/', old)}`;
  }
  if (line.startsWith('+++ ') && line !== '+++ /dev/null') {
    return `+++ ${patchPath('b/', changed)}`;
  }
  if (line.startsWith('Binary files ')) {
    return `Binary files ${patchPath('a/', old)} and ${patchPath('b/', changed)} differ`;
  }
  return line;
}

export function namedPatch(
  patch: string,
  old: string,
  changed: string,
): string {
  if (patch === '') {
    return patch;
  }
  const hunks = patch.indexOf('\n@@');
  const header = hunks === -1 ? patch : patch.slice(0, hunks);
  const lines = header
    .split('\n')
    .map((line) => headerLine(line, old, changed));
  if (old !== changed) {
    lines.splice(
      1,
      0,
      `rename from ${patchPath('', old)}`,
      `rename to ${patchPath('', changed)}`,
    );
  }
  return lines.join('\n') + patch.slice(header.length);
}

const oneIsVersion = ({ oldVersion, newVersion }: Compared): boolean =>
  (oldVersion === undefined) !== (newVersion === undefined);

const anyIsVersion = ({ oldVersion, newVersion }: Compared): boolean =>
  oldVersion !== undefined || newVersion !== undefined;

function reconcileModes(
  patch: string,
  compared: Compared,
  transcoded: boolean,
  originalModes: readonly [string, string],
): string {
  const versioned = anyIsVersion(compared);
  if (!versioned && !transcoded) {
    return patch;
  }
  const [oldMode, newMode] = originalModes;
  const keepOriginalMode =
    !versioned && process.platform !== 'win32' && oldMode !== newMode;
  if (patch === '') {
    return keepOriginalMode
      ? [
          'diff --git a/old b/new',
          `old mode ${oldMode}`,
          `new mode ${newMode}`,
          '',
        ].join('\n')
      : '';
  }
  const hunks = patch.indexOf('\n@@');
  const header = hunks === -1 ? patch : patch.slice(0, hunks);
  const body = patch.slice(header.length);
  const lines = header
    .split('\n')
    .filter(
      (line) => !line.startsWith('old mode ') && !line.startsWith('new mode '),
    );
  const hasContent =
    hunks !== -1 ||
    lines.some(
      (line) =>
        line.startsWith('Binary files ') || line.startsWith('GIT binary patch'),
    );
  if (!keepOriginalMode) {
    return hasContent ? lines.join('\n') + body : '';
  }
  const updated = lines.map((line) =>
    line.startsWith('index ') ? line.replace(/ \d+$/, '') : line,
  );
  updated.splice(1, 0, `old mode ${oldMode}`, `new mode ${newMode}`);
  return updated.join('\n') + body;
}

export async function comparedFilesPatch(
  run: GitRun,
  compared: Compared,
  scope: Pick<PatchScope, 'entireFile' | 'ignoreWhitespace'> = {},
  signal?: AbortSignal,
  read: Compared = compared,
  originals: Compared = read,
): Promise<string> {
  const transcoded = read.old !== originals.old || read.new !== originals.new;
  const checked = await regularFileStats(originals, compareMaxBytes);
  const [old, changed] = transcoded
    ? await regularFiles(read, Infinity)
    : checked.files;
  const errors: Buffer[] = [];
  const patch = await withOutsideGit((outside) =>
    run(
      outside.cwd,
      [
        '-c',
        'core.autocrlf=false',
        '-c',
        'core.attributesFile=',
        '-c',
        'core.longpaths=true',
        'diff',
        '--no-index',
        ...diffArgs,
        ...diffOptionArgs(scope),
        ...(oneIsVersion(compared) ? ['--ignore-cr-at-eol'] : []),
        '--',
        old,
        changed,
      ],
      {
        okExitCodes: [0, 1],
        readsNoRepository: true,
        env: {
          GIT_CEILING_DIRECTORIES: outside.ceiling,
          GIT_ATTR_NOSYSTEM: '1',
        },
        signal,
        onErrorOutput: (chunk) => errors.push(chunk),
        onRetry: () => {
          errors.length = 0;
        },
      },
    ),
  );
  const [oldName, newName] = comparedNames(compared);
  const reconciled = reconcileModes(
    checkedPatch(patch, Buffer.concat(errors).toString('utf8')),
    compared,
    transcoded,
    checked.modes,
  );
  return namedPatch(reconciled, oldName, newName);
}
