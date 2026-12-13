import type { Board } from '../shared/board';
import { boxOf, type GridBox, type Unit } from './grid';
import { paintedOf } from './hits';
import type { Cell } from './routes';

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
