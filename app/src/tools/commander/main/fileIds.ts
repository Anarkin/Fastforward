import { fs } from '../../../lib/main/files';

export function fileIdOf(stats: {
  readonly dev: bigint;
  readonly ino: bigint;
}): string | undefined {
  return stats.ino === 0n ? undefined : `${stats.dev}:${stats.ino}`;
}

export async function folderIdOf(folder: string): Promise<string | undefined> {
  try {
    const stats = await fs.promises.stat(folder, { bigint: true });
    return stats.isDirectory() ? fileIdOf(stats) : undefined;
  } catch {
    return undefined;
  }
}

export function folderIdOfSync(folder: string): string | undefined {
  try {
    const stats = fs.statSync(folder, { bigint: true });
    return stats.isDirectory() ? fileIdOf(stats) : undefined;
  } catch {
    return undefined;
  }
}
