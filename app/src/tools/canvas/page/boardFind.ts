import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useBinding } from '../../../lib/page/shortcuts';
import type { Search } from '../../../lib/shared/searchOptions';
import { soughtCopy, stepMatch } from '../../../lib/shared/textMatches';
import type { Board } from '../shared/board';
import {
  findMarksOf,
  foundOnBoard,
  nearestFound,
  nothingFound,
  type BoardFound,
  type CanvasMatch,
} from './finds';
import { revealing, spotOf } from './findReveal';
import { canvasKeymap } from './keymap';
import type { Panner } from './panner';
import { findShown, type Typing } from './state';
import { useCanvas, useCanvasActions } from './store';
import type { Drawn } from './surface';
import { selectedText } from './typing';

const typedOf = (typing: Typing | undefined) =>
  typing === undefined ? undefined : { id: typing.id, text: typing.text };

function viewOf(known: Drawn) {
  return {
    column: Math.floor(known.origin.column),
    row: Math.floor(known.origin.row),
    columns: Math.ceil(known.view.width / known.cell.width),
    rows: Math.ceil(known.view.height / known.cell.height),
  };
}

export function useBoardFind(
  tab: string | undefined,
  board: Board | undefined,
  typing: Typing | undefined,
  drawn: RefObject<Drawn | undefined>,
  panner: RefObject<Panner | undefined>,
  body: RefObject<HTMLElement | null>,
) {
  const finding = useCanvas((state) => findShown(state).finding);
  const search = useCanvas((state) => findShown(state).search);
  const kept = useCanvas((state) => findShown(state).current);
  const {
    keepFind,
    findOf,
    originOf,
    typingOf,
    scrollsOf,
    scrollNode,
    scrollTyped,
  } = useCanvasActions();
  const input = useRef<HTMLInputElement>(null);
  const [focusAsks, setFocusAsks] = useState(0);
  const typedId = typing?.id;
  const typedText = typing?.text;
  const found = useMemo(
    () =>
      finding && board !== undefined
        ? foundOnBoard(
            board,
            search,
            typedId === undefined || typedText === undefined
              ? undefined
              : { id: typedId, text: typedText },
          )
        : nothingFound,
    [finding, board, search, typedId, typedText],
  );
  const current = Math.min(kept, found.matches.length - 1);
  const findMarks = useMemo(
    () => (finding ? findMarksOf(found, current) : undefined),
    [finding, found, current],
  );

  const reveal = (shownTab: string, match: CanvasMatch | undefined) => {
    const known = drawn.current;
    if (board === undefined || known === undefined || match === undefined) {
      return;
    }
    const now = typingOf(shownTab);
    const spot = spotOf(
      board,
      known.unit,
      known.widths,
      match,
      scrollsOf(shownTab),
      now,
    );
    if (spot === undefined) {
      return;
    }
    if (spot.scroll !== undefined) {
      if (now?.id === match.id) {
        scrollTyped(shownTab, spot.scroll, true);
      } else {
        scrollNode(shownTab, match.id, spot.scroll);
      }
    }
    const origin = originOf(shownTab) ?? known.origin;
    const to = revealing(
      origin,
      {
        columns: known.view.width / known.cell.width,
        rows: known.view.height / known.cell.height,
      },
      spot,
    );
    if (to.column !== origin.column || to.row !== origin.row) {
      panner.current?.holdAt(to);
    }
  };

  const seek = (shownTab: string, next: Search) => {
    const known = drawn.current;
    const nextFound: BoardFound =
      board === undefined
        ? nothingFound
        : foundOnBoard(board, next, typedOf(typingOf(shownTab)));
    const nearest =
      board === undefined || known === undefined
        ? 0
        : nearestFound(board, known.unit, nextFound.matches, viewOf(known));
    keepFind(shownTab, { search: next, current: nearest });
    reveal(shownTab, nextFound.matches[nearest]);
  };

  const open = () => {
    if (tab === undefined) {
      return;
    }
    const now = typingOf(tab);
    const selected =
      now === undefined ? undefined : soughtCopy(selectedText(now));
    const was = findOf(tab);
    keepFind(tab, { finding: true });
    if (selected !== undefined || !was.finding) {
      seek(tab, { ...was.search, query: selected ?? was.search.query });
    }
    setFocusAsks((asks) => asks + 1);
  };

  useBinding(canvasKeymap.find, open, tab !== undefined && board !== undefined);

  useEffect(() => {
    if (focusAsks > 0) {
      input.current?.focus();
      input.current?.select();
    }
  }, [focusAsks]);

  return {
    finding,
    search,
    found,
    current,
    findMarks,
    input,
    seek: (next: Search) => {
      if (tab !== undefined) {
        seek(tab, next);
      }
    },
    step: (direction: 1 | -1) => {
      if (tab === undefined || found.matches.length === 0) {
        return;
      }
      const next = stepMatch(current, found.matches.length, direction);
      keepFind(tab, { current: next });
      reveal(tab, found.matches[next]);
    },
    close: () => {
      if (tab !== undefined) {
        keepFind(tab, { finding: false });
      }
      body.current?.focus({ preventScroll: true });
    },
  };
}

export type BoardFinder = ReturnType<typeof useBoardFind>;
