import { codeOf } from '../lib/shared/errors';

export function replacedLoad(error: unknown): boolean {
  return error instanceof Error && codeOf(error) === 'ERR_ABORTED';
}

export function loadFailed(
  error: unknown,
  { windowGone, quitting }: { windowGone: boolean; quitting: boolean },
): boolean {
  return !windowGone && !quitting && !replacedLoad(error);
}
