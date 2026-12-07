import type { Board } from '../shared/board';
import { boxOf, type GridBox, type Unit } from './grid';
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
  const painted = [
    ...board.nodes.filter((node) => node.type === 'group'),
    ...board.nodes.filter((node) => node.type !== 'group'),
  ];
  const top = painted.findLast((node) => holds(boxOf(node, unit), at));
  if (top?.type !== 'file' && top?.type !== 'link') {
    return undefined;
  }
  const sign = signCellOf(boxOf(top, unit));
  return sign?.column === at.column && sign.row === at.row
    ? top.type
    : undefined;
}
