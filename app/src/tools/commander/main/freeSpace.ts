import { fs } from '../../../lib/main/files';
import type { DriveSpace } from '../shared/protocol';

export async function freeSpaceOf(
  folder: string,
): Promise<DriveSpace | undefined> {
  try {
    const stats = await fs.promises.statfs(folder);
    return {
      free: stats.bavail * stats.bsize,
      total: stats.blocks * stats.bsize,
    };
  } catch {
    return undefined;
  }
}
