import { released } from '../shared/keymap';

interface DragEvents<E> {
  addEventListener(type: string, listener: (event: E) => void): void;
  removeEventListener(type: string, listener: (event: E) => void): void;
}

export interface DragTarget<E> extends DragEvents<E> {
  readonly ownerDocument?: DragEvents<E> | null;
}

const cancelEvents = ['pointercancel', 'lostpointercapture'];

export function followDrag<
  E extends { readonly buttons: number; readonly target?: unknown },
>(
  target: DragTarget<E>,
  onMove: (event: E) => void,
  onEnd: (completed: boolean) => void,
): () => void {
  let done = false;
  const move = (event: E) => {
    if (released(event)) {
      end(false);
    } else {
      onMove(event);
    }
  };
  const page = target.ownerDocument;
  const lostWithTarget = (event: E) => {
    if (event.target === page) {
      end(false);
    }
  };
  const onPointerUp = () => end(true);
  const onCancel = () => end(false);
  const stop = () => {
    if (done) {
      return;
    }
    done = true;
    page?.removeEventListener('lostpointercapture', lostWithTarget);
    target.removeEventListener('pointermove', move);
    target.removeEventListener('pointerup', onPointerUp);
    for (const type of cancelEvents) {
      target.removeEventListener(type, onCancel);
    }
  };
  const end = (completed: boolean) => {
    if (done) {
      return;
    }
    stop();
    onEnd(completed);
  };
  page?.addEventListener('lostpointercapture', lostWithTarget);
  target.addEventListener('pointermove', move);
  target.addEventListener('pointerup', onPointerUp);
  for (const type of cancelEvents) {
    target.addEventListener(type, onCancel);
  }
  return stop;
}
