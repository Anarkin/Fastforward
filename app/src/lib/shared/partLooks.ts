import { filtered, list, text } from './schema';

export interface PartLook {
  readonly hidden: boolean;
  readonly file: boolean;
  readonly executable: boolean;
}

export interface PathLooks {
  readonly path: string;
  readonly parts: readonly (PartLook | null)[];
}

export const maxLookedPaths = 64;

export const maxLookedPathLength = 4096;

export const lookedPathsSchema = list(
  filtered(text({ max: maxLookedPathLength }), (path) => path.length > 0),
  { min: 1, max: maxLookedPaths, whole: true },
);

export function lookedPaths(value: unknown): readonly string[] | undefined {
  return lookedPathsSchema.decode(value);
}
