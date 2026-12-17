import * as path from 'node:path';
import type { ArchiveItem, ArchiveListing } from './archiveReader';
import { hasLineBreak, passwordGiven, type SevenZip } from './sevenZip';
import { strings } from '../../../lib/shared/strings';
import { refusalOf } from './sevenZipOutput';

const itemsStart = '----------';
const timePattern =
  /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)(?:\.(\d{1,3}))?/;

function fieldsOf(block: readonly string[]): ReadonlyMap<string, string> {
  const fields = new Map<string, string>();
  for (const line of block) {
    const at = line.indexOf(' = ');
    if (at > 0) {
      fields.set(line.slice(0, at), line.slice(at + 3));
    }
  }
  return fields;
}

function timeOf(text: string | undefined): number | undefined {
  const found = text === undefined ? null : timePattern.exec(text);
  if (found === null) {
    return undefined;
  }
  const [, year, month, day, hour, minute, second, fraction = '0'] = found;
  return Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    Number(fraction.padEnd(3, '0')),
  );
}

function sizeOf(text: string | undefined): number | undefined {
  const size = text === undefined || text === '' ? Number.NaN : Number(text);
  return Number.isSafeInteger(size) ? size : undefined;
}

const tarShorthand = /\.t(?:az|bz2?|gz|pz|xz|zst)$/i;

function nameExtractedOf(file: string): string {
  const name = path.basename(file).replace(/\.\d{3,}$/, '');
  if (tarShorthand.test(name)) {
    return name.replace(/\.[^.]+$/, '.tar');
  }
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(0, dot) : name;
}

function itemOf(
  fields: ReadonlyMap<string, string>,
  file: string,
): ArchiveItem | undefined {
  const rawPath = fields.get('Path');
  const itemPath =
    rawPath !== undefined && rawPath !== ''
      ? rawPath
      : fields.has('Size')
        ? nameExtractedOf(file)
        : undefined;
  if (itemPath === undefined) {
    return undefined;
  }
  const [letters = ''] = (fields.get('Attributes') ?? '').split(' ');
  const marked = fields.get('Folder');
  const folder = marked === undefined ? letters.includes('D') : marked === '+';
  const method = fields.get('Method');
  return {
    path: itemPath,
    folder,
    size: folder ? undefined : sizeOf(fields.get('Size')),
    modified: timeOf(fields.get('Modified')),
    hiddenAttribute: letters.includes('H'),
    link: (fields.get('Symbolic Link') ?? '') !== '',
    encrypted: fields.get('Encrypted') === '+',
    ...(method !== undefined && method !== '' && { method }),
  };
}

const trailingSummary = /^(?:Warnings|Errors): \d+$/;
const trailingSection = /^(?:WARNINGS|ERRORS):$/;

function isFieldLine(line: string): boolean {
  return line.indexOf(' = ') > 0;
}

function isMultilineOpen(lines: readonly string[], at: number): boolean {
  return (lines[at]?.endsWith(' = ') ?? false) && lines[at + 1] === '{';
}

function isHeaderSeparator(lines: readonly string[], at: number): boolean {
  if (lines[at] !== itemsStart) {
    return false;
  }
  if (at === 0) {
    return true;
  }
  if (lines[at - 1] !== '') {
    return false;
  }
  for (let i = at - 2; i >= 0; i--) {
    const line = lines[i] ?? '';
    if (line === '}') {
      return true;
    }
    if (line === '') {
      return false;
    }
  }
  return false;
}

function validTail(lines: readonly string[], from: number): boolean {
  let under = false;
  for (let i = from; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line === itemsStart) {
      return false;
    }
    if (line === '') {
      under = false;
    } else if (trailingSection.test(line)) {
      under = true;
    } else if (!under && !trailingSummary.test(line)) {
      return false;
    }
  }
  return true;
}

function createItemsValidator(lines: readonly string[]): {
  readonly valid: (start: number, inItem: boolean, hasKey: boolean) => boolean;
  readonly closeOf: Map<number, number>;
} {
  const memo = new Map<number, boolean>();
  const closeOf = new Map<number, number>();
  const valid = (
    start: number,
    startInItem: boolean,
    startHasKey: boolean,
  ): boolean => {
    const startKey = start * 4 + (startInItem ? 2 : 0) + (startHasKey ? 1 : 0);
    const cached = memo.get(startKey);
    if (cached !== undefined) {
      return cached;
    }
    let i = start;
    let inItem = startInItem;
    let hasKey = startHasKey;
    const finish = (ok: boolean): boolean => {
      memo.set(startKey, ok);
      return ok;
    };
    while (i < lines.length) {
      const line = lines[i] ?? '';
      if (line === '') {
        if (inItem && !hasKey) {
          return finish(false);
        }
        inItem = false;
        hasKey = false;
        i += 1;
        continue;
      }
      if (
        !inItem &&
        (trailingSummary.test(line) || trailingSection.test(line))
      ) {
        return finish(validTail(lines, i));
      }
      if (!isFieldLine(line)) {
        return finish(false);
      }
      inItem = true;
      if (line.startsWith('Path = ') || line.startsWith('Size = ')) {
        hasKey = true;
      }
      if (isMultilineOpen(lines, i)) {
        for (let close = i + 2; close < lines.length; close++) {
          if (lines[close] === '}' && valid(close + 1, true, hasKey)) {
            closeOf.set(i, close);
            return finish(true);
          }
        }
        return finish(false);
      }
      i += 1;
    }
    return finish(!inItem || hasKey);
  };
  return { valid, closeOf };
}

function itemsStartOf(lines: readonly string[]): {
  readonly start: number;
  readonly closeOf: Map<number, number>;
  readonly valid: (start: number, inItem: boolean, hasKey: boolean) => boolean;
} {
  const validator = createItemsValidator(lines);
  const first = lines.indexOf(itemsStart);
  if (first < 0) {
    return { start: -1, ...validator };
  }
  let multilineAt = -1;
  for (let i = 0; i < first; i++) {
    if (isMultilineOpen(lines, i)) {
      multilineAt = i;
      break;
    }
  }
  if (multilineAt < 0) {
    return { start: first, ...validator };
  }
  for (let i = multilineAt + 2; i < lines.length; i++) {
    if (isHeaderSeparator(lines, i) && validator.valid(i + 1, false, false)) {
      return { start: i, ...validator };
    }
  }
  return { start: first, ...validator };
}

function headerFieldsOf(
  lines: readonly string[],
  end: number,
): ReadonlyMap<string, string> {
  const header: string[] = [];
  for (let i = 0; i < end; i++) {
    const line = lines[i] ?? '';
    if (isMultilineOpen(lines, i)) {
      if (line.startsWith('Comment = ')) {
        let close = end - 1;
        while (close > i + 1 && lines[close] !== '}') {
          close -= 1;
        }
        i = close;
      } else {
        let close = i + 2;
        while (
          close < end &&
          !(
            lines[close] === '}' &&
            (close + 1 === end ||
              lines[close + 1] === '' ||
              isFieldLine(lines[close + 1] ?? ''))
          )
        ) {
          close += 1;
        }
        i = close;
      }
      continue;
    }
    header.push(line);
  }
  return fieldsOf(header);
}

const aes256Method = /\bAES-?256\b/i;

export async function listed(
  sevenZip: SevenZip,
  file: string,
  signal?: AbortSignal,
  password?: string,
): Promise<ArchiveListing> {
  if (password !== undefined && hasLineBreak(password)) {
    return { kind: 'refused', reason: strings.commander.passwordLineBreak };
  }
  const { switches, input } = passwordGiven(password);
  const run = await sevenZip(
    [
      'l',
      '-slt',
      '-spd',
      '-sccUTF-8',
      '-slsl',
      '-slmu',
      ...switches,
      '--',
      file,
    ],
    { signal, input },
  );
  const lines = run.output.split(/\r?\n/);
  const { start, closeOf, valid } = itemsStartOf(lines);
  if ((run.code !== 0 && run.code !== 1) || start < 0) {
    return { kind: 'refused', ...refusalOf(run, file) };
  }
  const items: ArchiveItem[] = [];
  let block: string[] = [];
  const flush = () => {
    const item = itemOf(fieldsOf(block), file);
    if (item !== undefined) {
      items.push(item);
    }
    block = [];
  };
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? '';
    if (line === '') {
      flush();
      continue;
    }
    if (isMultilineOpen(lines, i)) {
      let close = closeOf.get(i);
      if (close === undefined) {
        valid(i, true, true);
        close = closeOf.get(i);
      }
      if (close !== undefined) {
        if (line.startsWith('Symbolic Link = ') && close > i + 2) {
          block.push('Symbolic Link = +');
        }
        i = close;
        continue;
      }
    }
    block.push(line);
  }
  flush();
  const zipAes256 =
    headerFieldsOf(lines, start).get('Type')?.toLowerCase() === 'zip' &&
    items.some(
      (item) =>
        item.encrypted && !item.folder && aes256Method.test(item.method ?? ''),
    );
  return { kind: 'listed', items, ...(zipAes256 && { zipAes256: true }) };
}
