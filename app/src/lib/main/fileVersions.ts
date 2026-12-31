import { createHash, randomUUID } from 'node:crypto';
import { codeOf } from '../shared/errors';
import type { FileHandle } from './files';
import { openRegularFile } from './fileBlocks';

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

async function readBytesVersion(
  handle: FileHandle,
  maxBytes: number,
): Promise<string | undefined> {
  const hash = createHash('sha256');
  const buffer = Buffer.alloc(sampledBytes);
  let total = 0;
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
  return `${total}:${hash.digest('base64url')}`;
}

export async function fileStampOf(
  file: string,
  maxBytes: number,
): Promise<string | undefined> {
  try {
    const { handle, stats } = await openRegularFile(file);
    try {
      if (stats.size > BigInt(maxBytes)) {
        return `size:${stats.size}:${stats.mtimeNs}`;
      }
      const version = await readBytesVersion(handle, maxBytes);
      return version ?? `size:${stats.size}:${stats.mtimeNs}`;
    } finally {
      await handle.close();
    }
  } catch (error) {
    return codeOf(error) === 'ENOENT'
      ? undefined
      : `unreadable:${randomUUID()}`;
  }
}

export async function sampledVersionOf(
  handle: FileHandle,
  stats: FileStats,
): Promise<string> {
  const hash = createHash('sha256');
  const size = Number(stats.size);
  const head = Buffer.alloc(Math.min(sampledBytes, size));
  const { bytesRead } = await handle.read(head, 0, head.length, 0);
  hash.update(head.subarray(0, bytesRead));
  const tailLength = Math.min(sampledBytes, size - head.length);
  if (tailLength > 0) {
    const tail = Buffer.alloc(tailLength);
    const read = await handle.read(tail, 0, tailLength, size - tailLength);
    hash.update(tail.subarray(0, read.bytesRead));
  }
  return `${statsVersion(stats)}:${hash.digest('base64url')}`;
}

export async function sampledVersion(
  file: string,
  stats: FileStats,
): Promise<string> {
  const { handle } = await openRegularFile(file);
  try {
    return await sampledVersionOf(handle, stats);
  } finally {
    await handle.close();
  }
}
