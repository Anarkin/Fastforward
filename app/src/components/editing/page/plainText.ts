import {
  EditorSelection,
  EditorState,
  type Extension,
  type SelectionRange,
  type Transaction,
} from '@codemirror/state';

export interface PlainCaret {
  readonly text: string;
  readonly anchor: number;
  readonly head: number;
  readonly goalColumn?: number | undefined;
  readonly assoc?: number | undefined;
}

const lineBreaks = /\r\n|\r|\n/g;

export function lineStartsOf(text: string): number[] {
  const starts = [0];
  for (const found of text.matchAll(lineBreaks)) {
    starts.push(found.index + found[0].length);
  }
  return starts;
}

export function safePlainOffset(text: string, offset: number): number {
  const clamped = Math.max(0, Math.min(text.length, offset));
  return clamped > 0 && text[clamped - 1] === '\r' && text[clamped] === '\n'
    ? clamped - 1
    : clamped;
}

export const offsetIn = (
  state: EditorState,
  starts: readonly number[],
  at: number,
): number => {
  const line = state.doc.lineAt(at);
  return (starts[line.number - 1] ?? 0) + (at - line.from);
};

export function positionIn(
  state: EditorState,
  starts: readonly number[],
  offset: number,
): number {
  const clamped = Math.max(0, offset);
  let number = starts.length;
  while (number > 1 && (starts[number - 1] ?? 0) > clamped) {
    number--;
  }
  const line = state.doc.line(number);
  return line.from + Math.min(line.length, clamped - (starts[number - 1] ?? 0));
}

const keptOf = ({ goalColumn, assoc }: SelectionRange) => ({
  ...(goalColumn !== undefined && { goalColumn }),
  ...(assoc !== 0 && { assoc }),
});

export function plainStateOf(
  caret: PlainCaret,
  extensions?: Extension,
): { readonly state: EditorState; readonly starts: readonly number[] } {
  const starts = lineStartsOf(caret.text);
  const plain = EditorState.create({
    doc: caret.text,
    ...(extensions !== undefined && { extensions }),
  });
  const at = (offset: number) => positionIn(plain, starts, offset);
  const state = plain.update({
    selection: EditorSelection.create([
      EditorSelection.range(
        at(caret.anchor),
        at(caret.head),
        caret.goalColumn,
        undefined,
        caret.assoc,
      ),
    ]),
  }).state;
  return { state, starts };
}

export function plainCaretOf(
  text: string,
  starts: readonly number[],
  state: EditorState,
): PlainCaret {
  const { main } = state.selection;
  return {
    text,
    anchor: offsetIn(state, starts, main.anchor),
    head: offsetIn(state, starts, main.head),
    ...keptOf(main),
  };
}

function appendWithoutFusingBreak(text: string, chunk: string): string {
  if (chunk.length === 0) {
    return text;
  }
  return text.endsWith('\r') && chunk.startsWith('\n')
    ? `${text.slice(0, -1)}\n${chunk}`
    : text + chunk;
}

export function plainApplied(
  baseText: string,
  starts: readonly number[],
  transaction: Transaction,
): PlainCaret {
  if (!transaction.docChanged) {
    const { main } = transaction.state.selection;
    return {
      text: baseText,
      anchor: offsetIn(transaction.startState, starts, main.anchor),
      head: offsetIn(transaction.startState, starts, main.head),
      ...keptOf(main),
    };
  }
  let text = '';
  let kept = 0;
  transaction.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    text = appendWithoutFusingBreak(
      text,
      baseText.slice(kept, offsetIn(transaction.startState, starts, fromA)),
    );
    text = appendWithoutFusingBreak(text, inserted.toString());
    kept = offsetIn(transaction.startState, starts, toA);
  });
  text = appendWithoutFusingBreak(text, baseText.slice(kept));
  const after = lineStartsOf(text);
  const { main } = transaction.state.selection;
  return {
    text,
    anchor: offsetIn(transaction.state, after, main.anchor),
    head: offsetIn(transaction.state, after, main.head),
    ...keptOf(main),
  };
}

export function plainNormalized(caret: PlainCaret): PlainCaret {
  if (!caret.text.includes('\r')) {
    return {
      ...caret,
      anchor: safePlainOffset(caret.text, caret.anchor),
      head: safePlainOffset(caret.text, caret.head),
    };
  }
  const { state } = plainStateOf(caret);
  const { main } = state.selection;
  return {
    text: state.doc.toString(),
    anchor: main.anchor,
    head: main.head,
    ...keptOf(main),
  };
}

export function editedPlainly(
  caret: PlainCaret,
  edit: (state: EditorState) => Transaction | EditorSelection | undefined,
  extensions?: Extension,
): PlainCaret {
  const { state, starts } = plainStateOf(caret, extensions);
  const done = edit(state);
  if (done === undefined) {
    return caret;
  }
  if (done instanceof EditorSelection) {
    return {
      text: caret.text,
      anchor: offsetIn(state, starts, done.main.anchor),
      head: offsetIn(state, starts, done.main.head),
      ...keptOf(done.main),
    };
  }
  return plainApplied(caret.text, starts, done);
}
