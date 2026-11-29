import { useRef, type RefObject } from 'react';
import { keyPressed } from '../../../lib/page/shortcuts';
import type { Board } from '../shared/board';
import { canvasKeymap } from './keymap';
import { useCanvasActions } from './store';
import type { Drawn } from './surface';
import { typedLayout } from './typedLayout';
import { typesOneLine } from './typedTexts';
import { typingKeyed } from './typingKeys';

type Keyed = React.KeyboardEvent<HTMLDivElement>;

export function useBoardTypingKeys(
  tab: string | undefined,
  board: Board | undefined,
  drawn: RefObject<Drawn | undefined>,
): {
  readonly held: RefObject<boolean>;
  readonly keyDown: (event: Keyed) => void;
  readonly keyUp: (event: Keyed) => void;
  readonly blurred: (event: React.FocusEvent<HTMLDivElement>) => void;
} {
  const { typingOf, typed, stopTyping } = useCanvasActions();
  const held = useRef(false);

  const hold = (event: Keyed, down: boolean) => {
    if (keyPressed(canvasKeymap.panHeld, event.nativeEvent) === undefined) {
      return;
    }
    event.preventDefault();
    held.current = down;
    event.currentTarget.classList.toggle('pan-held', down);
  };

  const keyDown = (event: Keyed) => {
    const now = tab === undefined ? undefined : typingOf(tab);
    const known = drawn.current;
    if (tab !== undefined && now !== undefined) {
      const layout =
        known === undefined || board === undefined
          ? undefined
          : typedLayout(board, known.unit, known.widths, now);
      const done = typingKeyed(
        event.nativeEvent,
        now,
        layout,
        typesOneLine(board, now.id),
      );
      if (done !== undefined) {
        event.preventDefault();
        if (done.kind === 'stop') {
          stopTyping(tab);
        } else {
          typed(tab, done.caret);
        }
        return;
      }
    }
    hold(event, true);
  };

  const blurred = (event: React.FocusEvent<HTMLDivElement>) => {
    held.current = false;
    event.currentTarget.classList.remove('pan-held');
  };

  return { held, keyDown, keyUp: (event) => hold(event, false), blurred };
}
