import { holdRest } from './scrollSettings';

export interface HeldRest {
  readonly start: () => void;
  readonly cancel: () => void;
}

export function heldRest(letGo: () => void): HeldRest {
  let frame: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = () => {
    if (frame !== undefined) {
      cancelAnimationFrame(frame);
      frame = undefined;
    }
    clearTimeout(timer);
    timer = undefined;
  };
  return {
    start: () => {
      cancel();
      frame = requestAnimationFrame(() => {
        frame = undefined;
        timer = setTimeout(() => {
          timer = undefined;
          letGo();
        }, holdRest);
      });
    },
    cancel,
  };
}
