import { hasCode } from '../../../lib/shared/errors';
import { strings } from '../../../lib/shared/strings';
import type { Sentence } from '../../../lib/shared/sentences';
import type {
  EditorToWebviewOf,
  EncodingSource,
  EndingSource,
  TextShown,
} from '../shared/protocol';
import type { SavingRules } from '../shared/savingRules';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import { markBytesOf } from '../../../components/encodings/shared/byteOrderMarks';
import { KeptBeside, NoRoomToSave } from '../../../lib/main/fileSaving';
import { EditedText } from './editedText';
import { basename } from 'node:path';
import type { EditingAccess, ViewedStart } from './editingAccess';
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

export class FileTooLarge extends Error {}

const notAFile = new Error('Not a file');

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
  if (!stat.isFile) {
    return strings.textFile.couldNotRead(named, reasonOf(notAFile));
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
  const stat = await access.statFile(file).catch(() => undefined);
  if (stat !== undefined && !stat.folder) {
    if (!stat.isFile) {
      return {
        text: undefined,
        error: strings.textFile.couldNotRead(file, reasonOf(notAFile)),
        made: false,
        stamp: undefined,
      };
    }
    if (stat.size > maxEditedBytes) {
      return {
        text: undefined,
        error: strings.editor.tooLarge(file),
        made: false,
        stamp: await access.stampOf(file),
      };
    }
  }
  let bytes: Buffer;
  try {
    bytes = await access.readFile(file);
  } catch (error) {
    if (error instanceof FileTooLarge) {
      return {
        text: undefined,
        error: strings.editor.tooLarge(file),
        made: false,
        stamp: await access.stampOf(file),
      };
    }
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
      stamp: await access.stampOf(file),
    };
  }
  if (bytes.length > maxEditedBytes) {
    return {
      text: undefined,
      error: strings.editor.tooLarge(file),
      made: false,
      stamp: await access.stampOf(file),
    };
  }
  const stamp = bytesVersion(bytes);
  const start = bytes.subarray(0, startBytes);
  const marked = textEncodingOf(start);
  if (looksBinary(start) && marked === undefined) {
    return {
      text: undefined,
      error: strings.editor.binary(file),
      made: false,
      stamp,
    };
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

export async function takeSettingsRules(
  access: EditingAccess,
  opened: { readonly file: string; read: Read },
): Promise<boolean> {
  const defaults = await Promise.resolve(
    access.textDefaults?.(opened.file, opened.read.made),
  ).catch(() => undefined);
  const { rules } = rulesOf(defaults);
  if (rules === undefined && (!opened.read.made || defaults === undefined)) {
    return false;
  }
  const { trimTrailingWhitespace, insertFinalNewline } =
    opened.read.rules ?? {};
  const nextRules =
    rules === undefined
      ? opened.read.rules
      : (() => {
          const {
            trimTrailingWhitespace: _trims,
            insertFinalNewline: _inserts,
            ...shown
          } = rules;
          return {
            ...shown,
            ...(trimTrailingWhitespace && { trimTrailingWhitespace }),
            ...(insertFinalNewline && { insertFinalNewline }),
          };
        })();
  opened.read = {
    ...opened.read,
    ...(nextRules !== undefined && { rules: nextRules }),
    ...(opened.read.made &&
      defaults !== undefined && { encodings: defaults.charsets }),
  };
  return true;
}

export function viewedStartOf(
  file: string,
  { text, made }: Read,
  at: number,
):
  { readonly start: ViewedStart } | { readonly refusal: Sentence } | undefined {
  if (made) {
    return { refusal: strings.editor.notSavedToView(basename(file)) };
  }
  return text === undefined
    ? { start: { byte: 0 } }
    : { start: { byte: text.byteAt(at), encoding: text.onDisk().encoding } };
}

export const savedStampOf = async (
  access: EditingAccess,
  file: string,
  bytes: Uint8Array,
): Promise<string> =>
  bytes.length > maxEditedBytes
    ? ((await access.stampOf(file)) ?? bytesVersion(bytes))
    : bytesVersion(bytes);

export async function savedReadOf(
  access: EditingAccess,
  file: string,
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
  const stamp = await savedStampOf(access, file, bytes);
  return {
    chosen: nextChosen,
    read: {
      ...read,
      made: false,
      size: bytes.length,
      stamp,
      encodings: sourcesOf(found, nextChosen, codePage),
    },
  };
}

const maxUnencodableNamed = 5;

export function unencodableMessage(
  file: string,
  encoding: TextEncoding,
  unencodable: readonly { readonly character: string }[],
): Sentence {
  const characters = [
    ...new Set(unencodable.map(({ character }) => character)),
  ].slice(0, maxUnencodableNamed);
  return strings.editor.unencodable(file, encoding, characters);
}

export function applySaveIn(
  file: string,
  text: EditedText,
  encoding: unknown,
  bom: unknown,
):
  | { readonly kind: 'invalid' | 'applied' }
  | { readonly kind: 'refused'; readonly message: Sentence } {
  if (
    (encoding !== 'auto' && !isTextEncoding(encoding)) ||
    typeof bom !== 'boolean' ||
    (encoding !== 'auto' && bom && markBytesOf(encoding) === undefined)
  ) {
    return { kind: 'invalid' };
  }
  const wanted = encoding === 'auto' ? text.onDisk() : { encoding, bom };
  const tried = text.saveIn(wanted.encoding, wanted.bom);
  if ('keptIn' in tried) {
    return {
      kind: 'refused',
      message: strings.editor.keptUnsaved(file, wanted.encoding, tried.keptIn),
    };
  }
  if (!('bytes' in tried)) {
    return {
      kind: 'refused',
      message: unencodableMessage(file, wanted.encoding, tried.unencodable),
    };
  }
  return { kind: 'applied' };
}

export function saveErrorMessage(file: string, error: unknown): Sentence {
  return error instanceof NoRoomToSave
    ? strings.editor.noRoom(file)
    : error instanceof KeptBeside
      ? strings.editor.keptBeside(file, error.beside)
      : strings.editor.couldNotSave(file, reasonOf(error));
}

export const shownOf = (read: Read, text: EditedText): TextShown => ({
  ...text.shown(),
  ...read.rules,
});

export const savingRulesFor = (rules: TextRules | undefined): SavingRules => ({
  trimTrailingWhitespace: rules?.trimTrailingWhitespace === true,
  insertFinalNewline: rules?.insertFinalNewline === true,
});

export const hasSource = (
  endings: readonly EndingSource[] | undefined,
  encodings: readonly EncodingSource[] | undefined,
  rules: TextRules | undefined,
  file: string,
): boolean =>
  typeof file === 'string' &&
  (rules?.indentFile === file ||
    rules?.tabSize?.file === file ||
    [...(endings ?? []), ...(encodings ?? [])].some(
      (source) => 'file' in source && source.file === file,
    ));

export function editingMessageOf(
  tab: string,
  file: string,
  read: Read,
  {
    changed,
    readOnly,
    endings,
  }: {
    readonly changed: boolean;
    readonly readOnly: boolean;
    readonly endings?: readonly EndingSource[] | undefined;
  },
): EditorToWebviewOf<'editing'> {
  const target = read.text?.target();
  const onDisk = read.text?.onDisk();
  return {
    type: 'editing',
    tab,
    file,
    ...(read.text !== undefined && {
      version: read.text.version,
      ...(read.text.generation > 0 && { generation: read.text.generation }),
    }),
    ...(target !== undefined && { encoding: target.encoding }),
    ...(target?.bom === true && { bom: true }),
    ...(onDisk !== undefined &&
      (onDisk.encoding !== target?.encoding || onDisk.bom !== target.bom) && {
        onDisk,
      }),
    ...(changed && { changed: true }),
    ...(readOnly && { readOnly: true }),
    ...(read.made && { made: true }),
    ...(read.size !== undefined && { size: read.size }),
    ...(read.error !== undefined && { error: read.error }),
    ...(endings !== undefined && { endingSources: endings }),
    ...(read.encodings !== undefined && { encodingSources: read.encodings }),
  };
}
