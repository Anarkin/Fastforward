import { columnsOf } from '../../../lib/page/columns';
import type { TextWidths } from '../../../lib/page/textWidths';
import type { Board, BoardNode } from '../shared/board';
import { boxOf, type GridBox, type Unit } from './grid';
import { paintedOf } from './hits';
import { linesOf } from './nodeText';
import type { Cell } from './routes';
import { labelAreaOf, type TextArea } from './textBlocks';

export const nodeSigns = { file: '≡', link: '∞' } as const;

export type SignedKind = keyof typeof nodeSigns;

export const signCellOf = (box: GridBox): Cell | undefined =>
  box.columns >= 6 && box.rows >= 2
    ? { column: box.column + 3, row: box.row }
    : undefined;

const holds = (box: GridBox, { column, row }: Cell): boolean =>
  column >= box.column &&
  column < box.column + box.columns &&
  row >= box.row &&
  row < box.row + box.rows;

const onBorder = (box: GridBox, { column, row }: Cell): boolean =>
  row === box.row ||
  row === box.row + box.rows - 1 ||
  column === box.column ||
  column === box.column + box.columns - 1;

const covers = (node: BoardNode, unit: Unit, at: Cell): boolean => {
  const box = boxOf(node, unit);
  return holds(box, at) && (node.type !== 'group' || onBorder(box, at));
};

export function signAt(
  board: Board,
  unit: Unit,
  at: Cell,
): SignedKind | undefined {
  const top = paintedOf(board.nodes).findLast((node) =>
    holds(boxOf(node, unit), at),
  );
  if (top?.type !== 'file' && top?.type !== 'link') {
    return undefined;
  }
  const sign = signCellOf(boxOf(top, unit));
  return sign?.column === at.column && sign.row === at.row
    ? top.type
    : undefined;
}

export interface CutGroupLabel {
  readonly id: string;
  readonly label: string;
  readonly area: TextArea;
}

export function cutGroupLabelAt(
  board: Board,
  unit: Unit,
  widths: TextWidths,
  at: Cell,
  typingId?: string,
): CutGroupLabel | undefined {
  const top = paintedOf(board.nodes).findLast((node) => covers(node, unit, at));
  if (top?.type !== 'group' || top.id === typingId || top.label === undefined) {
    return undefined;
  }
  const area = labelAreaOf(boxOf(top, unit));
  if (
    area.room <= 0 ||
    at.row !== area.row ||
    at.column < area.column ||
    at.column >= area.column + area.room
  ) {
    return undefined;
  }
  const [line] = linesOf(top.label);
  if (
    line === undefined ||
    Math.ceil(columnsOf(line.text, widths)) <= area.room
  ) {
    return undefined;
  }
  return { id: top.id, label: line.text, area };
}
