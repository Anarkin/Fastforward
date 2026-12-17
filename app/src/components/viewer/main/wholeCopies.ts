import { withoutMark } from '../../../components/encodings/shared/byteOrderMarks';
import { readWithinLimit } from '../../../lib/main/fileBlocks';
import { codingOf } from '../../../components/encodings/main/textCodings';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { hexPairs, wholeByteText } from './wholeBytes';
import {
  maxBytesCopied,
  maxTextCopied,
  type CopiedAs,
} from '../shared/protocol';

export type WholeCopy =
  | { readonly kind: 'copied'; readonly text: string }
  | {
      readonly kind: 'tooLarge';
      readonly megabytes: string;
      readonly most: number;
      readonly as: 'text' | 'bytes';
    };

const megabyte = 1024 * 1024;

function wholeCopyLimit(
  size: number,
  as: CopiedAs,
): Extract<WholeCopy, { readonly kind: 'tooLarge' }> | undefined {
  const most = as === 'text' ? maxTextCopied : maxBytesCopied;
  return size > most
    ? {
        kind: 'tooLarge',
        megabytes: (size / megabyte).toFixed(1),
        most: most / megabyte,
        as: as === 'text' ? 'text' : 'bytes',
      }
    : undefined;
}

export function wholeCopyBytes(
  bytes: Buffer,
  as: CopiedAs,
  encoding: TextEncoding,
): WholeCopy {
  const refused = wholeCopyLimit(bytes.length, as);
  if (refused !== undefined) {
    return refused;
  }
  if (as === 'hex') {
    return { kind: 'copied', text: hexPairs(bytes) };
  }
  if (as === 'bytes') {
    return { kind: 'copied', text: wholeByteText(bytes) };
  }
  return {
    kind: 'copied',
    text: withoutMark(codingOf(encoding).decode(bytes)),
  };
}

export async function wholeCopy(
  file: string,
  size: number,
  as: CopiedAs,
  encoding: TextEncoding,
): Promise<WholeCopy> {
  const refused = wholeCopyLimit(size, as);
  if (refused !== undefined) {
    return refused;
  }
  const most = as === 'text' ? maxTextCopied : maxBytesCopied;
  const read = await readWithinLimit(file, most);
  if (read.bytes === undefined) {
    return (
      wholeCopyLimit(read.tooLarge, as) ?? {
        kind: 'tooLarge',
        megabytes: (read.tooLarge / megabyte).toFixed(1),
        most: most / megabyte,
        as: as === 'text' ? 'text' : 'bytes',
      }
    );
  }
  return wholeCopyBytes(read.bytes, as, encoding);
}
