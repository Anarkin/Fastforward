import type { TextWidths } from '../../../lib/page/textWidths';
import type { Board } from '../shared/board';
import { boxOf, type Unit } from './grid';
import type { Cell } from './routes';
import type { Typing } from './state';
import { typedLayout } from './typedLayout';
import { rowsOf } from './nodeText';
import { textAreaOf } from './textBlocks';

export interface TypedRows {
  readonly shown: number;
  readonly total: number;
}

export function wheeledScroll(
  scroll: number,
  { shown, total }: TypedRows,
  by: number,
  rest: number,
): { readonly scroll: number; readonly rest: number } | undefined {
  const most = total - shown;
  if (shown <= 0 || most <= 0 || by === 0) {
    return undefined;
  }
  const page = Math.max(1, shown - 1);
  const wanted = rest + Math.max(-page, Math.min(page, by));
  const whole = Math.trunc(wanted);
  const next = Math.max(0, Math.min(most, scroll + whole));
  return { scroll: next, rest: next === scroll + whole ? wanted - whole : 0 };
}

const inside = (
  box: { column: number; row: number; columns: number; rows: number },
  at: Cell,
) =>
  at.column >= box.column &&
  at.column < box.column + box.columns &&
  at.row >= box.row &&
  at.row < box.row + box.rows;

export function boxWheeled(
  board: Board,
  typing: Typing | undefined,
  scrolls: ReadonlyMap<string, number>,
  known: { readonly unit: Unit; readonly widths: TextWidths },
  wheel: { readonly at: Cell; readonly by: number; readonly rest: number },
):
  | {
      readonly id: string;
      readonly typed: boolean;
      readonly scroll: number;
      readonly rest: number;
    }
  | undefined {
  const node = board.nodes.findLast(
    (each) =>
      each.type !== 'group' && inside(boxOf(each, known.unit), wheel.at),
  );
  if (node?.type !== 'text') {
    return undefined;
  }
  const typed = typing?.id === node.id;
  const area = textAreaOf(boxOf(node, known.unit));
  if (area.room <= 0 || area.rows <= 0) {
    return undefined;
  }
  const layout = typed
    ? typedLayout(board, known.unit, known.widths, typing)
    : undefined;
  const total =
    layout?.rows.length ?? rowsOf(node.text, area.wrapAt, known.widths).length;
  const scroll = layout?.scroll ?? scrolls.get(node.id) ?? 0;
  const done = wheeledScroll(
    Math.min(scroll, Math.max(0, total - area.rows)),
    { shown: area.rows, total },
    wheel.by,
    wheel.rest,
  );
  return done === undefined ? undefined : { id: node.id, typed, ...done };
}
