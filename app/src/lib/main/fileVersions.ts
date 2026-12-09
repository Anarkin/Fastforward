import { createHash, randomUUID } from 'node:crypto';
import { codeOf } from '../shared/errors';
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

async function fileBytesVersion(
  file: string,
  maxBytes: number,
): Promise<string | undefined> {
  const hash = createHash('sha256');
  const buffer = Buffer.alloc(sampledBytes);
  const handle = await fs.promises.open(file, 'r');
  let total = 0;
  try {
    while (true) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (bytesRead === 0) {
        break;
      }
      total += bytesRead;
      if (total > maxBytes) {
        return undefined;
      }
      hash.update(buffer.subarray(0, bytesRead));
    }
  } finally {
    await handle.close();
  }
  return `${total}:${hash.digest('base64url')}`;
}

export async function fileStampOf(
  file: string,
  maxBytes: number,
): Promise<string | undefined> {
  try {
    const { size, mtimeNs } = await fs.promises.stat(file, {
      bigint: true,
    });
    if (size > BigInt(maxBytes)) {
      return `size:${size}:${mtimeNs}`;
    }
    const version = await fileBytesVersion(file, maxBytes);
    return version ?? `size:${size}:${mtimeNs}`;
  } catch (error) {
    return codeOf(error) === 'ENOENT'
      ? undefined
      : `unreadable:${randomUUID()}`;
  }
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
