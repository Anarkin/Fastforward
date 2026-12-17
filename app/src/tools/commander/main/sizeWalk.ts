import * as path from 'node:path';
import type { Entry } from '../shared/protocol';

export interface SizeWalk {
  readonly folders: readonly string[];
  readonly asked: boolean;
}

export interface SizeWalked {
  readonly bytes: number;
  readonly unread: number;
  readonly unreadable: boolean;
  readonly rest: readonly string[];
}

export interface SizeWalker {
  walk(walk: SizeWalk, signal: AbortSignal): Promise<SizeWalked>;
}

export interface SizeRead {
  readonly bytes: number;
  readonly folders: readonly string[];
}

export type SizeReader = (
  folder: string,
) => SizeRead | undefined | Promise<SizeRead | undefined>;

export interface StopSignal {
  readonly aborted: boolean;
}

export type FolderId = (
  folder: string,
) => string | undefined | Promise<string | undefined>;

export async function walkFolders(
  { folders, asked }: SizeWalk,
  read: SizeReader,
  budgetMillis: number,
  signal?: StopSignal,
  now: () => number = () => performance.now(),
  folderId?: FolderId,
  ids: Map<string, string | undefined> = new Map(),
): Promise<SizeWalked> {
  const until = now() + budgetMillis;
  const stopped = () => signal?.aborted === true;
  const stack = folders.toReversed();
  const idOf = async (dir: string): Promise<string | undefined> => {
    if (folderId === undefined) {
      return undefined;
    }
    if (ids.has(dir)) {
      return ids.get(dir);
    }
    const id = await folderId(dir);
    ids.set(dir, id);
    return id;
  };
  const loopsAncestor = async (dir: string): Promise<boolean> => {
    if (folderId === undefined) {
      return false;
    }
    const resolved = path.resolve(dir);
    const id = await idOf(resolved);
    if (id === undefined) {
      return false;
    }
    for (
      let up = path.dirname(resolved), prev = resolved;
      up !== prev;
      prev = up, up = path.dirname(up)
    ) {
      if ((await idOf(up)) === id) {
        return true;
      }
    }
    return false;
  };
  let bytes = 0;
  let unread = 0;
  let unreadable = false;
  let first = true;
  do {
    if (stopped()) {
      break;
    }
    const folder = stack.pop();
    if (folder === undefined) {
      break;
    }
    if (!(first && asked) && (await loopsAncestor(folder))) {
      first = false;
      continue;
    }
    const found = await read(folder);
    if (stopped() && found === undefined) {
      break;
    }
    if (found === undefined && first && asked) {
      unreadable = true;
    } else if (found === undefined) {
      unread++;
    } else {
      bytes += found.bytes;
      for (let index = found.folders.length - 1; index >= 0; index--) {
        const child = found.folders[index];
        if (child !== undefined) {
          stack.push(child);
        }
      }
    }
    first = false;
  } while (stack.length > 0 && now() < until && !stopped());
  return { bytes, unread, unreadable, rest: stack.toReversed() };
}

export function listingWalker(
  list: (folder: string) => Promise<readonly Entry[]>,
  folderId?: FolderId,
): SizeWalker {
  const ids = new Map<string, string | undefined>();
  const read = async (folder: string): Promise<SizeRead | undefined> => {
    let entries: readonly Entry[];
    try {
      entries = await list(folder);
    } catch {
      return undefined;
    }
    let bytes = 0;
    const folders: string[] = [];
    for (const entry of entries) {
      if (entry.link) {
        continue;
      }
      if (entry.folder) {
        folders.push(path.join(folder, entry.name));
      } else {
        bytes += entry.size ?? 0;
      }
    }
    return { bytes, folders };
  };
  return {
    walk: (walk, signal) =>
      walkFolders(walk, read, 0, signal, undefined, folderId, ids),
  };
}
