import { useRef, type RefObject } from 'react';
import type { TextWidths } from '../../../lib/page/textWidths';
import type { Board } from '../shared/board';
import { cellAt } from './boardPaint';
import { boxOf, type Unit } from './grid';
import { rowsOf } from './nodeText';
import type { Cell } from './routes';
import type { Typing } from './state';
import { useCanvasActions } from './store';
import type { Drawn } from './surface';
import { textAreaOf, thumbOf } from './textBlocks';
import { typedLayout } from './typedLayout';

export interface Track {
  readonly top: number;
  readonly shown: number;
  readonly total: number;
}

export interface Thumbed extends Track {
  readonly id: string;
  readonly typed: boolean;
  readonly scroll: number;
  readonly thumb: { readonly top: number; readonly rows: number };
}

export function thumbAt(
  board: Board,
  typing: Typing | undefined,
  scrolls: ReadonlyMap<string, number>,
  known: { readonly unit: Unit; readonly widths: TextWidths },
  at: Cell,
): Thumbed | undefined {
  const node = board.nodes.findLast((each) => {
    if (each.type === 'group') {
      return false;
    }
    const box = boxOf(each, known.unit);
    return (
      at.column >= box.column &&
      at.column < box.column + box.columns &&
      at.row >= box.row &&
      at.row < box.row + box.rows
    );
  });
  if (node?.type !== 'text') {
    return undefined;
  }
  const box = boxOf(node, known.unit);
  const area = textAreaOf(box);
  if (
    area.room <= 0 ||
    area.rows <= 0 ||
    at.column !== box.column + box.columns - 1 ||
    at.row < area.row ||
    at.row >= area.row + area.rows
  ) {
    return undefined;
  }
  const typed = typing?.id === node.id;
  const layout = typed
    ? typedLayout(board, known.unit, known.widths, typing)
    : undefined;
  const total =
    layout?.rows.length ?? rowsOf(node.text, area.wrapAt, known.widths).length;
  const scroll = Math.min(
    layout?.scroll ?? scrolls.get(node.id) ?? 0,
    Math.max(0, total - area.rows),
  );
  const thumb = thumbOf(area.rows, total, scroll);
  const onThumb =
    thumb !== undefined &&
    at.row >= area.row + thumb.top &&
    at.row < area.row + thumb.top + thumb.rows;
  return thumb === undefined || !onThumb
    ? undefined
    : {
        id: node.id,
        typed,
        top: area.row,
        shown: area.rows,
        total,
        scroll,
        thumb,
      };
}

export function scrollAtPointer(
  { top, shown, total }: Track,
  row: number,
  grab: number,
): number {
  const thumb = thumbOf(shown, total, 0);
  const room = shown - (thumb?.rows ?? shown);
  const most = total - shown;
  if (room <= 0 || most <= 0) {
    return 0;
  }
  const scroll = Math.round(((row - top - grab) / room) * most);
  return Math.max(0, Math.min(most, scroll));
}

interface Dragging {
  readonly pointer: number;
  readonly tab: string;
  readonly thumbed: Thumbed;
  readonly grab: number;
}

export function useThumbDrag(
  board: Board | undefined,
  drawn: RefObject<Drawn | undefined>,
): {
  readonly pressThumb: (
    tab: string,
    event: React.PointerEvent<HTMLElement>,
  ) => boolean;
  readonly moveThumb: (event: React.PointerEvent<HTMLElement>) => boolean;
  readonly letGoThumb: (event: React.PointerEvent<HTMLElement>) => boolean;
  readonly overThumb: (tab: string, at: Cell) => boolean;
} {
  const { typingOf, scrollsOf, scrollTyped, scrollNode } = useCanvasActions();
  const dragging = useRef<Dragging>(undefined);

  const scrolledTo = (drag: Dragging, row: number) => {
    const scroll = scrollAtPointer(drag.thumbed, row, drag.grab);
    if (drag.thumbed.typed) {
      scrollTyped(drag.tab, scroll, true);
    } else {
      scrollNode(drag.tab, drag.thumbed.id, scroll);
    }
  };

  const pressThumb = (
    tab: string,
    event: React.PointerEvent<HTMLElement>,
  ): boolean => {
    const known = drawn.current;
    if (board === undefined || known === undefined) {
      return false;
    }
    const at = cellAt(event, known);
    const thumbed = thumbAt(board, typingOf(tab), scrollsOf(tab), known, at);
    if (thumbed === undefined) {
      return false;
    }
    const from = at.row - thumbed.top - thumbed.thumb.top;
    const grab =
      from >= 0 && from < thumbed.thumb.rows
        ? from
        : Math.floor(thumbed.thumb.rows / 2);
    const drag = { pointer: event.pointerId, tab, thumbed, grab };
    dragging.current = drag;
    event.currentTarget.setPointerCapture(event.pointerId);
    return true;
  };

  const moveThumb = (event: React.PointerEvent<HTMLElement>): boolean => {
    const drag = dragging.current;
    const known = drawn.current;
    if (drag?.pointer !== event.pointerId || known === undefined) {
      return false;
    }
    scrolledTo(drag, cellAt(event, known).row);
    return true;
  };

  const letGoThumb = (event: React.PointerEvent<HTMLElement>): boolean => {
    if (dragging.current?.pointer !== event.pointerId) {
      return false;
    }
    dragging.current = undefined;
    return true;
  };

  const overThumb = (tab: string, at: Cell): boolean => {
    const known = drawn.current;
    return (
      board !== undefined &&
      known !== undefined &&
      thumbAt(board, typingOf(tab), scrollsOf(tab), known, at) !== undefined
    );
  };

  return { pressThumb, moveThumb, letGoThumb, overThumb };
}
