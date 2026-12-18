import type { ScreenRow } from '../../../components/cells/page/lines';
import type { FindMark } from '../../../components/cells/page/marks';
import type { Search } from '../../../lib/shared/searchOptions';
import {
  matchesIn,
  maxMatches,
  validSearch,
} from '../../../lib/shared/textMatches';
import type { Board } from '../shared/board';
import { boxOf, type GridBox, type Unit } from './grid';
import { linesOf } from './nodeText';
import { middleCellOf, routeOf } from './routes';
import { typedTextOf, typesOneLine } from './typedTexts';

export interface CanvasMatch {
  readonly id: string;
  readonly start: number;
  readonly end: number;
}

export interface BoardFound {
  readonly matches: readonly CanvasMatch[];
  readonly capped: boolean;
}

export interface TypedText {
  readonly id: string;
  readonly text: string;
}

export type RowMarks = (row: ScreenRow) => readonly FindMark[];

export const nothingFound: BoardFound = { matches: [], capped: false };

interface Owner {
  readonly id: string;
  readonly x: number;
  readonly y: number;
}

function ownersOf(board: Board): Owner[] {
  const centers = new Map(
    board.nodes.map((node) => [
      node.id,
      { x: node.x + node.width / 2, y: node.y + node.height / 2 },
    ]),
  );
  const edges = board.edges.flatMap((edge): Owner[] => {
    const from = centers.get(edge.fromNode);
    const to = centers.get(edge.toNode);
    return from === undefined || to === undefined
      ? []
      : [{ id: edge.id, x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }];
  });
  return [
    ...board.nodes.map(({ id, x, y }) => ({ id, x, y })),
    ...edges,
  ].toSorted((one, other) => one.y - other.y || one.x - other.x);
}

export function foundOnBoard(
  board: Board,
  { query, options }: Search,
  typed?: TypedText,
): BoardFound {
  if (query === '' || !validSearch(query, options)) {
    return nothingFound;
  }
  const matches: CanvasMatch[] = [];
  for (const { id } of ownersOf(board)) {
    const text = typed?.id === id ? typed.text : typedTextOf(board, id);
    const allLines = linesOf(text ?? '');
    const lines = typesOneLine(board, id) ? allLines.slice(0, 1) : allLines;
    for (const line of lines) {
      for (const { start, end } of matchesIn(
        line.text,
        query,
        options,
        maxMatches + 1 - matches.length,
      )) {
        matches.push({ id, start: line.start + start, end: line.start + end });
      }
      if (matches.length > maxMatches) {
        return { matches: matches.slice(0, maxMatches), capped: true };
      }
    }
  }
  return { matches, capped: false };
}

export function findMarksOf(
  { matches }: BoardFound,
  current: number,
): (id: string) => RowMarks | undefined {
  const byOwner = new Map<string, FindMark[]>();
  for (const [index, { id, start, end }] of matches.entries()) {
    const marks = byOwner.get(id) ?? [];
    marks.push({ start, end, current: index === current });
    byOwner.set(id, marks);
  }
  const rowMarks = new Map<string, RowMarks>();
  return (id) => {
    const marks = byOwner.get(id);
    if (marks === undefined) {
      return undefined;
    }
    let made = rowMarks.get(id);
    if (made === undefined) {
      made = ({ row: line }) =>
        marks.flatMap((mark) =>
          mark.start >= line.start && mark.start < line.start + line.text.length
            ? [
                {
                  start: mark.start - line.start,
                  end: mark.end - line.start,
                  current: mark.current,
                },
              ]
            : [],
        );
      rowMarks.set(id, made);
    }
    return made;
  };
}

function ownerBoxesOf(board: Board, unit: Unit): Map<string, GridBox> {
  const boxes = new Map(
    board.nodes.map((node) => [node.id, boxOf(node, unit)]),
  );
  for (const edge of board.edges) {
    const from = boxes.get(edge.fromNode);
    const to = boxes.get(edge.toNode);
    if (from !== undefined && to !== undefined) {
      const middle = middleCellOf(
        routeOf(from, to, unit, edge.fromSide, edge.toSide),
      );
      if (middle !== undefined) {
        boxes.set(edge.id, { ...middle, columns: 1, rows: 1 });
      }
    }
  }
  return boxes;
}

const meets = (box: GridBox, view: GridBox): boolean =>
  box.column < view.column + view.columns &&
  box.column + box.columns > view.column &&
  box.row < view.row + view.rows &&
  box.row + box.rows > view.row;

export function nearestFound(
  board: Board,
  unit: Unit,
  matches: readonly CanvasMatch[],
  view: GridBox,
): number {
  const boxes = ownerBoxesOf(board, unit);
  const boxOfMatch = (match: CanvasMatch) => boxes.get(match.id);
  const inSight = matches.findIndex((match) => {
    const box = boxOfMatch(match);
    return box !== undefined && meets(box, view);
  });
  if (inSight !== -1) {
    return inSight;
  }
  const below = matches.findIndex(
    (match) => (boxOfMatch(match)?.row ?? -Infinity) >= view.row,
  );
  return Math.max(0, below);
}
