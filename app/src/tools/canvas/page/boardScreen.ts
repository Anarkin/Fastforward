import { occurrencesOf } from '../../../components/cells/page/marks';
import type { SegmentsOf } from '../../../components/cells/page/cellPainting';
import { languageOf } from '../../../lib/page/languages';
import type { NodeFile } from '../shared/protocol';
import { isHexColor, isPresetColor } from '../shared/protocol';
import type { LineRanges } from '../../../components/syntax/page/engine';
import type { Board, BoardEdge, BoardNode } from '../shared/board';
import type { TextWidths } from '../../../lib/page/textWidths';
import { boxOf, type GridBox, type Unit } from './grid';
import {
  labelAreaOf,
  coloredSegments,
  edgeLabelAreaOf,
  linkSegments,
  paintLine,
  paintText,
  thumbOf,
  seeTexts,
  textAreaOf,
} from './textBlocks';
import { reversed, routeOf, type Cell, type Route } from './routes';
import { rowsOf } from './nodeText';
import { nodeSigns, signCellOf } from './nodeSigns';
import type { RowMarks } from './finds';
import {
  emptyScreen,
  Painter,
  wayBits,
  type Screen,
  type Way,
  outsideTop,
  outsideRight,
  outsideBottom,
  outsideLeft,
} from './screen';

export const lineKind = 'line';

export const labelKind = 'label';

export const markKind = 'mark';

export const linkKind = 'link';

const mark = '●';

const tinyNode = '□';

export function colorKind(color: string | undefined): string | undefined {
  if (color === undefined) {
    return undefined;
  }
  if (isPresetColor(color)) {
    return `color-${color}`;
  }
  return isHexColor(color) ? color.toLowerCase() : undefined;
}

export interface Drawn {
  readonly board: Board;
  readonly unit: Unit;
  readonly view: GridBox;
  readonly widths: TextWidths;
  readonly selected?: ReadonlySet<string>;
  readonly typing?: TypedNode | undefined;
  readonly marks?: readonly Cell[] | undefined;
  readonly colorsOf?: ColorsOf | undefined;
  readonly titles?: ReadonlyMap<string, string> | undefined;
  readonly files?: Readonly<Record<string, NodeFile>> | undefined;
  readonly scrolls?: ReadonlyMap<string, number> | undefined;
  readonly sought?: string | undefined;
  readonly findMarks?: ((id: string) => RowMarks | undefined) | undefined;
}

type NodeLooks = Pick<
  Drawn,
  'colorsOf' | 'titles' | 'files' | 'scrolls' | 'findMarks'
>;

export type ColorsOf = (
  id: string,
  text: string,
  language: string,
) => LineRanges | undefined;

export interface TypedNode {
  readonly id: string;
  readonly text: string;
  readonly anchor: number;
  readonly head: number;
  readonly assoc?: number | undefined;
  readonly scroll?: number | undefined;
  readonly scrollFree?: true | undefined;
}

const noneSelected: ReadonlySet<string> = new Set();

const wayOf = (from: Cell, to: Cell): Way | undefined => {
  if (to.column > from.column) {
    return 'right';
  }
  if (to.column < from.column) {
    return 'left';
  }
  if (to.row > from.row) {
    return 'down';
  }
  return to.row < from.row ? 'up' : undefined;
};

const bitOf = (from: Cell, to: Cell): number => {
  const way = wayOf(from, to);
  return way === undefined ? 0 : wayBits[way];
};

const onBorder = (box: GridBox, column: number, row: number): boolean =>
  row === box.row ||
  row === box.row + box.rows - 1 ||
  column === box.column ||
  column === box.column + box.columns - 1;

function seenOf(
  painter: Painter,
  box: GridBox,
): {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
} {
  const { screen } = painter;
  return {
    top: Math.max(box.row, screen.row),
    bottom: Math.min(box.row + box.rows, screen.row + screen.rows) - 1,
    left: Math.max(box.column, screen.column),
    right:
      Math.min(box.column + box.columns, screen.column + screen.columns) - 1,
  };
}

function border(
  painter: Painter,
  box: GridBox,
  kind: string | undefined,
): void {
  const right = box.column + box.columns - 1;
  const bottom = box.row + box.rows - 1;
  if (box.columns === 1 && box.rows === 1) {
    painter.glyph(box.column, box.row, tinyNode, 1, kind ?? lineKind);
    return;
  }
  const seen = seenOf(painter, box);
  for (let column = seen.left; column <= seen.right; column++) {
    const bits =
      (column > box.column ? wayBits.left : 0) |
      (column < right ? wayBits.right : 0);
    painter.line(column, box.row, bits, kind);
    painter.line(column, bottom, bits, kind);
  }
  for (let row = seen.top; row <= seen.bottom; row++) {
    const bits =
      (row > box.row ? wayBits.up : 0) | (row < bottom ? wayBits.down : 0);
    painter.line(box.column, row, bits, kind);
    painter.line(right, row, bits, kind);
  }
}

interface NodeText {
  readonly text: string;
  readonly segmentsOf?: SegmentsOf | undefined;
  readonly body?: NodeText | undefined;
}

function fileTextOf(
  node: Extract<BoardNode, { type: 'file' }>,
  { colorsOf, files }: NodeLooks,
): NodeText {
  const head = node.file + (node.subpath ?? '');
  const shown = files?.[node.file];
  if (shown?.text === undefined) {
    return { text: head, segmentsOf: linkSegments(0, linkKind) };
  }
  const language = languageOf(shown.path);
  const colors =
    language === undefined
      ? undefined
      : colorsOf?.(node.id, shown.text, language);
  return {
    text: head,
    segmentsOf: linkSegments(0, linkKind),
    body: {
      text: shown.text,
      segmentsOf: colors && coloredSegments(shown.text, colors),
    },
  };
}

function nodeTextOf(
  node: BoardNode,
  looks: NodeLooks,
  typed: string | undefined,
): NodeText {
  switch (node.type) {
    case 'text': {
      const text = typed ?? node.text;
      const colors = looks.colorsOf?.(node.id, text, 'markdown');
      return { text, segmentsOf: colors && coloredSegments(text, colors) };
    }
    case 'file':
      return typed === undefined
        ? fileTextOf(node, looks)
        : { text: typed, segmentsOf: linkSegments(0, linkKind) };
    case 'link': {
      if (typed !== undefined) {
        return { text: typed, segmentsOf: linkSegments(0, linkKind) };
      }
      const title = looks.titles?.get(node.url);
      return {
        text: node.url,
        segmentsOf: linkSegments(0, linkKind),
        body: title === undefined ? undefined : { text: title },
      };
    }
    case 'group':
      return { text: typed ?? node.label ?? '' };
    default:
      return node satisfies never;
  }
}

function paintNode(
  painter: Painter,
  node: BoardNode,
  box: GridBox,
  selected: boolean,
  widths: TextWidths,
  typing: TypedNode | undefined,
  looks: NodeLooks,
): void {
  const kind = colorKind(node.color);
  const right = box.column + box.columns - 1;
  const typed = typing?.id === node.id ? typing : undefined;
  if (node.type === 'group') {
    if (selected) {
      const seen = seenOf(painter, box);
      for (let row = seen.top; row <= seen.bottom; row++) {
        for (let column = seen.left; column <= seen.right; column++) {
          if (onBorder(box, column, row)) {
            painter.choose(column, row, true);
          }
        }
      }
    }
    border(painter, box, kind);
    const label = typed?.text ?? node.label;
    if (label !== undefined) {
      const area = labelAreaOf(box);
      paintLine(painter, {
        column: area.column,
        row: area.row,
        text: label,
        room: area.room,
        kind,
        widths,
        typed,
        marksOf: looks.findMarks?.(node.id),
      });
    }
    return;
  }
  const owner = painter.nextOwner();
  const { screen } = painter;
  const top = Math.max(box.row, screen.row);
  const bottom = Math.min(box.row + box.rows, screen.row + screen.rows);
  const left = Math.max(box.column, screen.column);
  const end = Math.min(right, screen.column + screen.columns - 1);
  for (let row = top; row < bottom; row++) {
    for (let column = left; column <= end; column++) {
      painter.clear(column, row);
      painter.cover(
        column,
        row,
        selected
          ? 0
          : (row === box.row ? outsideTop : 0) |
              (column === right ? outsideRight : 0) |
              (row === box.row + box.rows - 1 ? outsideBottom : 0) |
              (column === box.column ? outsideLeft : 0),
      );
      painter.claim(column, row, owner);
      painter.choose(column, row, selected && onBorder(box, column, row));
    }
  }
  border(painter, box, kind);
  const sign = signCellOf(box);
  if (sign !== undefined && (node.type === 'file' || node.type === 'link')) {
    painter.clear(sign.column - 1, sign.row);
    painter.clear(sign.column + 1, sign.row);
    painter.glyph(
      sign.column,
      sign.row,
      nodeSigns[node.type],
      1,
      kind ?? lineKind,
    );
  }
  const shownText = nodeTextOf(node, looks, typed?.text);
  const area = textAreaOf(box);
  const { body } = shownText;
  const marksOf = looks.findMarks?.(node.id);
  if (body === undefined) {
    const painted = paintText(painter, {
      owner,
      area,
      widths,
      typed,
      scroll: node.type === 'text' ? looks.scrolls?.get(node.id) : undefined,
      ...shownText,
      marksOf,
    });
    const thumb =
      painted === undefined
        ? undefined
        : thumbOf(area.rows, painted.total, painted.scroll);
    if (
      thumb !== undefined &&
      right >= screen.column &&
      right < screen.column + screen.columns
    ) {
      const thumbStart = Math.max(area.row + thumb.top, screen.row);
      const thumbEnd = Math.min(
        area.row + thumb.top + thumb.rows,
        screen.row + screen.rows,
      );
      for (let row = thumbStart; row < thumbEnd; row++) {
        painter.thicken(right, row);
      }
    }
    return;
  }
  const headRows = Math.min(
    area.rows,
    rowsOf(shownText.text, area.wrapAt, widths).length,
  );
  paintText(painter, {
    owner,
    area: { ...area, rows: headRows },
    widths,
    text: shownText.text,
    segmentsOf: shownText.segmentsOf,
    marksOf,
  });
  const divider = area.row + headRows;
  if (divider + 1 >= box.row + box.rows - 1) {
    paintText(painter, {
      owner,
      area: { ...area, row: divider, rows: area.rows - headRows },
      widths,
      ...body,
    });
    return;
  }
  if (divider >= screen.row && divider < screen.row + screen.rows) {
    for (let column = left; column <= end; column++) {
      const bits =
        (column > box.column ? wayBits.left : 0) |
        (column < right ? wayBits.right : 0);
      painter.line(column, divider, bits, kind);
    }
  }
  paintText(painter, {
    owner,
    area: { ...area, row: divider + 1, rows: area.rows - headRows - 1 },
    widths,
    ...body,
  });
}

interface Routed {
  readonly edge: BoardEdge;
  readonly route: Route;
  readonly from: GridBox;
  readonly to: GridBox;
}

function paintRouteCell(
  painter: Painter,
  column: number,
  row: number,
  bits: number,
  kind: string | undefined,
  id: string,
  selected: boolean,
): void {
  if (selected) {
    painter.unarrow(column, row);
  }
  painter.line(column, row, bits, kind);
  painter.edge(column, row, id);
  if (selected) {
    painter.choose(column, row, true);
  }
}

function paintRoute(
  painter: Painter,
  { edge, route }: Routed,
  selected: boolean,
): void {
  const kind = colorKind(edge.color);
  const { points } = route;
  const [first] = points;
  if (first === undefined) {
    return;
  }
  if (points.length === 1) {
    paintRouteCell(
      painter,
      first.column,
      first.row,
      0,
      kind,
      edge.id,
      selected,
    );
    return;
  }
  const { screen } = painter;
  const maxColumn = screen.column + screen.columns - 1;
  const maxRow = screen.row + screen.rows - 1;
  for (let at = 1; at < points.length; at++) {
    const from = points[at - 1];
    const to = points[at];
    if (from === undefined || to === undefined) {
      continue;
    }
    if (from.row === to.row) {
      if (from.row < screen.row || from.row > maxRow) {
        continue;
      }
      const left = Math.min(from.column, to.column);
      const right = Math.max(from.column, to.column);
      const start = Math.max(left, screen.column);
      const end = Math.min(right, maxColumn);
      for (let column = start; column <= end; column++) {
        const bits =
          (column > left ? wayBits.left : 0) |
          (column < right ? wayBits.right : 0);
        paintRouteCell(
          painter,
          column,
          from.row,
          bits,
          kind,
          edge.id,
          selected,
        );
      }
    } else if (from.column === to.column) {
      if (from.column < screen.column || from.column > maxColumn) {
        continue;
      }
      const top = Math.min(from.row, to.row);
      const bottom = Math.max(from.row, to.row);
      const start = Math.max(top, screen.row);
      const end = Math.min(bottom, maxRow);
      for (let row = start; row <= end; row++) {
        const bits =
          (row > top ? wayBits.up : 0) | (row < bottom ? wayBits.down : 0);
        paintRouteCell(
          painter,
          from.column,
          row,
          bits,
          kind,
          edge.id,
          selected,
        );
      }
    }
  }
}

const anchored = (cell: Cell, toward: Cell): Cell => ({
  column: cell.column + toward.column,
  row: cell.row + toward.row,
});

interface End {
  readonly stub: Cell;
  readonly inward: Cell;
  readonly arrow: boolean;
  readonly kind: string | undefined;
  readonly id: string;
}

function paintEnd(
  painter: Painter,
  { stub, inward, arrow, kind, id }: End,
): void {
  const joint = anchored(stub, inward);
  const way = wayOf(stub, joint);
  if (way === undefined) {
    return;
  }
  if (arrow) {
    painter.arrow(stub.column, stub.row, way, kind);
    painter.edge(stub.column, stub.row, id);
    return;
  }
  painter.line(stub.column, stub.row, wayBits[way], kind);
  painter.edge(stub.column, stub.row, id);
  if (painter.linesAt(joint.column, joint.row) !== 0) {
    painter.line(joint.column, joint.row, bitOf(joint, stub), kind);
  }
}

const inwardOf = (route: Route, end: 'from' | 'to'): Cell => {
  const side = end === 'from' ? route.fromSide : route.toSide;
  const outward = {
    top: { column: 0, row: -1 },
    right: { column: 1, row: 0 },
    bottom: { column: 0, row: 1 },
    left: { column: -1, row: 0 },
  }[side];
  return reversed(outward);
};

function paintEnds(
  painter: Painter,
  { edge, route }: Routed,
  selected: boolean,
): void {
  const shared = {
    kind: colorKind(edge.color),
    id: edge.id,
  };
  if (selected) {
    for (const end of ['from', 'to'] as const) {
      const stub = route[end];
      const joint = anchored(stub, inwardOf(route, end));
      painter.choose(stub.column, stub.row, true);
      painter.choose(joint.column, joint.row, true);
    }
  }
  paintEnd(painter, {
    ...shared,
    stub: route.from,
    inward: inwardOf(route, 'from'),
    arrow: edge.fromEnd === 'arrow',
  });
  paintEnd(painter, {
    ...shared,
    stub: route.to,
    inward: inwardOf(route, 'to'),
    arrow: (edge.toEnd ?? 'arrow') === 'arrow',
  });
}

function paintLabel(
  painter: Painter,
  { edge, route }: Routed,
  widths: TextWidths,
  typing: TypedNode | undefined,
  findMarks: Drawn['findMarks'],
  selected = false,
): void {
  const typed = typing?.id === edge.id ? typing : undefined;
  const label = typed?.text ?? edge.label ?? '';
  const area = edgeLabelAreaOf(route, label, widths);
  if (area === undefined || (typed === undefined && label === '')) {
    return;
  }
  paintLine(painter, {
    column: area.column,
    row: area.row,
    text: label,
    room: area.room,
    kind: labelKind,
    widths,
    typed,
    marksOf: findMarks?.(edge.id),
  });
  const { screen } = painter;
  if (area.row >= screen.row && area.row < screen.row + screen.rows) {
    const start = Math.max(area.column - 1, screen.column);
    const stop = Math.min(
      area.column + area.room,
      screen.column + screen.columns - 1,
    );
    for (let column = start; column <= stop; column++) {
      painter.edgeLabel(column, area.row, edge.id);
      if (selected) {
        painter.choose(column, area.row, true);
      }
    }
  }
}

const routeReach = 3;

const spanning = (one: GridBox, other: GridBox): GridBox => {
  const column = Math.min(one.column, other.column);
  const row = Math.min(one.row, other.row);
  return {
    column,
    row,
    columns:
      Math.max(one.column + one.columns, other.column + other.columns) - column,
    rows: Math.max(one.row + one.rows, other.row + other.rows) - row,
  };
};

export function screenOf({
  board,
  unit,
  view,
  widths,
  selected = noneSelected,
  typing,
  marks = [],
  colorsOf,
  titles,
  files,
  scrolls,
  sought,
  findMarks,
}: Drawn): Screen {
  const copiesIn = occurrencesOf(sought);
  const painter = new Painter(
    emptyScreen(view),
    sought === undefined || findMarks !== undefined
      ? undefined
      : (row) => copiesIn(row.row.text),
  );
  const boxes = new Map(
    board.nodes.map((node) => [node.id, boxOf(node, unit)]),
  );
  const inView = (box: GridBox, across = 0, down = 0) =>
    box.column - across < view.column + view.columns &&
    box.column + box.columns + across > view.column &&
    box.row - down < view.row + view.rows &&
    box.row + box.rows + down > view.row;
  const routed = board.edges.flatMap((edge): Routed[] => {
    const from = boxes.get(edge.fromNode);
    const to = boxes.get(edge.toNode);
    return from === undefined ||
      to === undefined ||
      !inView(
        spanning(from, to),
        routeReach + 2 * (edge.label?.length ?? 0),
        routeReach,
      )
      ? []
      : [
          {
            edge,
            from,
            to,
            route: routeOf(from, to, unit, edge.fromSide, edge.toSide),
          },
        ];
  });
  const paint = (node: BoardNode) => {
    const box = boxes.get(node.id);
    if (box !== undefined && inView(box)) {
      paintNode(painter, node, box, selected.has(node.id), widths, typing, {
        colorsOf,
        titles,
        files,
        scrolls,
        findMarks,
      });
    }
  };
  for (const node of board.nodes) {
    if (node.type === 'group') {
      paint(node);
    }
  }
  const chosenEdges = routed.filter((each) => selected.has(each.edge.id));
  const otherEdges = routed.filter((each) => !selected.has(each.edge.id));
  for (const each of otherEdges) {
    paintRoute(painter, each, false);
  }
  for (const node of board.nodes) {
    if (node.type !== 'group') {
      paint(node);
    }
  }
  for (const each of otherEdges) {
    paintEnds(painter, each, false);
    paintLabel(painter, each, widths, typing, findMarks);
  }
  for (const each of chosenEdges) {
    paintRoute(painter, each, true);
    paintEnds(painter, each, true);
    paintLabel(painter, each, widths, typing, findMarks, true);
  }
  for (const cell of marks) {
    const at = painter.indexOf(cell.column, cell.row);
    if (at !== undefined && painter.screen.arrows[at] === undefined) {
      const edge = painter.screen.edges[at];
      const edgeLabel = painter.screen.edgeLabels[at];
      painter.glyph(cell.column, cell.row, mark, 1, markKind);
      if (edge !== undefined) {
        painter.edge(cell.column, cell.row, edge);
      }
      if (edgeLabel !== undefined) {
        painter.edgeLabel(cell.column, cell.row, edgeLabel);
      }
    }
  }
  const { screen } = painter;
  screen.see = () => seeTexts(screen, widths);
  return screen;
}

export function boundsOf(board: Board, unit: Unit): GridBox | undefined {
  const boxes = board.nodes.map((node) => boxOf(node, unit));
  const [first] = boxes;
  if (first === undefined) {
    return undefined;
  }
  let left = first.column;
  let top = first.row;
  let right = first.column + first.columns;
  let bottom = first.row + first.rows;
  for (const box of boxes) {
    left = Math.min(left, box.column);
    top = Math.min(top, box.row);
    right = Math.max(right, box.column + box.columns);
    bottom = Math.max(bottom, box.row + box.rows);
  }
  return { column: left, row: top, columns: right - left, rows: bottom - top };
}
