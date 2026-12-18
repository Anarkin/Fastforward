import {
  farthestPlace,
  type Board,
  type BoardEdge,
  type BoardNode,
  type NodeSide,
  type WhichEnd,
} from '../shared/board';
import type { NodeBox, PlacedBox } from '../shared/protocol';
import { boxOf, type GridBox, type Unit } from './grid';
import { leastHandled, type Sides } from './hits';
import type { Cell } from './routes';

export interface Wire {
  readonly fromNode: string;
  readonly fromSide: NodeSide;
  readonly to:
    { readonly node: string; readonly side: NodeSide } | { readonly at: Cell };
}

export interface Rerouted {
  readonly id: string;
  readonly end: WhichEnd;
  readonly to: Wire['to'];
}

const leastColumns = leastHandled;

const leastRows = leastHandled;

export const placedSizes = {
  text: { columns: 30, rows: 5 },
  group: { columns: 40, rows: 12 },
} as const;

export const droppedSize = { columns: 30, rows: 8 } as const;

export const ghostId = '';

export function movedBy(box: GridBox, columns: number, rows: number): GridBox {
  return { ...box, column: box.column + columns, row: box.row + rows };
}

function edgeMoved(
  start: number,
  size: number,
  by: number,
  least: number,
  fromStart: boolean,
): { readonly start: number; readonly size: number } {
  if (fromStart) {
    const moved = Math.min(by, size - least);
    return { start: start + moved, size: size - moved };
  }
  return { start, size: Math.max(least, size + by) };
}

export function resizedBy(
  box: GridBox,
  sides: Sides,
  columns: number,
  rows: number,
): GridBox {
  const across =
    sides.left || sides.right
      ? edgeMoved(box.column, box.columns, columns, leastColumns, sides.left)
      : { start: box.column, size: box.columns };
  const down =
    sides.top || sides.bottom
      ? edgeMoved(box.row, box.rows, rows, leastRows, sides.top)
      : { start: box.row, size: box.rows };
  return {
    column: across.start,
    columns: across.size,
    row: down.start,
    rows: down.size,
  };
}

const clampPlace = (value: number) =>
  Math.max(-farthestPlace, Math.min(farthestPlace, Math.round(value)));

const clampSize = (value: number) =>
  Math.max(1, Math.min(farthestPlace, Math.round(value)));

export function fileBox(id: string, box: GridBox, unit: Unit): NodeBox {
  return {
    id,
    x: Math.round(box.column * unit.width),
    y: Math.round(box.row * unit.height),
    width: Math.round(box.columns * unit.width),
    height: Math.round(box.rows * unit.height),
  };
}

export function placedBox(box: GridBox, unit: Unit): PlacedBox {
  return {
    x: clampPlace(box.column * unit.width),
    y: clampPlace(box.row * unit.height),
    width: clampSize(box.columns * unit.width),
    height: clampSize(box.rows * unit.height),
  };
}

function rerouted(edge: BoardEdge, { id, end, to }: Rerouted): BoardEdge {
  if (edge.id !== id) {
    return edge;
  }
  const { fromSide, toSide, ...rest } = edge;
  const node = 'node' in to ? to.node : ghostId;
  const side = 'node' in to ? to.side : undefined;
  return end === 'from'
    ? {
        ...rest,
        fromNode: node,
        ...(side !== undefined && { fromSide: side }),
        ...(toSide !== undefined && { toSide }),
      }
    : {
        ...rest,
        ...(fromSide !== undefined && { fromSide }),
        toNode: node,
        ...(side !== undefined && { toSide: side }),
      };
}

export function previewed(
  board: Board,
  unit: Unit,
  boxes: ReadonlyMap<string, GridBox>,
  ghost?: { readonly type: 'text' | 'group'; readonly box: GridBox },
  link?: Wire | Rerouted,
): Board {
  const nodes = board.nodes.map((node): BoardNode => {
    const box = boxes.get(node.id);
    return box === undefined
      ? node
      : { ...node, ...fileBox(node.id, box, unit) };
  });
  if (ghost !== undefined) {
    const placed = fileBox(ghostId, ghost.box, unit);
    nodes.push(
      ghost.type === 'group'
        ? { ...placed, type: 'group' }
        : { ...placed, type: 'text', text: '' },
    );
  }
  if (link === undefined) {
    return { nodes, edges: board.edges };
  }
  const { to } = link;
  if ('at' in to) {
    nodes.push({
      ...fileBox(ghostId, { ...to.at, columns: 1, rows: 1 }, unit),
      type: 'text',
      text: '',
    });
  }
  if ('end' in link) {
    return { nodes, edges: board.edges.map((edge) => rerouted(edge, link)) };
  }
  const { fromNode, fromSide } = link;
  const edge: BoardEdge =
    'node' in to
      ? { id: ghostId, fromNode, fromSide, toNode: to.node, toSide: to.side }
      : { id: ghostId, fromNode, fromSide, toNode: ghostId };
  return { nodes, edges: [...board.edges, edge] };
}

export function boxesOf(
  board: Board,
  unit: Unit,
  ids: ReadonlySet<string>,
): Map<string, GridBox> {
  return new Map(
    board.nodes.flatMap((node): [string, GridBox][] =>
      ids.has(node.id) ? [[node.id, boxOf(node, unit)]] : [],
    ),
  );
}
