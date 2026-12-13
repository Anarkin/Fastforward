import { invertedEffects } from '@codemirror/commands';
import {
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Text,
  type TransactionSpec,
} from '@codemirror/state';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import { lineBreaks } from '../../../components/editing/page/clipboard';
import { strings } from '../../../lib/shared/strings';
import {
  droppedMapped,
  EndingMark,
  endingTexts,
  isLineEnding,
  marksAdded,
  marksDropped,
  marksListed,
  movedMarks,
  strayMarks,
  type DroppedMark,
  type LineEnding,
  type StrayEnding,
} from '../shared/textMarks';

export interface Endings {
  readonly ending: LineEnding;
  readonly strays: RangeSet<EndingMark>;
}

interface SentEndings {
  readonly ending: LineEnding;
  readonly strayEndings: readonly StrayEnding[];
}

const setEndings = StateEffect.define<SentEndings>();

export const restoredStrays = StateEffect.define<
  readonly DroppedMark<EndingMark>[]
>({
  map: droppedMapped,
});

export const endingsField = StateField.define<Endings>({
  create: () => ({ ending: 'lf', strays: RangeSet.of([]) }),
  update(value, transaction) {
    let next = transaction.docChanged
      ? { ...value, strays: movedMarks(value.strays, transaction.changes) }
      : value;
    for (const effect of transaction.effects) {
      if (effect.is(setEndings)) {
        next = {
          ending: effect.value.ending,
          strays: strayMarks(transaction.newDoc, effect.value.strayEndings),
        };
      }
      if (effect.is(restoredStrays)) {
        next = {
          ...next,
          strays: marksAdded(
            next.strays,
            transaction.newDoc,
            effect.value,
            '\n',
          ),
        };
      }
    }
    return next;
  },
  provide: (field) =>
    lineBreaks.of({
      after: (state, lineEnd) =>
        endingTexts[endingAfter(state.field(field), lineEnd)],
      main: (state) => endingTexts[state.field(field).ending],
      stampOf: (state) => state.field(field),
    }),
});

function endingAfter({ ending, strays }: Endings, lineEnd: number): LineEnding {
  let ended = ending;
  strays.between(lineEnd, lineEnd + 1, (_from, _to, mark) => {
    ended = mark.ending;
  });
  return ended;
}

export function endingsFrom(
  doc: Text,
  shown: {
    readonly ending: LineEnding;
    readonly strayEndings: readonly StrayEnding[];
  },
): Extension {
  return endingsField.init(() => ({
    ending: shown.ending,
    strays: strayMarks(doc, shown.strayEndings),
  }));
}

export const endingsUndone = invertedEffects.of((transaction) => {
  const before = transaction.startState.field(endingsField, false);
  if (before === undefined) {
    return [];
  }
  const dropped = transaction.docChanged
    ? marksDropped(before.strays, transaction.changes)
    : [];
  return [
    ...(transaction.effects.some((effect) => effect.is(setEndings))
      ? [setEndings.of(endingsSent(before))]
      : []),
    ...(dropped.length > 0 ? [restoredStrays.of(dropped)] : []),
  ];
});

export function convertedTo(ending: LineEnding): TransactionSpec {
  return {
    effects: setEndings.of({ ending, strayEndings: [] }),
    userEvent: 'convert',
  };
}

export function endingsChanged(
  transactions: readonly {
    readonly effects: readonly StateEffect<unknown>[];
  }[],
): boolean {
  return transactions.some((transaction) =>
    transaction.effects.some(
      (effect) => effect.is(setEndings) || effect.is(restoredStrays),
    ),
  );
}

export function endingsSent({ ending, strays }: Endings): {
  readonly ending: LineEnding;
  readonly strayEndings: readonly StrayEnding[];
} {
  return {
    ending,
    strayEndings: marksListed(strays, (at, mark) => ({
      at,
      ending: mark.ending,
    })),
  };
}

export function endingCounts(
  state: EditorState,
): Readonly<Record<LineEnding, number>> {
  const { ending, strays } = state.field(endingsField);
  const counts = { lf: 0, crlf: 0, cr: 0 };
  let stray = 0;
  for (const cursor = strays.iter(); cursor.value !== null; cursor.next()) {
    counts[cursor.value.ending] += 1;
    stray += 1;
  }
  counts[ending] += state.doc.lines - 1 - stray;
  return counts;
}

const convertible: readonly LineEnding[] = ['lf', 'crlf'];

export interface Conversion {
  readonly ending: LineEnding;
  readonly label: string;
  readonly changes: boolean;
}

export const conversionsOf = (
  counts: Readonly<Record<LineEnding, number>>,
): readonly Conversion[] =>
  convertible.map((ending) => ({
    ending,
    label: strings.editor.convertTo(strings.editor.endingNames[ending]),
    changes: Object.entries(counts).some(
      ([other, count]) => other !== ending && count > 0,
    ),
  }));

export type SerializedEndingEffect =
  | {
      readonly type: 'setEndings';
      readonly ending: LineEnding;
      readonly strayEndings: readonly StrayEnding[];
    }
  | {
      readonly type: 'restoredStrays';
      readonly strays: readonly StrayEnding[];
    };

export function endingEffectToJson(
  effect: StateEffect<unknown>,
): SerializedEndingEffect | undefined {
  if (effect.is(setEndings)) {
    return {
      type: 'setEndings',
      ending: effect.value.ending,
      strayEndings: effect.value.strayEndings,
    };
  }
  if (effect.is(restoredStrays)) {
    return {
      type: 'restoredStrays',
      strays: effect.value.map(({ at, mark }) => ({
        at,
        ending: mark.ending,
      })),
    };
  }
  return undefined;
}

function validStrays(value: unknown): readonly StrayEnding[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const strays: StrayEnding[] = [];
  const seen = new Set<number>();
  for (const item of value) {
    if (!isRecord(item)) {
      return undefined;
    }
    const at = ownPropertyOf(item, 'at');
    const ending = ownPropertyOf(item, 'ending');
    if (
      typeof at !== 'number' ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      seen.has(at) ||
      !isLineEnding(ending)
    ) {
      return undefined;
    }
    seen.add(at);
    strays.push({ at, ending });
  }
  return strays;
}

export function endingEffectFromJson(
  value: unknown,
): StateEffect<unknown> | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const type = ownPropertyOf(value, 'type');
  if (type === 'setEndings') {
    const ending = ownPropertyOf(value, 'ending');
    const strayEndings = validStrays(ownPropertyOf(value, 'strayEndings'));
    if (
      !isLineEnding(ending) ||
      strayEndings === undefined ||
      strayEndings.some((each) => each.ending === ending)
    ) {
      throw new RangeError('Invalid setEndings history effect');
    }
    return setEndings.of({ ending, strayEndings });
  }
  if (type === 'restoredStrays') {
    const strays = validStrays(ownPropertyOf(value, 'strays'));
    if (strays === undefined) {
      throw new RangeError('Invalid restoredStrays history effect');
    }
    return restoredStrays.of(
      strays.map(({ at, ending }) => ({ at, mark: new EndingMark(ending) })),
    );
  }
  return undefined;
}
