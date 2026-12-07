import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';

export const wakeMessage = 0x8001;
export const closeMessage = 0x8002;
export const closeAskedAt = 0;
export const windowAt = 1;
export const sharedBytes = 16;

export interface ShellMenuAsk {
  readonly id: number;
  readonly owner: readonly number[];
  readonly files: readonly string[];
  readonly at: { readonly x: number; readonly y: number };
  readonly extended: boolean;
}

export type ShellMenuAnswer =
  | { readonly ready: true }
  | { readonly shown: number; readonly failed?: string };

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

export function shellMenuAskOf(value: unknown): ShellMenuAsk | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = ownPropertyOf(value, 'id');
  const owner = ownPropertyOf(value, 'owner');
  const files = ownPropertyOf(value, 'files');
  const at = ownPropertyOf(value, 'at');
  const extended = ownPropertyOf(value, 'extended');
  const x = ownPropertyOf(at, 'x');
  const y = ownPropertyOf(at, 'y');
  return isNumber(id) &&
    Array.isArray(owner) &&
    owner.every(isNumber) &&
    Array.isArray(files) &&
    files.every((file) => typeof file === 'string') &&
    isNumber(x) &&
    isNumber(y) &&
    typeof extended === 'boolean'
    ? { id, owner, files, at: { x, y }, extended }
    : undefined;
}
