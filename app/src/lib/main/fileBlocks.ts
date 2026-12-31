import { fs } from './files';
import { isDevicePath } from './paths';

export const blockBytes = 64 * 1024;

export type ReadBytes = (position: number, length: number) => Promise<Buffer>;

const openReadOnlyFlags =
  fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK ?? 0);

export async function openRegularFile(file: string) {
  if (isDevicePath(file)) {
    throw Object.assign(new Error('Not a file'), { code: 'EINVAL' });
  }
  const handle = await fs.promises.open(file, openReadOnlyFlags);
  try {
    const stats = await handle.stat({ bigint: true });
    if (!stats.isFile()) {
      throw new Error('Not a file');
    }
    return { handle, stats };
  } catch (error) {
    await handle.close().catch(() => undefined);
    throw error;
  }
}

export async function readingFile<T>(
  file: string,
  withRead: (read: ReadBytes) => Promise<T>,
): Promise<T> {
  const { handle } = await openRegularFile(file);
  try {
    return await withRead(async (position, length) => {
      const buffer = Buffer.alloc(length);
      const { bytesRead } = await handle.read(buffer, 0, length, position);
      return buffer.subarray(0, bytesRead);
    });
  } finally {
    await handle.close();
  }
}

export async function readWithinLimit(
  file: string,
  limit: number,
): Promise<
  | { readonly bytes: Buffer; readonly tooLarge?: undefined }
  | { readonly bytes?: undefined; readonly tooLarge: number }
> {
  const { handle, stats } = await openRegularFile(file);
  try {
    if (stats.size > BigInt(limit)) {
      return { tooLarge: Number(stats.size) };
    }
    const chunks: Buffer[] = [];
    let total = 0;
    const step = Math.min(blockBytes, limit + 1);
    while (total <= limit) {
      const want = Math.min(step, limit + 1 - total);
      const buffer = Buffer.allocUnsafe(want);
      const { bytesRead } = await handle.read(buffer, 0, want, total);
      if (bytesRead === 0) {
        break;
      }
      total += bytesRead;
      if (total > limit) {
        return { tooLarge: total };
      }
      chunks.push(buffer.subarray(0, bytesRead));
    }
    return {
      bytes:
        chunks.length === 1
          ? (chunks[0] ?? Buffer.alloc(0))
          : Buffer.concat(chunks, total),
    };
  } finally {
    await handle.close();
  }
}

const cachedBlocks = 64;

export interface BlockCache {
  readonly reader: (read: ReadBytes) => ReadBytes;
  readonly forget: () => void;
}

function blockAt(
  into: Map<number, Promise<Buffer>>,
  read: ReadBytes,
  index: number,
): Promise<Buffer> {
  const known = into.get(index);
  if (known !== undefined) {
    into.delete(index);
    into.set(index, known);
    return known;
  }
  const reading = read(index * blockBytes, blockBytes);
  reading.catch(() => {
    if (into.get(index) === reading) {
      into.delete(index);
    }
  });
  into.set(index, reading);
  const oldest = into.keys().next().value;
  if (into.size > cachedBlocks && oldest !== undefined) {
    into.delete(oldest);
  }
  return reading;
}

export function blockCache(): BlockCache {
  let blocks = new Map<number, Promise<Buffer>>();
  return {
    reader: (read) => {
      const into = blocks;
      return async (position, length) => {
        if (
          length <= 0 ||
          !Number.isSafeInteger(position) ||
          position < 0 ||
          !Number.isSafeInteger(position + length)
        ) {
          return Buffer.alloc(0);
        }
        const first = Math.floor(position / blockBytes);
        const last = Math.floor((position + length - 1) / blockBytes);
        if (!Number.isSafeInteger(last * blockBytes)) {
          return Buffer.alloc(0);
        }
        const parts = await Promise.all(
          Array.from({ length: last - first + 1 }, (_, index) =>
            blockAt(into, read, first + index),
          ),
        );
        const offset = position - first * blockBytes;
        const [only] = parts;
        const joined =
          parts.length === 1 && only !== undefined
            ? only
            : Buffer.concat(parts);
        return joined.subarray(offset, offset + length);
      };
    },
    forget: () => {
      blocks = new Map();
    },
  };
}
