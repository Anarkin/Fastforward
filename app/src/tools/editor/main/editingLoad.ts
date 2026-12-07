import { hasCode } from '../../../lib/shared/errors';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type { EncodingSource } from '../shared/protocol';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { EditedText } from './editedText';
import type { EditingAccess } from './editingAccess';
import { reasonOf } from '../../../lib/main/reasons';
import { rulesOf, type TextRules } from './textDefaults';
import { decodedText } from './textCodec';
import { looksBinary } from '../../../components/encodings/main/encodingDetection';
import { bytesVersion } from '../../../lib/main/fileVersions';
import {
  foundIn,
  sourcesOf,
  startBytes,
  textEncodingOf,
} from './encodingSources';

export const maxEditedBytes = 50 * 1024 * 1024;

export interface Read {
  readonly text: EditedText | undefined;
  readonly size?: number;
  readonly error?: Sentence;
  readonly made: boolean;
  readonly stamp: string | undefined;
  readonly rules?: TextRules;
  readonly startAt?: number;
  readonly encodings?: readonly EncodingSource[];
}

export async function refusalOf(
  access: EditingAccess,
  file: string,
  named = file,
): Promise<Sentence | undefined> {
  const stat = await access.statFile(file);
  if (stat === undefined) {
    return undefined;
  }
  if (stat.folder) {
    return strings.editor.folder(named);
  }
  if (stat.size > maxEditedBytes) {
    return strings.editor.tooLarge(named);
  }
  const start = await access.readStart(file);
  return looksBinary(start) && textEncodingOf(start) === undefined
    ? strings.editor.binary(named)
    : undefined;
}

export async function loadEditedFile(
  access: EditingAccess,
  file: string,
  version: number,
  chosen?: TextEncoding,
  startByte?: number,
): Promise<Read> {
  const stamp = await access.stampOf(file);
  const stat = await access.statFile(file).catch(() => undefined);
  if (stat !== undefined && !stat.folder && stat.size > maxEditedBytes) {
    return {
      text: undefined,
      error: strings.editor.tooLarge(file),
      made: false,
      stamp,
    };
  }
  let bytes: Buffer;
  try {
    bytes = await access.readFile(file);
  } catch (error) {
    if (hasCode(error, 'ENOENT')) {
      const defaults = await access.textDefaults?.(file, true);
      return {
        text: new EditedText(
          {
            ...decodedText(new Uint8Array(), defaults?.encoding ?? 'utf-8'),
            bom: defaults?.bom ?? false,
          },
          defaults?.ending ?? 'lf',
          version,
        ),
        made: true,
        size: 0,
        stamp: undefined,
        ...rulesOf(defaults),
        ...(defaults !== undefined && { encodings: defaults.charsets }),
      };
    }
    return {
      text: undefined,
      error: strings.textFile.couldNotRead(file, reasonOf(error)),
      made: false,
      stamp,
    };
  }
  const start = bytes.subarray(0, startBytes);
  const marked = textEncodingOf(start);
  const refusal =
    bytes.length > maxEditedBytes
      ? strings.editor.tooLarge(file)
      : looksBinary(start) && marked === undefined
        ? strings.editor.binary(file)
        : undefined;
  if (refusal !== undefined) {
    return { text: undefined, error: refusal, made: false, stamp };
  }
  const codePage = await access.codePage();
  const found = foundIn(bytes, codePage);
  const encoding = chosen ?? found.encoding;
  const decoded = decodedText(bytes, encoding);
  const defaults = await access.textDefaults?.(
    file,
    decoded.ending === undefined,
  );
  return {
    text: new EditedText(decoded, defaults?.ending ?? 'lf', version),
    made: false,
    size: bytes.length,
    stamp,
    ...rulesOf(defaults),
    encodings: sourcesOf(found, chosen, codePage),
    ...(startByte !== undefined && {
      startAt: Math.min(
        decodedText(bytes.subarray(0, startByte), encoding).text.length,
        decoded.text.length,
      ),
    }),
  };
}

export async function savedReadOf(
  access: EditingAccess,
  read: Read,
  bytes: Uint8Array,
  target: TextEncoding,
  chosen: TextEncoding | undefined,
): Promise<{ readonly read: Read; readonly chosen: TextEncoding | undefined }> {
  const codePage = await access.codePage();
  const found = foundIn(
    Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength),
    codePage,
  );
  const nextChosen =
    chosen !== undefined || found.encoding !== target ? target : chosen;
  return {
    chosen: nextChosen,
    read: {
      ...read,
      made: false,
      size: bytes.length,
      stamp: bytesVersion(bytes),
      encodings: sourcesOf(found, nextChosen, codePage),
    },
  };
}
