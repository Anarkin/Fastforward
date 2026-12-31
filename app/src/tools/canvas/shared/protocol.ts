import type { Sentence } from '../../../lib/shared/sentences';
import { maxLookedPathLength } from '../../../lib/shared/partLooks';
import {
  count,
  decoderSchema,
  filtered,
  flag,
  kinded,
  list,
  oneOf,
  optional,
  record,
  tagged,
  text,
  typed,
  type Decoded,
  type Infer,
  type Schema,
} from '../../../lib/shared/schema';
import {
  edgeEnds,
  farthestPlace,
  mostBoardId,
  nodeSides,
  whichEnds,
  type Board,
} from './board';

export const viewVersion = 1;

export const mostBoardItems = 100_000;

const longestBoardText = 50_000_000;

export const longestBoardUrl = 8192;

const singleLine = (value: string): boolean => !/[\0\r\n]/.test(value);

const dropPathSchema = filtered(
  text({ max: maxLookedPathLength }),
  (value) => value.length > 0 && singleLine(value),
);

export const boardIdSchema = filtered(
  text({ max: mostBoardId }),
  (value) => value.length > 0,
);

const placeSchema = count({
  min: -farthestPlace,
  max: farthestPlace,
  integer: true,
});

const sizeSchema = count({
  min: 1,
  max: farthestPlace,
  integer: true,
});

export const placedBoxSchema = record({
  x: placeSchema,
  y: placeSchema,
  width: sizeSchema,
  height: sizeSchema,
});

export type PlacedBox = Infer<typeof placedBoxSchema>;

const nodeBoxSchema = record({
  id: boardIdSchema,
  x: placeSchema,
  y: placeSchema,
  width: sizeSchema,
  height: sizeSchema,
});

export type NodeBox = Infer<typeof nodeBoxSchema>;

export interface CanvasDrop {
  readonly tab: string;
  readonly box: PlacedBox;
}

const addedKinds = ['text', 'group'] as const;

const nodeOrders = ['front', 'back'] as const;

export type NodeOrder = (typeof nodeOrders)[number];

const hexColor = /^#(?:[\da-f]{3}|[\da-f]{6})$/i;

export const isHexColor = (color: string): boolean => hexColor.test(color);

export const isPresetColor = (color: string): boolean => /^[1-6]$/.test(color);

const isBoardColor = (color: string): boolean =>
  isPresetColor(color) || isHexColor(color);

const sixDigitColor = (color: string): string =>
  isHexColor(color) && color.length === 4
    ? `#${color.slice(1).replaceAll(/./g, (digit) => digit.repeat(2))}`
    : color;

const idsSchema = list(boardIdSchema, { max: mostBoardItems, whole: true });

const normalizedTextSchema: Schema<string> = {
  decode: (value) =>
    typeof value === 'string' && value.length <= longestBoardText
      ? value.replaceAll(/\r\n?/g, '\n')
      : undefined,
  encode: (value) => (value.length <= longestBoardText ? value : undefined),
};

const normalizedColorSchema: Schema<string> = {
  decode: (value) =>
    typeof value === 'string' && isBoardColor(value)
      ? sixDigitColor(value)
      : undefined,
  encode: (value) => (isBoardColor(value) ? sixDigitColor(value) : undefined),
};

const addedNodeSchema = record({
  type: oneOf(addedKinds),
  x: placeSchema,
  y: placeSchema,
  width: sizeSchema,
  height: sizeSchema,
});

const sideSchema = oneOf(nodeSides);
const endSchema = oneOf(edgeEnds);

export const boardEditDecoder = tagged(
  'kind',
  kinded('place', {
    boxes: list(nodeBoxSchema, { max: mostBoardItems, whole: true }),
  }),
  kinded('add', { node: addedNodeSchema }),
  kinded('delete', { nodes: idsSchema, edges: idsSchema }),
  kinded('connect', {
    fromNode: boardIdSchema,
    fromSide: sideSchema,
    toNode: boardIdSchema,
    toSide: sideSchema,
  }),
  kinded('link', {
    url: filtered(text({ max: longestBoardUrl }), singleLine),
    box: placedBoxSchema,
  }),
  kinded('reroute', {
    edge: boardIdSchema,
    end: oneOf(whichEnds),
    node: boardIdSchema,
    side: sideSchema,
  }),
  kinded('ends', {
    edges: idsSchema,
    fromEnd: endSchema,
    toEnd: endSchema,
  }),
  kinded('text', {
    id: boardIdSchema,
    text: normalizedTextSchema,
    session: count({ integer: true }),
  }),
  kinded('color', {
    nodes: idsSchema,
    edges: idsSchema,
    color: optional(normalizedColorSchema),
  }),
  kinded('order', {
    nodes: idsSchema,
    to: oneOf(nodeOrders),
  }),
);

export type BoardEdit = Decoded<typeof boardEditDecoder>;

export const canvasToHostDecoder = tagged(
  'type',
  typed('placeFiles', {
    tab: text(),
    files: list(dropPathSchema, { max: mostBoardItems, whole: true }),
    box: placedBoxSchema,
  }),
  typed('edit', { tab: text(), edit: decoderSchema(boardEditDecoder) }),
  typed('undo', { tab: text() }),
  typed('redo', { tab: text() }),
  typed('save', { tab: text(), overwriteChanged: optional(flag()) }),
  typed('reload', { tab: text() }),
  typed('showGrid', { shown: flag() }),
);

export type CanvasToHost = Decoded<typeof canvasToHostDecoder>;

export interface NodeFile {
  readonly path: string;
  readonly text?: string;
}

export type CanvasToWebview =
  | { readonly type: 'show'; readonly tab: string; readonly file: string }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | {
      readonly type: 'board';
      readonly tab: string;
      readonly file: string;
      readonly board: Board;
      readonly changed?: true;
      readonly newFile?: true;
      readonly made?: string;
      readonly reloaded?: true;
      readonly rejectedText?: {
        readonly id: string;
        readonly session: number;
      };
    }
  | {
      readonly type: 'board';
      readonly tab: string;
      readonly file: string;
      readonly error: Sentence;
    }
  | {
      readonly type: 'files';
      readonly tab: string;
      readonly files: Readonly<Record<string, NodeFile>>;
    }
  | {
      readonly type: 'titles';
      readonly titles: Readonly<Record<string, string>>;
    }
  | { readonly type: 'askChangedOnDisk'; readonly tab: string }
  | { readonly type: 'settings'; readonly showGrid: boolean };
