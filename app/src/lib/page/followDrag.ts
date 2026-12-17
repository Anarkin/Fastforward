import { released } from '../shared/keymap';

interface DragEvents<E> {
  addEventListener(type: string, listener: (event: E) => void): void;
  removeEventListener(type: string, listener: (event: E) => void): void;
}

export interface DragTarget<E> extends DragEvents<E> {
  readonly ownerDocument?: DragEvents<E> | null;
}

const endEvents = ['pointerup', 'pointercancel', 'lostpointercapture'];

export function followDrag<
  E extends { readonly buttons: number; readonly target?: unknown },
>(
  target: DragTarget<E>,
  onMove: (event: E) => void,
  onEnd: () => void,
): () => void {
  let done = false;
  const move = (event: E) => {
    if (released(event)) {
      end();
    } else {
      onMove(event);
    }
  };
  const page = target.ownerDocument;
  const lostWithTarget = (event: E) => {
    if (event.target === page) {
      end();
    }
  };
  const stop = () => {
    if (done) {
      return;
    }
    done = true;
    page?.removeEventListener('lostpointercapture', lostWithTarget);
    target.removeEventListener('pointermove', move);
    for (const type of endEvents) {
      target.removeEventListener(type, end);
    }
  };
  const end = () => {
    if (done) {
      return;
    }
    stop();
    onEnd();
  };
  page?.addEventListener('lostpointercapture', lostWithTarget);
  target.addEventListener('pointermove', move);
  for (const type of endEvents) {
    target.addEventListener(type, end);
  }
  return stop;
}
