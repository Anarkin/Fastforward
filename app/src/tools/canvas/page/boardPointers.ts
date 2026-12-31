import { useLayoutEffect, useRef, type RefObject } from 'react';
import { grippedReach } from '../../../components/cells/page/textSelection';
import { clicked } from '../../../lib/shared/keymap';
import { useShellActions } from '../../../shell/page/store';
import type { Board } from '../shared/board';
import type { NodeFile } from '../shared/protocol';
import { showBoardMenu } from './boardMenu';
import { cellAt, cursorOf, placedFrom, type Pressing } from './boardPaint';
import { endAt } from './edgeHandles';
import {
  chosenWith,
  dragging,
  pressed,
  released,
  type Preview,
} from './gestures';
import { boxOf } from './grid';
import { hitOf, type Hit } from './hits';
import { canvasKeymap } from './keymap';
import { spanAt } from './nodeText';
import type { Point } from '../../../lib/shared/geometry';
import { dragged, type Origin } from './pan';
import type { Panner } from './panner';
import { droppedSize, placedBox, placedSizes } from './placing';
import type { Cell } from './routes';
import type { Placing, Typing } from './state';
import { useCanvasActions } from './store';
import type { Drawn } from './surface';
import type { useThumbDrag } from './thumbDrag';
import { offsetIn, spanUnder, typedLayout } from './typedLayout';
import { movedTo } from './typing';
import { markAt } from './wiring';

interface Panning {
  readonly pointer: number;
  readonly from: Point;
  readonly start: Origin;
}

export interface LivePointers {
  readonly pressing: Pressing | undefined;
  readonly preview: Preview | undefined;
  readonly ghostAt: Cell | undefined;
  readonly lastAt: Cell | undefined;
  readonly choosing: number | undefined;
}

export interface BoardPointersProps {
  readonly tab: string | undefined;
  readonly board: Board | undefined;
  readonly selected: readonly string[];
  readonly placing: Placing | undefined;
  readonly typing: Typing | undefined;
  readonly files: Readonly<Record<string, NodeFile>> | undefined;
  readonly scrolls: ReadonlyMap<string, number>;
  readonly drawn: RefObject<Drawn | undefined>;
  readonly panner: RefObject<Panner | undefined>;
  readonly held: RefObject<boolean>;
  readonly repaint: (live: LivePointers) => void;
  readonly thumb: ReturnType<typeof useThumbDrag>;
}

export function useBoardPointers({
  tab,
  board,
  selected,
  placing,
  typing,
  files,
  scrolls,
  drawn,
  panner,
  held,
  repaint,
  thumb: { pressThumb, moveThumb, letGoThumb, overThumb },
}: BoardPointersProps) {
  const {
    originOf,
    typingOf,
    select,
    place,
    edit,
    startTyping,
    typed,
    stopTyping,
    askColor,
    dropFiles,
  } = useCanvasActions();
  const { showMenu, openPathMenu, copyText } = useShellActions();
  const panning = useRef<Panning>(undefined);
  const pressing = useRef<Pressing>(undefined);
  const preview = useRef<Preview>(undefined);
  const ghostAt = useRef<Cell>(undefined);
  const lastAt = useRef<Cell>(undefined);
  const markedAt = useRef<string>(undefined);
  const choosing = useRef<number>(undefined);
  const gripped = useRef<{
    readonly first: number;
    readonly last: number;
    readonly whole: 'word' | 'line';
  }>(undefined);
  const paintedBoard = useRef<Board>(undefined);

  const live = (): LivePointers => ({
    pressing: pressing.current,
    preview: preview.current,
    ghostAt: ghostAt.current,
    lastAt: lastAt.current,
    choosing: choosing.current,
  });

  const redraw = () => repaint(live());

  useLayoutEffect(() => {
    if (placing === undefined) {
      ghostAt.current = undefined;
    }
  }, [placing]);

  useLayoutEffect(() => {
    if (paintedBoard.current !== board) {
      paintedBoard.current = board;
      preview.current = undefined;
    }
  }, [board]);

  const startPlacing = (kind: Placing) => {
    if (tab !== undefined) {
      stopTyping(tab);
    }
    ghostAt.current = placedFrom(drawn.current, lastAt.current);
    place(kind);
  };

  const startPan = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    const known = drawn.current;
    const grabs =
      clicked(canvasKeymap.pan, event) !== undefined ||
      (held.current && clicked(canvasKeymap.panHeldDrag, event) !== undefined);
    if (known === undefined || !grabs) {
      return false;
    }
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    event.currentTarget.classList.add('panning');
    panning.current = {
      pointer: event.pointerId,
      from: { x: event.clientX, y: event.clientY },
      start: (tab === undefined ? undefined : originOf(tab)) ?? known.origin,
    };
    return true;
  };

  const hitAt = (on: Board, known: Drawn, at: Cell, isTyping: boolean): Hit => {
    if (!isTyping) {
      const end = endAt(on, known.unit, at, selected);
      if (end !== undefined) {
        return { kind: 'end', ...end };
      }
      const mark = markAt(on, known.unit, at);
      if (mark !== undefined) {
        return { kind: 'mark', id: mark.id, side: mark.side };
      }
    }
    const label = known.edgeLabelAt(at);
    if (label !== undefined) {
      return { kind: 'edge', id: label };
    }
    const hit = hitOf(on, known.unit, at, new Set(selected));
    const edge = hit.kind === 'empty' ? known.edgeAt(at) : undefined;
    return edge === undefined ? hit : { kind: 'edge', id: edge };
  };

  const press = (event: React.PointerEvent<HTMLDivElement>) => {
    event.currentTarget.focus({ preventScroll: true });
    if (startPan(event)) {
      return;
    }
    const known = drawn.current;
    const way = clicked(canvasKeymap.select, event);
    if (
      known === undefined ||
      tab === undefined ||
      board === undefined ||
      way === undefined
    ) {
      return;
    }
    if (placing === undefined && pressThumb(tab, event)) {
      return;
    }
    const at = cellAt(event, known);
    if (placing !== undefined) {
      const box = placedBox({ ...at, ...placedSizes[placing] }, known.unit);
      edit(tab, { kind: 'add', node: { type: placing, ...box } });
      place(undefined);
      return;
    }
    const now = typingOf(tab);
    const hit = hitAt(board, known, at, now !== undefined);
    if (now !== undefined) {
      const caretWay = clicked(canvasKeymap.placeCaret, event);
      const layout = typedLayout(board, known.unit, known.widths, now);
      if (
        (hit.kind === 'node' || hit.kind === 'edge') &&
        hit.id === now.id &&
        caretWay !== undefined &&
        layout !== undefined
      ) {
        typed(tab, movedTo(now, offsetIn(layout, at), caretWay === 'extend'));
        event.currentTarget.setPointerCapture(event.pointerId);
        choosing.current = event.pointerId;
        return;
      }
      if (hit.kind !== 'handle' || hit.id !== now.id) {
        stopTyping(tab);
      }
    }
    const chosen = pressed(board, known.unit, hit, at, selected, way);
    select(tab, chosen.selected);
    if (chosen.gesture !== undefined) {
      event.currentTarget.setPointerCapture(event.pointerId);
      pressing.current = {
        pointer: event.pointerId,
        gesture: chosen.gesture,
        way,
      };
    }
  };

  const dropped = (event: React.DragEvent<HTMLDivElement>) => {
    const known = drawn.current;
    const droppedFiles = [...event.dataTransfer.files];
    if (known === undefined || tab === undefined || droppedFiles.length === 0) {
      return;
    }
    event.preventDefault();
    const box = placedBox(
      { ...cellAt(event, known), ...droppedSize },
      known.unit,
    );
    dropFiles(tab, droppedFiles, box);
  };

  const openMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    const known = drawn.current;
    if (known === undefined || tab === undefined || board === undefined) {
      return;
    }
    const at = cellAt(event, known);
    const rawHit = hitAt(board, known, at, typingOf(tab) !== undefined);
    const stubEdge = rawHit.kind === 'mark' ? known.edgeAt(at) : undefined;
    const hit: Hit =
      stubEdge === undefined ? rawHit : { kind: 'edge', id: stubEdge };
    showBoardMenu(board, selected, hit, {
      at: { x: event.clientX, y: event.clientY },
      select: (ids) => {
        stopTyping(tab);
        select(tab, ids);
      },
      show: showMenu,
      send: (change) => edit(tab, change),
      custom: (ids) => askColor(tab, ids),
      files,
      openPathMenu,
      copy: copyText,
    });
  };

  const movePan = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    const moving = panning.current;
    const known = drawn.current;
    if (moving?.pointer !== event.pointerId || known === undefined) {
      return false;
    }
    panner.current?.holdAt(
      dragged(
        moving.start,
        moving.from,
        { x: event.clientX, y: event.clientY },
        known.cell,
      ),
    );
    return true;
  };

  const move = (event: React.PointerEvent<HTMLDivElement>) => {
    if (movePan(event) || moveThumb(event)) {
      return;
    }
    const known = drawn.current;
    if (known === undefined || board === undefined || tab === undefined) {
      return;
    }
    const at = cellAt(event, known);
    lastAt.current = at;
    if (choosing.current === event.pointerId) {
      const now = typingOf(tab);
      const layout =
        now === undefined
          ? undefined
          : typedLayout(board, known.unit, known.widths, now);
      if (now !== undefined && layout !== undefined) {
        const offset = offsetIn(layout, at);
        const grip = gripped.current;
        const span =
          grip === undefined
            ? undefined
            : spanAt(layout.rows, offset, grip.whole);
        if (grip === undefined || span === undefined) {
          typed(tab, movedTo(now, offset, true));
        } else {
          const { anchor, focus } = grippedReach(
            grip,
            {
              first: Math.min(span.anchor, span.head),
              last: Math.max(span.anchor, span.head),
            },
            (one, other) => one < other,
          );
          typed(tab, { text: now.text, anchor, head: focus });
        }
      }
      return;
    }
    if (placing !== undefined) {
      ghostAt.current = at;
      redraw();
      return;
    }
    const going = pressing.current;
    if (going?.pointer === event.pointerId) {
      const shownNow = dragging(going.gesture, board, known.unit, at);
      preview.current = shownNow.preview;
      if (shownNow.selected !== undefined) {
        select(tab, shownNow.selected);
      }
      redraw();
      return;
    }
    const mark =
      typing === undefined ? markAt(board, known.unit, at) : undefined;
    const marked = mark === undefined ? undefined : `${mark.id}:${mark.side}`;
    if (marked !== markedAt.current) {
      markedAt.current = marked;
      redraw();
    }
    const hit = hitAt(board, known, at, typing !== undefined);
    const cursor = overThumb(tab, at)
      ? ''
      : hit.kind === 'handle'
        ? cursorOf(hit.sides)
        : (hit.kind === 'mark' || hit.kind === 'end') && typing === undefined
          ? 'connect'
          : (hit.kind === 'node' || hit.kind === 'edge') &&
              hit.id === typing?.id
            ? 'text'
            : '';
    if (event.currentTarget.dataset.cursor !== cursor) {
      event.currentTarget.dataset.cursor = cursor;
    }
  };

  const left = () => {
    lastAt.current = undefined;
    if (markedAt.current !== undefined && pressing.current === undefined) {
      markedAt.current = undefined;
      redraw();
    }
  };

  const endPan = (event: React.PointerEvent<HTMLDivElement>): boolean => {
    if (panning.current?.pointer !== event.pointerId) {
      return false;
    }
    panning.current = undefined;
    event.currentTarget.classList.remove('panning');
    panner.current?.letGo();
    return true;
  };

  const letGo = (event: React.PointerEvent<HTMLDivElement>) => {
    if (endPan(event) || letGoThumb(event)) {
      return;
    }
    if (choosing.current === event.pointerId) {
      choosing.current = undefined;
      gripped.current = undefined;
      redraw();
      return;
    }
    const going = pressing.current;
    const known = drawn.current;
    if (going?.pointer !== event.pointerId) {
      return;
    }
    pressing.current = undefined;
    const at = known === undefined ? undefined : cellAt(event, known);
    const stayed =
      at !== undefined &&
      at.column === going.gesture.from.column &&
      at.row === going.gesture.from.row;
    const edge =
      going.gesture.kind === 'connect' && stayed && at !== undefined
        ? known?.edgeAt(at)
        : undefined;
    if (edge !== undefined && tab !== undefined) {
      preview.current = undefined;
      select(tab, chosenWith(selected, edge, going.way));
      return;
    }
    if (
      going.gesture.kind === 'reroute' &&
      stayed &&
      going.way !== 'one' &&
      tab !== undefined
    ) {
      preview.current = undefined;
      select(tab, chosenWith(selected, going.gesture.id, going.way));
      return;
    }
    const placed =
      known === undefined || board === undefined || at === undefined
        ? undefined
        : released(going.gesture, board, known.unit, at);
    if (
      placed?.kind !== 'connect' &&
      placed !== undefined &&
      tab !== undefined
    ) {
      edit(tab, placed);
      return;
    }
    preview.current = undefined;
    redraw();
    if (placed !== undefined && tab !== undefined) {
      edit(tab, placed);
    }
  };

  const cancel = (event: React.PointerEvent<HTMLDivElement>) => {
    if (endPan(event) || letGoThumb(event)) {
      return;
    }
    let changed = false;
    if (choosing.current === event.pointerId) {
      choosing.current = undefined;
      gripped.current = undefined;
      changed = true;
    }
    if (pressing.current?.pointer === event.pointerId) {
      pressing.current = undefined;
      preview.current = undefined;
      changed = true;
    }
    if (changed) {
      redraw();
    }
  };

  const chosenWhole = (
    event: React.MouseEvent<HTMLDivElement>,
    whole: 'word' | 'line',
  ) => {
    const known = drawn.current;
    if (
      known === undefined ||
      tab === undefined ||
      board === undefined ||
      placing !== undefined ||
      clicked(canvasKeymap.select, event) !== 'one'
    ) {
      return;
    }
    const at = cellAt(event, known);
    if (overThumb(tab, at)) {
      return;
    }
    const now = typingOf(tab);
    const hit = hitAt(board, known, at, now !== undefined);
    const node =
      hit.kind === 'node'
        ? board.nodes.find((each) => each.id === hit.id)
        : undefined;
    const onLabel =
      node?.type === 'group' && at.row === boxOf(node, known.unit).row;
    const id =
      hit.kind === 'edge'
        ? hit.id
        : (node !== undefined && node.type !== 'group') || onLabel
          ? node?.id
          : undefined;
    if (id === undefined) {
      return;
    }
    const current = now?.id === id ? now : undefined;
    if (whole === 'line' && current === undefined) {
      return;
    }
    const span = spanUnder(
      board,
      known.unit,
      known.widths,
      id,
      current,
      scrolls.get(id),
      at,
      whole,
    );
    if (current === undefined) {
      const activePointer = pressing.current?.pointer;
      const hadPreview = preview.current !== undefined;
      pressing.current = undefined;
      preview.current = undefined;
      if (hadPreview) {
        redraw();
      }
      startTyping(tab, id, span);
      if (activePointer !== undefined && span !== undefined) {
        choosing.current = activePointer;
        gripped.current = {
          first: Math.min(span.anchor, span.head),
          last: Math.max(span.anchor, span.head),
          whole,
        };
      }
    } else if (span !== undefined) {
      typed(tab, { text: current.text, ...span });
      gripped.current =
        choosing.current === undefined
          ? undefined
          : {
              first: Math.min(span.anchor, span.head),
              last: Math.max(span.anchor, span.head),
              whole,
            };
    }
  };

  return {
    press,
    move,
    letGo,
    cancel,
    left,
    dropped,
    openMenu,
    chosenWhole,
    startPlacing,
    lastAt,
    live,
  };
}
