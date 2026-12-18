import {
  useCallback,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  type RefObject,
} from 'react';
import {
  ChangeSet,
  EditorSelection,
  type EditorState,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import {
  InputSession,
  type InputUpdate,
} from '../../../components/editing/page/inputSession';
import {
  lineStartsOf,
  offsetIn,
  plainApplied,
  plainCaretOf,
  plainStateOf,
  positionIn,
} from '../../../components/editing/page/plainText';
import { modalOpen } from '../../../lib/page/shortcuts';
import type { Box } from '../../../lib/shared/geometry';
import type { Board } from '../shared/board';
import type { Unit } from './grid';
import { placeOf } from './nodeText';
import type { Typing } from './state';
import { typedLayout } from './typedLayout';
import type { Caret } from './typing';

type CellOf = (offset: number, assoc: number) => Box | undefined;

interface Placed {
  readonly origin: { readonly column: number; readonly row: number };
  readonly cell: { readonly width: number; readonly height: number };
  readonly left: number;
  readonly top: number;
  readonly unit: Unit;
  readonly widths: Parameters<typeof typedLayout>[2];
}

function typedCellOf(board: Board, drawn: Placed, typing: Typing): CellOf {
  const layout = typedLayout(board, drawn.unit, drawn.widths, typing);
  return (offset, assoc) => {
    const place =
      layout === undefined
        ? undefined
        : placeOf(layout.rows, offset, layout.widths, assoc);
    if (layout === undefined || place === undefined) {
      return undefined;
    }
    const column = layout.area.column + place.column - layout.across;
    const row = layout.area.row + place.row - layout.scroll;
    return {
      left: drawn.left + (column - drawn.origin.column) * drawn.cell.width,
      top: drawn.top + (row - drawn.origin.row) * drawn.cell.height,
      width: Math.max(1, place.cells) * drawn.cell.width,
      height: drawn.cell.height,
    };
  };
}

const rectOf = ({ left, top, width, height }: Box) =>
  new DOMRect(left, top, width, height);

const sameCaret = (one: Caret, other: Caret) =>
  one.text === other.text &&
  one.anchor === other.anchor &&
  one.head === other.head &&
  one.goalColumn === other.goalColumn &&
  (one.assoc ?? 0) === (other.assoc ?? 0);

const updateOf = (
  transaction: Transaction,
  geometryChanged = transaction.docChanged,
): InputUpdate => ({
  state: transaction.state,
  startState: transaction.startState,
  transactions: [transaction],
  changes: transaction.changes,
  docChanged: transaction.docChanged,
  selectionSet: transaction.selection !== undefined,
  geometryChanged,
});

const cleanSingleLine = (part: string) => part.replaceAll(/[\r\n]+/g, ' ');

const placedAnew = (state: EditorState): InputUpdate => ({
  state,
  startState: state,
  transactions: [],
  changes: ChangeSet.empty(state.doc.length),
  docChanged: false,
  selectionSet: false,
  geometryChanged: true,
});

interface Session {
  readonly input: InputSession;
  readonly kept: {
    state: EditorState;
    text: string;
    starts: readonly number[];
  };
}

export function useTypingSession(
  element: RefObject<HTMLElement | null>,
  typing: Typing | undefined,
  typed: (caret: Caret) => void,
  singleLine = false,
): (
  board: Board,
  drawn: Placed | undefined,
  typing: Typing | undefined,
  control: Box,
) => void {
  const session = useRef<Session>(undefined);
  const boxes = useRef<{ cellOf: CellOf; control: Box }>(undefined);
  const id = typing?.session;
  const started = useEffectEvent(() => typing);
  const onTyped = useEffectEvent((caret: Caret) => typed(caret));
  const isSingleLine = useEffectEvent(() => singleLine);

  useLayoutEffect(() => {
    const host = element.current;
    const start = started();
    if (host === null || id === undefined || start === undefined) {
      return undefined;
    }
    const { state, starts } = plainStateOf(start);
    const kept = { state, text: start.text, starts };
    const dispatch = (change: Transaction | TransactionSpec) => {
      const transaction =
        change instanceof Transaction ? change : kept.state.update(change);
      let nextCaret = plainApplied(kept.text, kept.starts, transaction);
      if (isSingleLine() && /[\r\n]/.test(nextCaret.text)) {
        const text = cleanSingleLine(nextCaret.text);
        const anchor = cleanSingleLine(
          nextCaret.text.slice(0, nextCaret.anchor),
        ).length;
        const head = cleanSingleLine(
          nextCaret.text.slice(0, nextCaret.head),
        ).length;
        nextCaret = { text, anchor, head };
        const cleanStarts = lineStartsOf(text);
        const cleanTransaction = kept.state.update({
          changes: { from: 0, to: kept.state.doc.length, insert: text },
          selection: EditorSelection.create([
            EditorSelection.range(anchor, head),
          ]),
        });
        kept.state = cleanTransaction.state;
        kept.text = text;
        kept.starts = cleanStarts;
        input.update(updateOf(cleanTransaction, true));
        onTyped(nextCaret);
        return;
      }
      kept.state = transaction.state;
      kept.text = nextCaret.text;
      kept.starts = lineStartsOf(nextCaret.text);
      input.update(updateOf(transaction));
      onTyped(nextCaret);
    };
    const input: InputSession = new InputSession({
      get state() {
        return kept.state;
      },
      element: host,
      dispatch,
      cellOf: (at, assoc) => {
        const box = boxes.current?.cellOf(
          offsetIn(kept.state, kept.starts, at),
          assoc,
        );
        return box === undefined ? undefined : rectOf(box);
      },
      control: () =>
        rectOf(boxes.current?.control ?? host.getBoundingClientRect()),
    });
    session.current = { input, kept };
    if (
      !modalOpen() &&
      host.ownerDocument.activeElement?.closest('.floating-search') == null
    ) {
      host.focus({ preventScroll: true });
    }
    return () => {
      input.destroy();
      session.current = undefined;
    };
  }, [element, id]);

  useLayoutEffect(() => {
    const current = session.current;
    if (current === undefined || typing === undefined) {
      return;
    }
    const { state, text, starts } = current.kept;
    if (sameCaret(plainCaretOf(text, starts, state), typing)) {
      return;
    }
    const nextStarts = lineStartsOf(typing.text);
    const nextDoc = typing.text.replaceAll(/\r\n?/g, '\n');
    const docChanged = state.doc.toString() !== nextDoc;
    const targetState = docChanged
      ? state.update({
          changes: { from: 0, to: state.doc.length, insert: nextDoc },
        }).state
      : state;
    const nextSelection = EditorSelection.create([
      EditorSelection.range(
        positionIn(targetState, nextStarts, typing.anchor),
        positionIn(targetState, nextStarts, typing.head),
        typing.goalColumn,
        undefined,
        typing.assoc,
      ),
    ]);
    const currentMain = targetState.selection.main;
    const nextMain = nextSelection.main;
    const selectionChanged =
      currentMain.anchor !== nextMain.anchor ||
      currentMain.head !== nextMain.head ||
      currentMain.goalColumn !== nextMain.goalColumn ||
      currentMain.assoc !== nextMain.assoc;
    current.kept.text = typing.text;
    current.kept.starts = nextStarts;
    if (!docChanged && !selectionChanged) {
      return;
    }
    const transaction = state.update({
      ...(docChanged && {
        changes: { from: 0, to: state.doc.length, insert: nextDoc },
      }),
      selection: nextSelection,
    });
    current.kept.state = transaction.state;
    current.input.update(updateOf(transaction, true));
  }, [typing]);

  return useCallback(
    (
      board: Board,
      drawn: Placed | undefined,
      now: Typing | undefined,
      control: Box,
    ) => {
      if (drawn === undefined || now === undefined) {
        return;
      }
      boxes.current = { cellOf: typedCellOf(board, drawn, now), control };
      const current = session.current;
      current?.input.update(placedAnew(current.kept.state));
    },
    [],
  );
}
