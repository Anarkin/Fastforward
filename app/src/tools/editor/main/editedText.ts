import { ChangeSet, RangeSet, Text } from '@codemirror/state';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import type { TextShown } from '../shared/protocol';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import { markBytesOf } from '../../../components/encodings/shared/byteOrderMarks';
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
const maxKeptBytesLength = 4;

function strayEndingsOf(
  value: unknown,
  defaultEnding: LineEnding,
  maxOffset: number,
): StrayEnding[] | undefined {
  if (!Array.isArray(value) || value.length > maxOffset + 1) {
    return undefined;
  }
  const strays: StrayEnding[] = [];
  const seen = new Set<number>();
  for (const each of value) {
    if (!isRecord(each)) {
      return undefined;
    }
    const at = ownPropertyOf(each, 'at');
    const ending = ownPropertyOf(each, 'ending');
    if (
      typeof at !== 'number' ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at > maxOffset ||
      seen.has(at) ||
      !isLineEnding(ending) ||
      ending === defaultEnding
    ) {
      return undefined;
    }
    seen.add(at);
    strays.push({ at, ending });
  }
  return strays;
}

function endingsOf(
  value: unknown,
  maxOffset: number,
): { ending: LineEnding; strayEndings: StrayEnding[] } | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const ending = ownPropertyOf(value, 'ending');
  if (!isLineEnding(ending)) {
    return undefined;
  }
  const strayEndings = strayEndingsOf(
    ownPropertyOf(value, 'strayEndings'),
    ending,
    maxOffset,
  );
  return strayEndings !== undefined ? { ending, strayEndings } : undefined;
}

const isBytes = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  value.length >= 1 &&
  value.length <= maxKeptBytesLength &&
  value.every(
    (byte: unknown) =>
      typeof byte === 'number' &&
      Number.isInteger(byte) &&
      byte >= 0 &&
      byte <= 255,
  );

function keptBytesOf(
  value: unknown,
  maxLength: number,
): KeptBytes[] | undefined {
  if (!Array.isArray(value) || value.length > maxLength) {
    return undefined;
  }
  const kept: KeptBytes[] = [];
  const seen = new Set<number>();
  for (const each of value) {
    if (!isRecord(each)) {
      return undefined;
    }
    const at = ownPropertyOf(each, 'at');
    const bytes = ownPropertyOf(each, 'bytes');
    if (
      typeof at !== 'number' ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      at >= maxLength ||
      seen.has(at) ||
      !isBytes(bytes)
    ) {
      return undefined;
    }
    seen.add(at);
    kept.push({ at, bytes });
  }
  return kept;
}

const bytesKey = (bytes: readonly number[]) => bytes.join(',');

export function recoveredText(
  copy: unknown,
  file: string,
): DecodedText | undefined {
  if (!isRecord(copy)) {
    return undefined;
  }
  const text = ownPropertyOf(copy, 'text');
  if (typeof text !== 'string') {
    return undefined;
  }
  const encoding = ownPropertyOf(copy, 'encoding');
  const bom = ownPropertyOf(copy, 'bom');
  const endings = endingsOf(copy, text.length);
  const keptBytes = keptBytesOf(ownPropertyOf(copy, 'keptBytes'), text.length);
  return ownPropertyOf(copy, 'file') === file &&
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

const isNonNegativeInt = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function validChangesJson(value: unknown, length: number): boolean {
  if (!Array.isArray(value)) {
    return false;
  }
  let oldLength = 0;
  let newLength = 0;
  for (let i = 0; i < value.length; i++) {
    const part: unknown = value[i];
    if (typeof part === 'number') {
      if (!isNonNegativeInt(part) || part === 0) {
        return false;
      }
      oldLength += part;
      newLength += part;
    } else if (Array.isArray(part) && part.length >= 1) {
      const deleted: unknown = part[0];
      if (!isNonNegativeInt(deleted)) {
        return false;
      }
      oldLength += deleted;
      if (oldLength > length) {
        return false;
      }
      if (part.length === 1) {
        if (deleted === 0) {
          return false;
        }
      } else {
        let inserted = part.length - 2;
        if (newLength + inserted > maxEditedLength) {
          return false;
        }
        for (let line = 1; line < part.length; line++) {
          const text: unknown = part[line];
          if (typeof text !== 'string') {
            return false;
          }
          inserted += text.length;
          if (
            newLength + inserted > maxEditedLength ||
            text.includes('\n') ||
            text.includes('\r')
          ) {
            return false;
          }
        }
        if (inserted === 0) {
          return false;
        }
        newLength += inserted;
      }
    } else {
      return false;
    }
    if (oldLength > length || newLength > maxEditedLength) {
      return false;
    }
  }
  return oldLength === length;
}

function changesOf(value: unknown, length: number): ChangeSet | undefined {
  if (!validChangesJson(value, length)) {
    return undefined;
  }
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

interface PreparedSave {
  readonly encoding: TextEncoding;
  readonly encoded: EncodedText;
  readonly baseVersion: number;
  readonly hasFixes: boolean;
  readonly changes: ChangeSet | undefined;
  readonly checkpoint: Saved;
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
    const nextBom = bom && markBytesOf(encoding) !== undefined;
    const tried = encodedText({ ...shown, encoding, bom: nextBom });
    if ('bytes' in tried) {
      this.encoding = encoding;
      this.bom = nextBom;
    }
    return tried;
  }

  edit(update: unknown): boolean {
    if (!isRecord(update)) {
      return false;
    }
    const sentGeneration = ownPropertyOf(update, 'generation');
    if (
      ownPropertyOf(update, 'version') !== this.version ||
      (sentGeneration !== undefined && sentGeneration !== this.generation) ||
      (sentGeneration === undefined && this.generation !== 0)
    ) {
      return false;
    }
    const sentChanges = ownPropertyOf(update, 'changes');
    const sentEndings = ownPropertyOf(update, 'endings');
    const sentKept = ownPropertyOf(update, 'kept');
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
    const nextLength =
      changes === undefined ? this.doc.length : changes.newLength;
    const endings =
      sentEndings === undefined
        ? undefined
        : endingsOf(sentEndings, nextLength);
    const kept =
      sentKept === undefined ? undefined : keptBytesOf(sentKept, nextLength);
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
          : RangeSet.of([]);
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

  prepareSave(rules: SavingRules): PreparedSave {
    const specs = savingFixChanges(this.doc, this.sinceSaved, rules);
    const hasFixes = specs.length > 0;
    let doc = this.doc;
    let strays = this.strays;
    let kept = this.kept;
    let changes: ChangeSet | undefined;
    if (hasFixes) {
      changes = ChangeSet.of(specs, this.doc.length);
      doc = changes.apply(this.doc);
      strays = movedMarks(this.strays, changes);
      kept = movedMarks(this.kept, changes);
    }
    const checkpoint: Saved = {
      doc,
      encoding: this.encoding,
      bom: this.bom,
      ending: this.ending,
      strays,
      kept,
      version: hasFixes ? this.version + 1 : this.version,
    };
    const shown = this.shownFrom(checkpoint);
    const encoded = encodedText(
      this.encoding === this.read.encoding
        ? shown
        : { ...shown, keptBytes: [] },
    );
    return {
      encoding: this.encoding,
      encoded,
      baseVersion: this.version,
      hasFixes,
      changes,
      checkpoint,
    };
  }

  commitSave(prepared: PreparedSave): {
    readonly appliedFixes: boolean;
    readonly savedVersion: number | undefined;
    readonly changes?: unknown;
  } {
    const unchangedDuringSave =
      this.version === prepared.baseVersion &&
      this.encoding === prepared.checkpoint.encoding &&
      this.bom === prepared.checkpoint.bom &&
      this.ending === prepared.checkpoint.ending;
    if (prepared.changes !== undefined && unchangedDuringSave) {
      this.doc = prepared.checkpoint.doc;
      this.strays = prepared.checkpoint.strays;
      this.kept = prepared.checkpoint.kept;
      this.version += 1;
      this.last = { ...prepared.checkpoint, version: this.version };
      this.sinceSaved = ChangeSet.empty(this.doc.length);
      return {
        appliedFixes: true,
        savedVersion: this.version,
        changes: prepared.changes.toJSON(),
      };
    }
    this.last = {
      ...prepared.checkpoint,
      version: unchangedDuringSave ? this.version : -1,
    };
    if (unchangedDuringSave) {
      this.sinceSaved = ChangeSet.empty(this.doc.length);
    }
    return {
      appliedFixes: false,
      savedVersion: unchangedDuringSave ? this.version : undefined,
    };
  }

  saved(checkpoint: object = this.current()): void {
    if (isSaved(checkpoint)) {
      this.last = checkpoint;
      if (checkpoint.version === this.version) {
        this.sinceSaved = ChangeSet.empty(this.doc.length);
      }
    }
  }

  seedSinceSaved(fromText: string): void {
    const toText = this.doc.toString();
    if (fromText === toText) {
      this.sinceSaved = ChangeSet.empty(this.doc.length);
      return;
    }
    let prefix = 0;
    const limit = Math.min(fromText.length, toText.length);
    while (
      prefix < limit &&
      fromText.charCodeAt(prefix) === toText.charCodeAt(prefix)
    ) {
      prefix++;
    }
    let suffix = 0;
    while (
      suffix < limit - prefix &&
      fromText.charCodeAt(fromText.length - 1 - suffix) ===
        toText.charCodeAt(toText.length - 1 - suffix)
    ) {
      suffix++;
    }
    this.sinceSaved = ChangeSet.of(
      {
        from: prefix,
        to: fromText.length - suffix,
        insert: toText.slice(prefix, toText.length - suffix),
      },
      fromText.length,
    );
  }

  private shownFrom(snapshot: Saved): TextShown {
    return {
      text: snapshot.doc.toString(),
      version: snapshot.version,
      ...(this.generation > 0 && { generation: this.generation }),
      encoding: snapshot.encoding,
      bom: snapshot.bom,
      ending: snapshot.ending,
      strayEndings: marksListed(snapshot.strays, (at, { ending }) => ({
        at,
        ending,
      })),
      keptBytes: marksListed(snapshot.kept, (at, { bytes }) => ({ at, bytes })),
    };
  }

  shown(): TextShown {
    return this.shownFrom(this.current());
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
