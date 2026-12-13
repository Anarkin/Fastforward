import {
  EditorState,
  type Extension,
  type RangeSet,
  type RangeValue,
  type Transaction,
} from '@codemirror/state';
import { endingsField, restoredStrays } from './endings';
import { keptField, restoredKept } from './undecodedBytes';
import type { DroppedMark } from '../shared/textMarks';

interface Piece {
  readonly at: number;
  readonly text: string;
}

interface Moved {
  readonly from: Piece;
  readonly to: Piece;
}

const lineBreak = '\n';

function movedPieces({ changes, startState }: Transaction): Moved[] {
  const removed: Piece[] = [];
  const inserted: Piece[] = [];
  changes.iterChanges((fromA, toA, fromB, _toB, insert) => {
    if (toA > fromA) {
      removed.push({ at: fromA, text: startState.sliceDoc(fromA, toA) });
    }
    if (insert.length > 0) {
      inserted.push({ at: fromB, text: insert.toString() });
    }
  }, true);
  return removed.flatMap((from, index) => {
    const to = inserted[index];
    return to === undefined ? [] : [{ from, to }];
  });
}

function placeIn({ from, to }: Moved, at: number): number | undefined {
  const offset = at - from.at;
  const last = from.text.length - 1;
  if (offset < 0 || offset > last) {
    return undefined;
  }
  if (from.text.slice(1) + lineBreak === to.text) {
    return to.at + (offset === 0 ? last : offset - 1);
  }
  return lineBreak + from.text.slice(0, -1) === to.text
    ? to.at + (offset === last ? 0 : offset + 1)
    : undefined;
}

function marksMoved<Mark extends RangeValue>(
  marks: RangeSet<Mark> | undefined,
  moved: readonly Moved[],
): DroppedMark<Mark>[] {
  return moved.flatMap((each) => {
    const placed: DroppedMark<Mark>[] = [];
    const { at, text } = each.from;
    marks?.between(at, at + text.length, (from, _to, mark) => {
      const place = placeIn(each, from);
      if (place !== undefined) {
        placed.push({ at: place, mark });
      }
    });
    return placed;
  });
}

export const movedLinesKept: Extension = EditorState.transactionExtender.of(
  (transaction) => {
    if (!transaction.isUserEvent('move.line')) {
      return null;
    }
    const { startState } = transaction;
    const moved = movedPieces(transaction);
    const kept = marksMoved(startState.field(keptField, false), moved);
    const strays = marksMoved(
      startState.field(endingsField, false)?.strays,
      moved,
    );
    return {
      effects: [
        ...(kept.length > 0 ? [restoredKept.of(kept)] : []),
        ...(strays.length > 0 ? [restoredStrays.of(strays)] : []),
      ],
    };
  },
);
