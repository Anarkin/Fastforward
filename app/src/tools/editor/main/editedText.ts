import { ChangeSet, RangeSet, Text } from '@codemirror/state';
import type { TextShown } from '../shared/protocol';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import {
  isLineEnding,
  keptMarks,
  marksListed,
  movedMarks,
  strayMarks,
  type EndingMark,
  type KeptBytes,
  type KeptMark,
  type LineEnding,
  type StrayEnding,
} from '../shared/textMarks';
import { savingFixChanges, type SavingRules } from '../shared/savingRules';
import { encodedText, type DecodedText, type EncodedText } from './textCodec';

const maxEditedLength = 64 * 1024 * 1024;

function strayEndingsOf(value: unknown): StrayEnding[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const strays: StrayEnding[] = [];
  for (const each of value) {
    if (typeof each !== 'object' || each === null) {
      return undefined;
    }
    const at: unknown = Reflect.get(each, 'at');
    const ending: unknown = Reflect.get(each, 'ending');
    if (
      !Number.isSafeInteger(at) ||
      typeof at !== 'number' ||
      !isLineEnding(ending)
    ) {
      return undefined;
    }
    strays.push({ at, ending });
  }
  return strays;
}

function endingsOf(
  value: unknown,
): { ending: LineEnding; strayEndings: StrayEnding[] } | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const ending: unknown = Reflect.get(value, 'ending');
  const strayEndings = strayEndingsOf(Reflect.get(value, 'strayEndings'));
  return isLineEnding(ending) && strayEndings !== undefined
    ? { ending, strayEndings }
    : undefined;
}

const isBytes = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.every(
    (byte: unknown) =>
      typeof byte === 'number' &&
      Number.isInteger(byte) &&
      byte >= 0 &&
      byte <= 255,
  );

function keptBytesOf(value: unknown): KeptBytes[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const kept: KeptBytes[] = [];
  for (const each of value) {
    if (typeof each !== 'object' || each === null) {
      return undefined;
    }
    const at: unknown = Reflect.get(each, 'at');
    const bytes: unknown = Reflect.get(each, 'bytes');
    if (
      !Number.isSafeInteger(at) ||
      typeof at !== 'number' ||
      !isBytes(bytes)
    ) {
      return undefined;
    }
    kept.push({ at, bytes });
  }
  return kept;
}

const bytesKey = (bytes: readonly number[]) => bytes.join(',');

export function recoveredText(
  copy: unknown,
  file: string,
): DecodedText | undefined {
  if (typeof copy !== 'object' || copy === null) {
    return undefined;
  }
  const text: unknown = Reflect.get(copy, 'text');
  const encoding: unknown = Reflect.get(copy, 'encoding');
  const bom: unknown = Reflect.get(copy, 'bom');
  const endings = endingsOf(copy);
  const keptBytes = keptBytesOf(Reflect.get(copy, 'keptBytes'));
  return Reflect.get(copy, 'file') === file &&
    typeof text === 'string' &&
    isTextEncoding(encoding) &&
    typeof bom === 'boolean' &&
    endings !== undefined &&
    keptBytes !== undefined
    ? {
        text,
        encoding,
        bom,
        ending: endings.ending,
        endings: { lf: 0, crlf: 0, cr: 0 },
        strayEndings: endings.strayEndings,
        keptBytes,
      }
    : undefined;
}

function changesOf(value: unknown, length: number): ChangeSet | undefined {
  try {
    const changes = ChangeSet.fromJSON(value);
    return changes.length === length && changes.newLength <= maxEditedLength
      ? changes
      : undefined;
  } catch {
    return undefined;
  }
}

const isSaved = (value: object): value is Saved =>
  'doc' in value && value.doc instanceof Text;

interface Saved {
  readonly doc: Text;
  readonly encoding: TextEncoding;
  readonly bom: boolean;
  readonly ending: LineEnding;
  readonly strays: RangeSet<EndingMark>;
  readonly kept: RangeSet<KeptMark>;
  readonly version: number;
}

export class EditedText {
  private doc: Text;
  private encoding: TextEncoding;
  private bom: boolean;
  private ending: LineEnding;
  private strays: RangeSet<EndingMark>;
  private kept: RangeSet<KeptMark>;
  private readonly keptRead: ReadonlySet<string>;
  private sinceSaved: ChangeSet;
  private last: Saved;
  version: number;
  generation: number;

  constructor(
    private readonly read: DecodedText,
    fallbackEnding: LineEnding = 'lf',
    version = 0,
    generation = 0,
  ) {
    this.version = version;
    this.generation = generation;
    this.encoding = read.encoding;
    this.bom = read.bom;
    this.doc = Text.of(read.text.split('\n'));
    this.ending = read.ending ?? fallbackEnding;
    this.strays = strayMarks(this.doc, read.strayEndings);
    this.kept = keptMarks(this.doc, read.keptBytes);
    this.keptRead = new Set(read.keptBytes.map(({ bytes }) => bytesKey(bytes)));
    this.sinceSaved = ChangeSet.empty(this.doc.length);
    this.last = this.current();
  }

  checkpoint(): object {
    return this.current();
  }

  private current(): Saved {
    return {
      doc: this.doc,
      encoding: this.encoding,
      bom: this.bom,
      ending: this.ending,
      strays: this.strays,
      kept: this.kept,
      version: this.version,
    };
  }

  onDisk(): { readonly encoding: TextEncoding; readonly bom: boolean } {
    return { encoding: this.last.encoding, bom: this.last.bom };
  }

  target(): { readonly encoding: TextEncoding; readonly bom: boolean } {
    return { encoding: this.encoding, bom: this.bom };
  }

  saveIn(
    encoding: TextEncoding,
    bom: boolean,
  ): EncodedText | { readonly keptIn: TextEncoding } {
    const shown = this.shown();
    if (encoding !== this.read.encoding && shown.keptBytes.length > 0) {
      return { keptIn: this.read.encoding };
    }
    const tried = encodedText({ ...shown, encoding, bom });
    if ('bytes' in tried) {
      this.encoding = encoding;
      this.bom = bom;
    }
    return tried;
  }

  edit(update: unknown): boolean {
    if (typeof update !== 'object' || update === null) {
      return false;
    }
    const sentGeneration: unknown = Reflect.get(update, 'generation');
    if (
      Reflect.get(update, 'version') !== this.version ||
      (sentGeneration !== undefined && sentGeneration !== this.generation) ||
      (sentGeneration === undefined && this.generation !== 0)
    ) {
      return false;
    }
    const sentChanges: unknown = Reflect.get(update, 'changes');
    const sentEndings: unknown = Reflect.get(update, 'endings');
    const sentKept: unknown = Reflect.get(update, 'kept');
    if (
      sentChanges === undefined &&
      sentEndings === undefined &&
      sentKept === undefined
    ) {
      return false;
    }
    const changes =
      sentChanges === undefined
        ? undefined
        : changesOf(sentChanges, this.doc.length);
    const endings =
      sentEndings === undefined ? undefined : endingsOf(sentEndings);
    const kept = sentKept === undefined ? undefined : keptBytesOf(sentKept);
    if (
      (sentChanges !== undefined && changes === undefined) ||
      (sentEndings !== undefined && endings === undefined) ||
      (sentKept !== undefined && kept === undefined)
    ) {
      return false;
    }
    if (changes !== undefined) {
      this.doc = changes.apply(this.doc);
      this.strays = movedMarks(this.strays, changes);
      this.kept = movedMarks(this.kept, changes);
      this.sinceSaved = this.sinceSaved.compose(changes);
    }
    if (endings !== undefined) {
      this.ending = endings.ending;
      this.strays = strayMarks(this.doc, endings.strayEndings);
    }
    if (kept !== undefined) {
      this.kept =
        this.encoding === this.read.encoding
          ? keptMarks(
              this.doc,
              kept.filter(({ bytes }) => this.keptRead.has(bytesKey(bytes))),
            )
          : RangeSet.empty;
    }
    this.version += 1;
    return true;
  }

  changed(): boolean {
    const { doc, encoding, bom, ending, strays, kept } = this.last;
    return !(
      encoding === this.encoding &&
      bom === this.bom &&
      ending === this.ending &&
      doc.length === this.doc.length &&
      doc.eq(this.doc) &&
      RangeSet.eq([strays], [this.strays]) &&
      RangeSet.eq([kept], [this.kept])
    );
  }

  applySavingFixes(rules: SavingRules): boolean {
    const specs = savingFixChanges(this.doc, this.sinceSaved, rules);
    if (specs.length === 0) {
      return false;
    }
    const changes = ChangeSet.of(specs, this.doc.length);
    this.doc = changes.apply(this.doc);
    this.strays = movedMarks(this.strays, changes);
    this.kept = movedMarks(this.kept, changes);
    this.sinceSaved = this.sinceSaved.compose(changes);
    this.version += 1;
    return true;
  }

  saved(checkpoint: object = this.current()): void {
    if (isSaved(checkpoint)) {
      this.last = checkpoint;
      if (checkpoint.version === this.version) {
        this.sinceSaved = ChangeSet.empty(this.doc.length);
      }
    }
  }

  shown(): TextShown {
    return {
      text: this.doc.toString(),
      version: this.version,
      ...(this.generation > 0 && { generation: this.generation }),
      encoding: this.encoding,
      bom: this.bom,
      ending: this.ending,
      strayEndings: marksListed(this.strays, (at, { ending }) => ({
        at,
        ending,
      })),
      keptBytes: marksListed(this.kept, (at, { bytes }) => ({ at, bytes })),
    };
  }

  encoded(): EncodedText {
    const shown = this.shown();
    return encodedText(
      this.encoding === this.read.encoding
        ? shown
        : { ...shown, keptBytes: [] },
    );
  }

  byteAt(at: number): number {
    const shown = this.shown();
    const before = encodedText({
      ...shown,
      ...this.onDisk(),
      text: shown.text.slice(0, Math.max(0, at)),
    });
    return 'bytes' in before ? before.bytes.length : 0;
  }
}
