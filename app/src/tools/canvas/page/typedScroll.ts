import { useRef, type RefObject } from 'react';
import type { Board } from '../shared/board';
import { cellAt } from './boardPaint';
import { wheelMove } from './pan';
import type { Typing } from './state';
import { useCanvasActions } from './store';
import type { Drawn } from './surface';
import { typedLayout } from './typedLayout';
import { boxWheeled } from './typedWheel';

export function useTypedScroll(
  tab: string | undefined,
  board: Board | undefined,
  typing: Typing | undefined,
  drawn: RefObject<Drawn | undefined>,
  wheelRows: number,
): {
  readonly keepScroll: (painted: Board) => void;
  readonly scrolledTyped: (
    tab: string,
    known: Drawn,
    event: WheelEvent,
  ) => boolean;
} {
  const { typingOf, scrollTyped, scrollNode, scrollsOf } = useCanvasActions();
  const rest = useRef(0);

  const keepScroll = (painted: Board): void => {
    const known = drawn.current;
    if (tab === undefined || typing === undefined || known === undefined) {
      return;
    }
    const kept = typedLayout(painted, known.unit, known.widths, typing)?.scroll;
    if (kept !== undefined && kept !== (typing.scroll ?? 0)) {
      scrollTyped(tab, kept, typing.scrollFree === true);
    }
  };

  const scrolledTyped = (
    shownTab: string,
    known: Drawn,
    event: WheelEvent,
  ): boolean => {
    const move = wheelMove(event, known.cell, known.view, wheelRows, false);
    if (
      board === undefined ||
      move.by.row === 0 ||
      Math.abs(move.by.column) * known.cell.width >
        Math.abs(move.by.row) * known.cell.height
    ) {
      return false;
    }
    const done = boxWheeled(
      board,
      typingOf(shownTab),
      scrollsOf(shownTab),
      known,
      {
        at: cellAt(event, known),
        by: move.by.row,
        rest: rest.current,
      },
    );
    if (done === undefined) {
      return false;
    }
    rest.current = done.rest;
    if (done.typed) {
      scrollTyped(shownTab, done.scroll, true);
    } else {
      scrollNode(shownTab, done.id, done.scroll);
    }
    return true;
  };

  return { keepScroll, scrolledTyped };
}
