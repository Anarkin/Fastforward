import { codeOf } from '../lib/shared/errors';

export function replacedLoad(error: unknown): boolean {
  return error instanceof Error && codeOf(error) === 'ERR_ABORTED';
}
