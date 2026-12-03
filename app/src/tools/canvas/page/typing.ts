import { soughtCopy } from '../../../lib/shared/textMatches';
import type { PlainCaret } from '../../../components/editing/page/plainText';

export type Caret = PlainCaret;

export interface Span {
  readonly from: number;
  readonly to: number;
}

const spanOf = ({ anchor, head }: Caret): Span => ({
  from: Math.min(anchor, head),
  to: Math.max(anchor, head),
});

const within = (caret: Caret, at: number) =>
  Math.max(0, Math.min(caret.text.length, at));

function replaced(caret: Caret, { from, to }: Span, text: string): Caret {
  const at = from + text.length;
  return {
    text: caret.text.slice(0, from) + text + caret.text.slice(to),
    anchor: at,
    head: at,
  };
}

export const inserted = (caret: Caret, text: string): Caret =>
  replaced(caret, spanOf(caret), text);

export function movedTo(caret: Caret, head: number, selects: boolean): Caret {
  const at = within(caret, head);
  return { text: caret.text, anchor: selects ? caret.anchor : at, head: at };
}

export function selectedText(caret: Caret): string {
  const { from, to } = spanOf(caret);
  return caret.text.slice(from, to);
}

export function soughtOf(
  caret: Caret | undefined,
  marking: boolean,
): string | undefined {
  if (caret === undefined || !marking || caret.anchor === caret.head) {
    return undefined;
  }
  return soughtCopy(
    caret.text.slice(
      Math.min(caret.anchor, caret.head),
      Math.max(caret.anchor, caret.head),
    ),
  );
}
