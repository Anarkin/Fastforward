import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';

export const sortColumns = ['name', 'extension', 'size', 'date'] as const;

export type SortColumn = (typeof sortColumns)[number];

export interface Sort {
  readonly column: SortColumn;
  readonly descending: boolean;
  readonly groupByColor: boolean;
}

export type Sorts = Readonly<Record<'left' | 'right', Sort>>;

export function isSort(value: unknown): value is Sort {
  return (
    isRecord(value) &&
    sortColumns.some((column) => column === ownPropertyOf(value, 'column')) &&
    typeof ownPropertyOf(value, 'descending') === 'boolean' &&
    typeof ownPropertyOf(value, 'groupByColor') === 'boolean'
  );
}
