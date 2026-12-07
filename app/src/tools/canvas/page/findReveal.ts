import { columnIn } from '../../../components/cells/page/textPlaces';
import type { TextWidths } from '../../../lib/page/textWidths';
import type { Board } from '../shared/board';
import type { CanvasMatch } from './finds';
import { boxOf, type GridBox, type Unit } from './grid';
import { linesOf, placeOf, rowsOf } from './nodeText';
import type { Origin } from './pan';
import { routeOf } from './routes';
import {
  edgeLabelAreaOf,
  labelAreaOf,
  scrollOf,
  textAreaOf,
  type TextArea,
} from './textBlocks';

export interface MatchSpot {
  readonly box: GridBox;
  readonly around: GridBox;
  readonly scroll: number | undefined;
}

export interface TypedScroll {
  readonly id: string;
  readonly text: string;
  readonly scroll?: number | undefined;
}

const marginColumns = 5;

const marginRows = 2;

function spotIn(
  around: GridBox,
  area: TextArea,
  text: string,
  match: CanvasMatch,
  widths: TextWidths,
  kept: number | undefined,
): MatchSpot | undefined {
  const rows = rowsOf(text, area.wrapAt, widths);
  const place = placeOf(rows, match.start, widths);
  const row = place === undefined ? undefined : rows[place.row];
  if (place === undefined || row === undefined) {
    return undefined;
  }
  const end = columnIn(
    widths,
    row.row.text,
    row,
    Math.min(match.end - row.row.start, row.to),
  );
  const scroll =
    kept === undefined ? 0 : scrollOf(place, area, rows.length, kept);
  return {
    box: {
      column: area.column + place.column,
      row: area.row + place.row - scroll,
      columns: Math.max(1, Math.ceil(end) - place.column),
      rows: 1,
    },
    around,
    scroll: kept === undefined ? undefined : scroll,
  };
}

export function spotOf(
  board: Board,
  unit: Unit,
  widths: TextWidths,
  match: CanvasMatch,
  scrolls: ReadonlyMap<string, number>,
  typing?: TypedScroll,
): MatchSpot | undefined {
  const typed = typing?.id === match.id ? typing : undefined;
  const node = board.nodes.find((each) => each.id === match.id);
  if (node?.type === 'group') {
    const [line] = linesOf(typed?.text ?? node.label ?? '');
    return line === undefined
      ? undefined
      : spotIn(
          boxOf(node, unit),
          labelAreaOf(boxOf(node, unit)),
          line.text,
          match,
          widths,
          undefined,
        );
  }
  if (node !== undefined) {
    const text =
      typed?.text ??
      (node.type === 'text'
        ? node.text
        : node.type === 'file'
          ? node.file + (node.subpath ?? '')
          : node.url);
    const kept =
      typed !== undefined
        ? (typed.scroll ?? 0)
        : node.type === 'text'
          ? (scrolls.get(node.id) ?? 0)
          : undefined;
    const box = boxOf(node, unit);
    return spotIn(box, textAreaOf(box), text, match, widths, kept);
  }
  const edge = board.edges.find((each) => each.id === match.id);
  const from = board.nodes.find((each) => each.id === edge?.fromNode);
  const to = board.nodes.find((each) => each.id === edge?.toNode);
  if (edge === undefined || from === undefined || to === undefined) {
    return undefined;
  }
  const [line] = linesOf(typed?.text ?? edge.label ?? '');
  const route = routeOf(
    boxOf(from, unit),
    boxOf(to, unit),
    unit,
    edge.fromSide,
    edge.toSide,
  );
  const area =
    line === undefined ? undefined : edgeLabelAreaOf(route, line.text, widths);
  return area === undefined || line === undefined
    ? undefined
    : spotIn(
        {
          column: area.column - 1,
          row: area.row,
          columns: area.room + 2,
          rows: 1,
        },
        area,
        line.text,
        match,
        widths,
        undefined,
      );
}

function along(
  at: number,
  size: number,
  from: number,
  room: number,
  margin: number,
): number {
  const kept = Math.max(0, Math.min(margin, Math.floor((room - size) / 2)));
  if (at < from + kept) {
    return at - kept;
  }
  if (at + size > from + room - kept) {
    return Math.ceil(at + size - room + kept);
  }
  return from;
}

const span = (box: GridBox, across: boolean) =>
  across
    ? { at: box.column, size: box.columns }
    : { at: box.row, size: box.rows };

function alongBoth(
  { box, around }: Pick<MatchSpot, 'box' | 'around'>,
  from: number,
  room: number,
  across: boolean,
): number {
  const whole = span(around, across);
  const { at, size } = whole.size <= room ? whole : span(box, across);
  return along(at, size, from, room, across ? marginColumns : marginRows);
}

export function revealing(
  origin: Origin,
  view: { readonly columns: number; readonly rows: number },
  spot: Pick<MatchSpot, 'box' | 'around'>,
): Origin {
  return {
    column: alongBoth(spot, origin.column, view.columns, true),
    row: alongBoth(spot, origin.row, view.rows, false),
  };
}
