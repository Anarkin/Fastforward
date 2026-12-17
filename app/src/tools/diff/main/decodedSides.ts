import { createHash } from 'node:crypto';
import { fsPromises } from '../../../lib/main/files';
import { basename, join } from 'node:path';
import type { Compared } from '../../../shell/main/savedTabs';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { decodedText } from '../../../components/encodings/main/encodingDetection';
import { placeWholeCopy } from '../../../components/encodings/main/wholeCopy';
import type { ComparedSide } from '../shared/protocol';
import { compareMaxBytes } from './compare';

export interface DecodedSides {
  readonly read: Compared;
  readonly encodings: {
    readonly old?: TextEncoding;
    readonly new?: TextEncoding;
  };
  readonly withBom?: readonly ComparedSide[];
}

interface DecodedSide {
  readonly file: string;
  readonly encoding?: TextEncoding;
  readonly bom?: boolean;
}

async function decodedSide(
  file: string,
  copies: string,
  codePage: () => Promise<TextEncoding>,
): Promise<DecodedSide> {
  const bytes = await fsPromises.readFile(file);
  const decoded = decodedText(bytes, await codePage());
  if (decoded === undefined || (decoded.encoding === 'utf-8' && !decoded.bom)) {
    return { file };
  }
  const copy = join(
    copies,
    createHash('sha256').update(bytes).digest('hex'),
    basename(file),
  );
  await placeWholeCopy(copy, decoded.text);
  return { file: copy, encoding: decoded.encoding, bom: decoded.bom };
}

export async function decodedSides(
  read: Compared,
  copies: string,
  codePage: () => Promise<TextEncoding>,
): Promise<DecodedSides> {
  const [oldStats, newStats] = await Promise.all([
    fsPromises.stat(read.old).catch(() => undefined),
    fsPromises.stat(read.new).catch(() => undefined),
  ]);
  if (
    oldStats?.isFile() !== true ||
    newStats?.isFile() !== true ||
    oldStats.size + newStats.size > compareMaxBytes
  ) {
    return { read, encodings: {} };
  }
  const [old, changed] = await Promise.all([
    decodedSide(read.old, copies, codePage),
    decodedSide(read.new, copies, codePage),
  ]);
  const withBom = (
    [
      ['old', old],
      ['new', changed],
    ] as const
  )
    .filter(([, side]) => side.encoding === 'utf-8' && side.bom === true)
    .map(([name]) => name);
  return {
    read: { ...read, old: old.file, new: changed.file },
    encodings: {
      ...(old.encoding !== undefined && { old: old.encoding }),
      ...(changed.encoding !== undefined && { new: changed.encoding }),
    },
    ...(withBom.length > 0 && { withBom }),
  };
}
