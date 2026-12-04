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
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const id: unknown = Reflect.get(value, 'id');
  const owner: unknown = Reflect.get(value, 'owner');
  const files: unknown = Reflect.get(value, 'files');
  const at: unknown = Reflect.get(value, 'at');
  const extended: unknown = Reflect.get(value, 'extended');
  const x: unknown =
    typeof at === 'object' && at !== null ? Reflect.get(at, 'x') : undefined;
  const y: unknown =
    typeof at === 'object' && at !== null ? Reflect.get(at, 'y') : undefined;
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
