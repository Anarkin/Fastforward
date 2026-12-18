import { withoutMark } from '../../../components/encodings/shared/byteOrderMarks';
import { isObject, type JsonObject } from '../../../lib/main/json';
import {
  backgroundStyles,
  edgeEnds,
  farthestPlace,
  mostBoardId,
  nodeSides,
  type Board,
  type BoardEdge,
  type BoardNode,
} from '../shared/board';

export type BoardRead =
  | { readonly kind: 'board'; readonly board: Board; readonly skipped: number }
  | { readonly kind: 'notJson' }
  | { readonly kind: 'notBoard' };

const emptyBoard: Board = { nodes: [], edges: [] };

function parsed(text: string): { readonly value: unknown } | undefined {
  try {
    return { value: JSON.parse(text) };
  } catch {
    return undefined;
  }
}

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

const isPlace = (value: unknown): value is number =>
  isNumber(value) && Math.abs(value) <= farthestPlace;

const isSize = (value: unknown): value is number =>
  isNumber(value) && value >= 0 && value <= farthestPlace;

function oneOf<const T extends string>(
  choices: readonly T[],
  value: unknown,
): T | undefined {
  return choices.find((choice) => choice === value);
}

const isBoardId = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= mostBoardId;

function placedOf(value: JsonObject) {
  const { id, x, y, width, height, color } = value;
  return isBoardId(id) &&
    isPlace(x) &&
    isPlace(y) &&
    isSize(width) &&
    isSize(height)
    ? { id, x, y, width, height, ...(typeof color === 'string' && { color }) }
    : undefined;
}

function nodeOf(value: unknown): BoardNode | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const placed = placedOf(value);
  if (placed === undefined) {
    return undefined;
  }
  const { text, file, subpath, url, label, background } = value;
  switch (value.type) {
    case 'text':
      return typeof text === 'string'
        ? { ...placed, type: 'text', text }
        : undefined;
    case 'file':
      return typeof file === 'string'
        ? {
            ...placed,
            type: 'file',
            file,
            ...(typeof subpath === 'string' && { subpath }),
          }
        : undefined;
    case 'link':
      return typeof url === 'string'
        ? { ...placed, type: 'link', url }
        : undefined;
    case 'group': {
      const backgroundStyle = oneOf(backgroundStyles, value.backgroundStyle);
      return {
        ...placed,
        type: 'group',
        ...(typeof label === 'string' && { label }),
        ...(typeof background === 'string' && { background }),
        ...(backgroundStyle !== undefined && { backgroundStyle }),
      };
    }
    default:
      return undefined;
  }
}

function edgeOf(
  value: unknown,
  nodes: { readonly has: (id: string) => boolean },
): BoardEdge | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const { id, fromNode, toNode, color, label } = value;
  if (
    !isBoardId(id) ||
    typeof fromNode !== 'string' ||
    typeof toNode !== 'string' ||
    !nodes.has(fromNode) ||
    !nodes.has(toNode)
  ) {
    return undefined;
  }
  const fromSide = oneOf(nodeSides, value.fromSide);
  const toSide = oneOf(nodeSides, value.toSide);
  const fromEnd = oneOf(edgeEnds, value.fromEnd);
  const toEnd = oneOf(edgeEnds, value.toEnd);
  return {
    id,
    fromNode,
    toNode,
    ...(fromSide !== undefined && { fromSide }),
    ...(fromEnd !== undefined && { fromEnd }),
    ...(toSide !== undefined && { toSide }),
    ...(toEnd !== undefined && { toEnd }),
    ...(typeof color === 'string' && { color }),
    ...(typeof label === 'string' && { label }),
  };
}

function listOf(value: unknown): readonly unknown[] | undefined {
  if (value === undefined) {
    return [];
  }
  return Array.isArray(value) ? value : undefined;
}

interface IndexedBoard {
  readonly nodes: BoardNode[];
  readonly edges: BoardEdge[];
  readonly rawNodes: Map<string, JsonObject>;
  readonly rawEdges: Map<string, JsonObject>;
  readonly skipped: number;
}

function indexBoard(value: unknown): IndexedBoard | undefined {
  if (!isObject(value)) {
    return undefined;
  }
  const listedNodes = listOf(value.nodes);
  const listedEdges = listOf(value.edges);
  if (listedNodes === undefined || listedEdges === undefined) {
    return undefined;
  }
  const nodes: BoardNode[] = [];
  const rawNodes = new Map<string, JsonObject>();
  for (const raw of listedNodes) {
    const parsedNode = nodeOf(raw);
    if (
      parsedNode !== undefined &&
      isObject(raw) &&
      !rawNodes.has(parsedNode.id)
    ) {
      nodes.push(parsedNode);
      rawNodes.set(parsedNode.id, raw);
    }
  }
  const edges: BoardEdge[] = [];
  const rawEdges = new Map<string, JsonObject>();
  for (const raw of listedEdges) {
    const parsedEdge = edgeOf(raw, rawNodes);
    if (
      parsedEdge !== undefined &&
      isObject(raw) &&
      !rawNodes.has(parsedEdge.id) &&
      !rawEdges.has(parsedEdge.id)
    ) {
      edges.push(parsedEdge);
      rawEdges.set(parsedEdge.id, raw);
    }
  }
  return {
    nodes,
    edges,
    rawNodes,
    rawEdges,
    skipped:
      listedNodes.length + listedEdges.length - nodes.length - edges.length,
  };
}

export function boardIndexFrom(value: unknown): {
  readonly nodes: ReadonlyMap<string, JsonObject>;
  readonly edges: ReadonlyMap<string, JsonObject>;
} {
  const indexed = indexBoard(value);
  return indexed === undefined
    ? { nodes: new Map(), edges: new Map() }
    : { nodes: indexed.rawNodes, edges: indexed.rawEdges };
}

export function boardOf(text: string): BoardRead {
  const json = withoutMark(text);
  if (json.trim() === '') {
    return { kind: 'board', board: emptyBoard, skipped: 0 };
  }
  const read = parsed(json);
  return read === undefined ? { kind: 'notJson' } : boardFrom(read.value);
}

export function boardFrom(value: unknown): BoardRead {
  const indexed = indexBoard(value);
  return indexed === undefined
    ? { kind: 'notBoard' }
    : {
        kind: 'board',
        board: { nodes: indexed.nodes, edges: indexed.edges },
        skipped: indexed.skipped,
      };
}
