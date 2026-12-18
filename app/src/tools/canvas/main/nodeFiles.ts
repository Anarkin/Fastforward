import * as path from 'node:path';
import { decodedText } from '../../../components/encodings/main/encodingDetection';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { isDevicePath } from '../../../lib/main/paths';
import type { Board } from '../shared/board';
import type { NodeFile } from '../shared/protocol';

export const headBytes = 16 * 1024;

const mostLines = 500;

const vaultMark = '.obsidian';

export interface FileAccess {
  readonly realPath: (file: string) => Promise<string>;
  readonly isFolder: (file: string) => Promise<boolean>;
  readonly readHead: (file: string, bytes: number) => Promise<Buffer>;
  readonly codePage: () => Promise<TextEncoding>;
}

export async function vaultOf(
  canvas: string,
  isFolder: FileAccess['isFolder'],
): Promise<string> {
  const start = path.dirname(canvas);
  for (let folder = start; ; folder = path.dirname(folder)) {
    if (await isFolder(path.join(folder, vaultMark))) {
      return folder;
    }
    if (path.dirname(folder) === folder) {
      return start;
    }
  }
}

type Paths = Pick<typeof path, 'resolve' | 'relative' | 'isAbsolute' | 'sep'>;

function outside(inside: string, paths: Paths): boolean {
  return (
    inside === '' ||
    inside === '..' ||
    inside.startsWith(`..${paths.sep}`) ||
    paths.isAbsolute(inside)
  );
}

export function pathIn(
  root: string,
  file: string,
  paths: Paths = path,
): string | undefined {
  const at = paths.resolve(root, file);
  return outside(paths.relative(root, at), paths) ? undefined : at;
}

export function fileIn(
  root: string,
  file: string,
  paths: Paths = path,
): string | undefined {
  const inside = paths.relative(root, file);
  return outside(inside, paths) ? undefined : inside.split(paths.sep).join('/');
}

export function shownText(
  bytes: Buffer,
  whole: boolean,
  codePage: TextEncoding,
): string | undefined {
  const decoded = decodedText(bytes, codePage, whole);
  if (decoded === undefined) {
    return undefined;
  }
  const lines = decoded.text.split(/\r\n|\r|\n/);
  const kept = whole || lines.length === 1 ? lines : lines.slice(0, -1);
  return kept.slice(0, mostLines).join('\n');
}

async function nodeFileOf(
  at: string,
  real: string,
  access: FileAccess,
  codePage: TextEncoding,
): Promise<NodeFile> {
  if (isDevicePath(at) || isDevicePath(real)) {
    return { path: at };
  }
  try {
    if (await access.isFolder(real)) {
      return { path: at };
    }
    const bytes = await access.readHead(real, headBytes + 1);
    const text = shownText(
      bytes.subarray(0, headBytes),
      bytes.length <= headBytes,
      codePage,
    );
    return text === undefined ? { path: at } : { path: at, text };
  } catch {
    return { path: at };
  }
}

export const filesReadAtOnce = 16;

export async function nodeFilesOf(
  canvas: string,
  board: Board,
  access: FileAccess,
): Promise<Record<string, NodeFile>> {
  const named = new Set(
    board.nodes.flatMap((node) => (node.type === 'file' ? [node.file] : [])),
  );
  if (named.size === 0) {
    return {};
  }
  const root = await vaultOf(canvas, access.isFolder);
  const realRoot = await access.realPath(root).catch(() => root);
  const codePage = await access.codePage();
  const readOne = async (file: string) => {
    const at = pathIn(root, file);
    if (at === undefined) {
      return [];
    }
    if (isDevicePath(at)) {
      return [[file, { path: at }] as const];
    }
    const real = await access.realPath(at).catch(() => at);
    return real !== at && pathIn(realRoot, real) === undefined
      ? []
      : [[file, await nodeFileOf(at, real, access, codePage)] as const];
  };
  const waiting = [...named];
  const read: (readonly [string, NodeFile])[] = [];
  await Promise.all(
    Array.from(
      { length: Math.min(filesReadAtOnce, waiting.length) },
      async () => {
        for (
          let file = waiting.shift();
          file !== undefined;
          file = waiting.shift()
        ) {
          read.push(...(await readOne(file)));
        }
      },
    ),
  );
  return Object.fromEntries(read);
}
