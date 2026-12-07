import { createHash } from 'node:crypto';
import { fs } from '../../../lib/main/files';
import { fileIdOf } from './fileIds';

const chunkBytes = 1024 * 1024;

export interface Hashed {
  readonly hash: string;
  readonly id: string | undefined;
  readonly size: number;
}

export interface ContentReader {
  hash(
    file: string,
    bytes: number | undefined,
    signal: AbortSignal,
  ): Promise<Hashed | undefined>;
}

export function hashOf(file: string, bytes: number | undefined): Hashed {
  const handle = fs.openSync(file, 'r');
  try {
    const stats = fs.fstatSync(handle, { bigint: true });
    const hash = createHash('sha256');
    const limit = bytes ?? Number.POSITIVE_INFINITY;
    const buffer = Buffer.allocUnsafe(Math.min(chunkBytes, limit));
    for (let read = 0; read < limit;) {
      const wanted = Math.min(buffer.length, limit - read);
      const got = fs.readSync(handle, buffer, 0, wanted, read);
      if (got === 0) {
        break;
      }
      hash.update(buffer.subarray(0, got));
      read += got;
    }
    return {
      hash: hash.digest('hex'),
      id: fileIdOf(stats),
      size: Number(stats.size),
    };
  } finally {
    fs.closeSync(handle);
  }
}

export const hashingHere: ContentReader = {
  hash: (file, bytes, signal) => {
    if (signal.aborted) {
      return Promise.resolve(undefined);
    }
    try {
      return Promise.resolve(hashOf(file, bytes));
    } catch {
      return Promise.resolve(undefined);
    }
  },
};
