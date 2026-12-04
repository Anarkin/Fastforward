import { brand } from '../../lib/shared/brand';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

const made = new Set<string>();
const unremoved = new Set<string>();

export function tempFolder(name: string): string {
  const folder = fs.mkdtempSync(
    path.join(os.tmpdir(), `${brand.slug}-${name}-`),
  );
  made.add(folder);
  return folder;
}

function tryRemoving(folder: string, maxRetries = 5): unknown {
  try {
    fs.rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries,
      retryDelay: 100,
    });
    return undefined;
  } catch (error) {
    return error;
  }
}

export function removeFolder(
  folder: string | undefined,
  remove: (folder: string) => unknown = tryRemoving,
): void {
  if (folder === undefined) {
    return;
  }
  made.delete(folder);
  if (remove(folder) !== undefined) {
    unremoved.add(folder);
  }
}

export function foldersToSweep(): string[] {
  return [...new Set([...unremoved, ...made])];
}

export async function assertNoFoldersLeft(): Promise<void> {
  const left = foldersToSweep();
  unremoved.clear();
  made.clear();
  assert.deepStrictEqual(
    await foldersLeft(left, Date.now() + 7000),
    [],
    'folders left behind',
  );
}

export async function foldersLeft(
  folders: readonly string[],
  until: number,
  remove = (folder: string) => tryRemoving(folder, 0),
): Promise<string[]> {
  const removing = (left: readonly string[]) =>
    left.flatMap((folder) => {
      const error = remove(folder);
      return error === undefined ? [] : [{ folder, error }];
    });
  let left = removing(folders);
  while (left.length > 0 && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    left = removing(left.map(({ folder }) => folder));
  }
  return left.map(({ folder, error }) =>
    error instanceof Error ? `${folder}: ${error.message}` : folder,
  );
}
