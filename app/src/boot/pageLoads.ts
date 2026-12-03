import { codeOf } from '../lib/shared/errors';
import { realTimer, type Timer } from '../lib/main/timer';

export function replacedLoad(error: unknown): boolean {
  return error instanceof Error && codeOf(error) === 'ERR_ABORTED';
}

export function loadFailed(
  error: unknown,
  { windowGone, quitting }: { windowGone: boolean; quitting: boolean },
): boolean {
  return !windowGone && !quitting && !replacedLoad(error);
}

const verdictAfter = 1000;

export function reportFailedLoad(
  error: unknown,
  state: () => { windowGone: boolean; quitting: boolean },
  report: (error: unknown) => void,
  timer: Timer = realTimer,
): void {
  timer(() => {
    if (loadFailed(error, state())) {
      report(error);
    }
  }, verdictAfter);
}
