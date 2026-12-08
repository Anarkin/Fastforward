import { encodingOf } from '../../../components/encodings/main/encodingDetection';
import { findInFile } from '../../../components/encodings/main/textFind';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  blockBytes,
  readingFile,
  type ReadBytes,
} from '../../../lib/main/fileBlocks';
import { fs } from '../../../lib/main/files';
import type { PatternSearch } from '../../../lib/main/patternSearch';
import type { Search } from '../../../lib/shared/searchOptions';

export type ContentSearchResult = 'match' | 'none' | 'slow';

export async function fileContainsText(
  file: string,
  knownSize: number | undefined,
  search: Search,
  codePage: TextEncoding,
  {
    signal,
    patterns,
    read: injectedRead,
    stopped,
  }: {
    readonly signal?: AbortSignal;
    readonly patterns?: PatternSearch;
    readonly read?: ReadBytes;
    readonly stopped?: () => boolean;
  } = {},
): Promise<ContentSearchResult> {
  if (
    search.query === '' ||
    knownSize === 0 ||
    signal?.aborted ||
    stopped?.()
  ) {
    return 'none';
  }
  const searchWith = async (
    read: ReadBytes,
    size: number,
  ): Promise<ContentSearchResult> => {
    if (size <= 0 || signal?.aborted || stopped?.()) {
      return 'none';
    }
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const sample = await read(0, Math.min(size, blockBytes));
      if (sample.length === 0 || signal?.aborted || stopped?.()) {
        return 'none';
      }
      const encoding = encodingOf(sample, codePage, size <= sample.length);
      if (encoding === undefined) {
        return 'none';
      }
      const cachedRead: ReadBytes = async (position, length) => {
        if (stopped?.()) {
          controller.abort();
          return Buffer.alloc(0);
        }
        const remaining = size - position;
        if (remaining <= 0) {
          return Buffer.alloc(0);
        }
        const wanted = Math.min(length, remaining);
        if (position === 0) {
          if (wanted <= sample.length) {
            return sample.subarray(0, wanted);
          }
          const rest = await read(sample.length, wanted - sample.length);
          return rest.length === 0 ? sample : Buffer.concat([sample, rest]);
        }
        return read(position, wanted);
      };
      const found = await findInFile(
        cachedRead,
        size,
        search.query,
        search.options,
        encoding,
        {
          limit: 1,
          signal: controller.signal,
          ...(patterns !== undefined && { patterns }),
        },
      );
      if (found?.slow === true) {
        return 'slow';
      }
      return found !== undefined && found.matches.length > 0 ? 'match' : 'none';
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  };
  try {
    if (injectedRead !== undefined) {
      return await searchWith(injectedRead, knownSize ?? 0);
    }
    const size = knownSize ?? (await fs.promises.stat(file)).size;
    if (size <= 0) {
      return 'none';
    }
    return await readingFile(file, (read) => searchWith(read, size));
  } catch {
    return 'none';
  }
}
