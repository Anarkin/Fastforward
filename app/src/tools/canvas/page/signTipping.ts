import { useEffect, useEffectEvent, type RefObject } from 'react';
import { TipAnchor } from '../../../lib/page/tipAnchor';
import { registerTipUnder } from '../../../lib/page/tips';
import { strings } from '../../../lib/shared/strings';
import type { Board } from '../shared/board';
import { cellAt } from './boardPaint';
import { cutGroupLabelAt, signAt } from './nodeSigns';
import type { Drawn } from './surface';

export function useSignTips(
  body: RefObject<HTMLElement | null>,
  board: Board | undefined,
  drawn: RefObject<Drawn | undefined>,
  typingId?: string,
): void {
  const tipAt = useEffectEvent(
    (tips: TipAnchor, x: number, y: number): Element | undefined => {
      const known = drawn.current;
      const at =
        known === undefined
          ? undefined
          : cellAt({ clientX: x, clientY: y }, known);
      if (known === undefined || at === undefined || board === undefined) {
        tips.clear();
        return undefined;
      }
      const kind = signAt(board, known.unit, at);
      if (kind !== undefined) {
        return tips.at(
          `${at.column}:${at.row}`,
          strings.canvas.nodeKinds[kind],
          {
            left:
              known.left + (at.column - known.origin.column) * known.cell.width,
            top: known.top + (at.row - known.origin.row) * known.cell.height,
            width: known.cell.width,
            height: known.cell.height,
          },
          { character: true },
        );
      }
      const group = cutGroupLabelAt(
        board,
        known.unit,
        known.widths,
        at,
        typingId,
      );
      if (group !== undefined) {
        return tips.at(`group:${group.id}`, group.label, {
          left:
            known.left +
            (group.area.column - known.origin.column) * known.cell.width,
          top:
            known.top + (group.area.row - known.origin.row) * known.cell.height,
          width: group.area.room * known.cell.width,
          height: known.cell.height,
        });
      }
      tips.clear();
      return undefined;
    },
  );

  useEffect(
    () =>
      body.current === null
        ? undefined
        : tipsFrom(body.current, (tips, x, y) => tipAt(tips, x, y)),
    [body],
  );
}

function tipsFrom(
  element: HTMLElement,
  tipAt: (tips: TipAnchor, x: number, y: number) => Element | undefined,
): () => void {
  const tips = new TipAnchor(element.ownerDocument);
  const stop = registerTipUnder(element, (x, y) => tipAt(tips, x, y));
  return () => {
    tips.clear();
    stop();
  };
}
