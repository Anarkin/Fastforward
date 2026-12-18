import { wordAround } from '../../../lib/shared/textMatches';
import { clusterBreak } from '../../../lib/page/graphemes';
import type { TextLine } from './lines';

export interface TextPlace {
  readonly start: number;
  readonly char: number;
}

export interface TextSelection {
  readonly anchor: TextPlace;
  readonly focus: TextPlace;
}

export interface CharRange {
  readonly from: number;
  readonly to: number;
}

const newline = '\n';

const carriageReturn = '\r';

export function textEnd(text: string): number {
  return text.endsWith(carriageReturn) ? text.length - 1 : text.length;
}

export const before = (one: TextPlace, other: TextPlace): boolean =>
  one.start < other.start ||
  (one.start === other.start && one.char < other.char);

export function ordered({ anchor, focus }: TextSelection): {
  readonly first: TextPlace;
  readonly last: TextPlace;
} {
  return before(focus, anchor)
    ? { first: focus, last: anchor }
    : { first: anchor, last: focus };
}

export const isEmpty = ({ anchor, focus }: TextSelection): boolean =>
  anchor.start === focus.start && anchor.char === focus.char;

export function selectedIn(
  selection: TextSelection | undefined,
  row: Pick<TextLine, 'start'>,
  shown: CharRange,
): CharRange | undefined {
  if (selection === undefined) {
    return undefined;
  }
  const { first, last } = ordered(selection);
  if (row.start < first.start || row.start > last.start) {
    return undefined;
  }
  const from = Math.max(shown.from, row.start === first.start ? first.char : 0);
  const to = Math.min(
    shown.to,
    row.start === last.start ? last.char : Infinity,
  );
  return to > from ? { from, to } : undefined;
}

const noRanges: readonly CharRange[] = [];

export function selectedAmong(
  selections: readonly (TextSelection | undefined)[],
  row: Pick<TextLine, 'start'>,
  shown: CharRange,
): readonly CharRange[] {
  let found: CharRange[] | undefined;
  for (const selection of selections) {
    const range = selectedIn(selection, row, shown);
    if (range !== undefined) {
      (found ??= []).push(range);
    }
  }
  return found === undefined
    ? noRanges
    : found.toSorted((one, other) => one.from - other.from);
}

export function breakSelected(
  selection: TextSelection | undefined,
  row: Pick<TextLine, 'start' | 'end'>,
): boolean {
  if (selection === undefined) {
    return false;
  }
  const { first, last } = ordered(selection);
  return (
    row.start >= first.start &&
    (last.start > row.end || (last.start === row.end && last.char > 0))
  );
}

export function wordAt(
  row: Pick<TextLine, 'start' | 'text'>,
  char: number,
): TextSelection {
  const text = row.text.slice(0, textEnd(row.text));
  const at = Math.max(0, Math.min(text.length, char));
  const word = wordAround(text, at);
  const from =
    word?.start ??
    (at >= text.length ? clusterBreak(text, text.length, false) : at);
  const to =
    word?.end ?? (from < text.length ? clusterBreak(text, from, true) : from);
  return {
    anchor: { start: row.start, char: from },
    focus: { start: row.start, char: to },
  };
}

export function lineAt(row: Pick<TextLine, 'start' | 'text'>): TextSelection {
  return {
    anchor: { start: row.start, char: 0 },
    focus: { start: row.start, char: textEnd(row.text) },
  };
}

export function selectedText(
  selection: TextSelection,
  rows: readonly TextLine[],
): string {
  const { first, last } = ordered(selection);
  let text = '';
  for (const row of rows) {
    if (row.start < first.start || row.start > last.start) {
      continue;
    }
    const ends = row.start === last.start;
    text += row.text.slice(
      row.start === first.start ? first.char : 0,
      ends ? last.char : undefined,
    );
    const endedByReturn =
      row.ending === undefined && row.text.endsWith(carriageReturn);
    if (!ends && row.cut !== true && !endedByReturn) {
      text += newline;
    }
  }
  return text;
}

export interface KeptText {
  readonly selection: TextSelection;
  readonly text: string;
}

const same = (one: TextPlace, other: TextPlace) =>
  one.start === other.start && one.char === other.char;

function holds(
  rows: readonly TextLine[],
  from: TextPlace,
  to: TextPlace,
): boolean {
  const first = rows[0]?.start;
  const last = rows.at(-1)?.start;
  return (
    first !== undefined &&
    last !== undefined &&
    from.start >= first &&
    to.start <= last
  );
}

export interface SelectionShape {
  readonly placed: (
    row: TextLine,
    char: number,
    like: TextPlace | undefined,
  ) => number;
  readonly word: (
    row: TextLine,
    char: number,
    like?: TextPlace,
  ) => TextSelection;
  readonly line: (
    row: TextLine,
    char: number,
    like?: TextPlace,
  ) => TextSelection;
  readonly drawn: (
    selection: TextSelection,
    row: TextLine,
  ) => readonly CharRange[];
  readonly text: (
    selection: TextSelection,
    rows: readonly TextLine[],
  ) => string;
  readonly clip: (
    text: string,
    selection: TextSelection,
    rows: readonly TextLine[],
  ) => string;
  readonly sought: (
    selection: TextSelection,
    rows: readonly TextLine[],
  ) => string | undefined;
}

export function keptOnShow(
  kept: KeptText | undefined,
  rows: readonly TextLine[],
  partial: boolean,
  textOf: (
    selection: TextSelection,
    rows: readonly TextLine[],
  ) => string = selectedText,
): { readonly settled: boolean; readonly restored: KeptText | undefined } {
  return {
    settled: rows.length > 0,
    restored:
      kept !== undefined &&
      rows.length > 0 &&
      (partial || textOf(kept.selection, rows) === kept.text)
        ? kept
        : undefined,
  };
}

export function keptText(
  kept: KeptText | undefined,
  selection: TextSelection,
  rows: readonly TextLine[],
  textOf: (
    selection: TextSelection,
    rows: readonly TextLine[],
  ) => string = selectedText,
): string | undefined {
  const { first, last } = ordered(selection);
  if (holds(rows, first, last)) {
    return textOf(selection, rows);
  }
  const { anchor, focus } = selection;
  if (kept === undefined || !same(kept.selection.anchor, anchor)) {
    return undefined;
  }
  const was = kept.selection.focus;
  if (same(was, focus)) {
    return kept.text;
  }
  const onward = before(was, focus);
  const [from, to] = onward ? [was, focus] : [focus, was];
  if (!holds(rows, from, to)) {
    return undefined;
  }
  const between = textOf({ anchor: from, focus: to }, rows);
  if (before(from, anchor)) {
    return onward ? kept.text.slice(between.length) : between + kept.text;
  }
  return onward
    ? kept.text + between
    : kept.text.slice(0, Math.max(0, kept.text.length - between.length));
}

export interface Gripped<Place> {
  readonly first: Place;
  readonly last: Place;
}

export function grippedReach<Place>(
  grip: Gripped<Place>,
  reached: Gripped<Place>,
  isBefore: (one: Place, other: Place) => boolean,
): { readonly anchor: Place; readonly focus: Place } {
  return isBefore(reached.first, grip.first)
    ? { anchor: grip.last, focus: reached.first }
    : {
        anchor: grip.first,
        focus: isBefore(reached.last, grip.last) ? grip.last : reached.last,
      };
}
