import type { Shape } from '../../../lib/shared/shapes';

export interface GitSettings {
  readonly collapseMerges: boolean;
  readonly showAllFiles: boolean;
  readonly solo: boolean;
  readonly autoFetch: boolean;
  readonly autoFetchMinutes: number;
  readonly keepGitRunning: boolean;
  readonly columnWidths: readonly number[];
}

export const autoFetchMinutesBounds = [
  0,
  Math.floor((2 ** 31 - 1) / 60_000),
] as const;

const sizedColumns = 2;

const widestColumn = 100_000;

export const columnWidthsShape: Shape = {
  kind: 'list',
  item: { kind: 'number', min: 0, max: widestColumn },
  length: sizedColumns,
};

export function isColumnWidths(value: unknown): value is readonly number[] {
  return (
    Array.isArray(value) &&
    value.length === sizedColumns &&
    value.every(
      (width) =>
        typeof width === 'number' &&
        Number.isFinite(width) &&
        width >= 0 &&
        width <= widestColumn,
    )
  );
}
