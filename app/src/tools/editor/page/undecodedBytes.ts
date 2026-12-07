import { invertedEffects } from '@codemirror/commands';
import {
  RangeSet,
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Text,
} from '@codemirror/state';
import {
  droppedMapped,
  KeptMark,
  keptMarks,
  keptPlaceholder,
  marksAdded,
  marksDropped,
  marksListed,
  movedMarks,
  type DroppedMark,
  type KeptBytes,
} from '../shared/textMarks';

const restoredKept = StateEffect.define<readonly DroppedMark<KeptMark>[]>({
  map: droppedMapped,
});

export const keptField = StateField.define<RangeSet<KeptMark>>({
  create: () => RangeSet.empty,
  update(kept, transaction) {
    let next = transaction.docChanged
      ? movedMarks(kept, transaction.changes)
      : kept;
    for (const effect of transaction.effects) {
      if (effect.is(restoredKept)) {
        next = marksAdded(
          next,
          transaction.newDoc,
          effect.value,
          keptPlaceholder,
        );
      }
    }
    return next;
  },
});

export const keptFrom = (
  doc: Text,
  shown: { readonly keptBytes: readonly KeptBytes[] },
): Extension => keptField.init(() => keptMarks(doc, shown.keptBytes));

export const keptUndone = invertedEffects.of((transaction) => {
  const before = transaction.startState.field(keptField, false);
  const dropped =
    before === undefined || !transaction.docChanged
      ? []
      : marksDropped(before, transaction.changes);
  return dropped.length > 0 ? [restoredKept.of(dropped)] : [];
});

export const keptRestored = (
  transactions: readonly {
    readonly effects: readonly StateEffect<unknown>[];
  }[],
): boolean =>
  transactions.some((transaction) =>
    transaction.effects.some((effect) => effect.is(restoredKept)),
  );

export const keptSent = (state: EditorState): KeptBytes[] =>
  marksListed(state.field(keptField), (at, { bytes }) => ({ at, bytes }));

export interface SerializedKeptEffect {
  readonly type: 'restoredKept';
  readonly kept: readonly KeptBytes[];
}

export function keptEffectToJson(
  effect: StateEffect<unknown>,
): SerializedKeptEffect | undefined {
  return effect.is(restoredKept)
    ? {
        type: 'restoredKept',
        kept: effect.value.map(({ at, mark }) => ({
          at,
          bytes: [...mark.bytes],
        })),
      }
    : undefined;
}

function validKept(value: unknown): readonly KeptBytes[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const kept: KeptBytes[] = [];
  const seen = new Set<number>();
  for (const item of value) {
    if (typeof item !== 'object' || item === null) {
      return undefined;
    }
    const at: unknown = Reflect.get(item, 'at');
    const bytes: unknown = Reflect.get(item, 'bytes');
    if (
      typeof at !== 'number' ||
      !Number.isSafeInteger(at) ||
      at < 0 ||
      seen.has(at) ||
      !Array.isArray(bytes) ||
      bytes.length === 0 ||
      !bytes.every(
        (byte): byte is number =>
          typeof byte === 'number' &&
          Number.isInteger(byte) &&
          byte >= 0 &&
          byte <= 255,
      )
    ) {
      return undefined;
    }
    seen.add(at);
    kept.push({ at, bytes: [...bytes] });
  }
  return kept;
}

export function keptEffectFromJson(
  value: unknown,
): StateEffect<unknown> | undefined {
  if (
    typeof value !== 'object' ||
    value === null ||
    Reflect.get(value, 'type') !== 'restoredKept'
  ) {
    return undefined;
  }
  const kept = validKept(Reflect.get(value, 'kept'));
  if (kept === undefined) {
    throw new RangeError('Invalid restoredKept history effect');
  }
  return restoredKept.of(
    kept.map(({ at, bytes }) => ({ at, mark: new KeptMark(bytes) })),
  );
}
