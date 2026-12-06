import { createHash } from 'node:crypto';
import { fs } from './files';

const sampledBytes = 64 * 1024;

interface FileStats {
  readonly ino: bigint;
  readonly size: bigint;
  readonly mtimeNs: bigint;
  readonly ctimeNs: bigint;
  readonly birthtimeNs: bigint;
}

const statsVersion = (stats: FileStats) =>
  `${stats.ino}:${stats.size}:${stats.mtimeNs}:${stats.ctimeNs}:${stats.birthtimeNs}`;

export function bytesVersion(bytes: Uint8Array): string {
  return `${bytes.length}:${createHash('sha256').update(bytes).digest('base64url')}`;
}

export async function sampledVersion(
  file: string,
  stats: FileStats,
): Promise<string> {
  const hash = createHash('sha256');
  const size = Number(stats.size);
  const handle = await fs.promises.open(file, 'r');
  try {
    const head = Buffer.alloc(Math.min(sampledBytes, size));
    const { bytesRead } = await handle.read(head, 0, head.length, 0);
    hash.update(head.subarray(0, bytesRead));
    const tailLength = Math.min(sampledBytes, size - head.length);
    if (tailLength > 0) {
      const tail = Buffer.alloc(tailLength);
      const read = await handle.read(tail, 0, tailLength, size - tailLength);
      hash.update(tail.subarray(0, read.bytesRead));
    }
  } finally {
    await handle.close();
  }
  return `${statsVersion(stats)}:${hash.digest('base64url')}`;
}
