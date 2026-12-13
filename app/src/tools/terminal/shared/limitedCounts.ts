import { propertyOf } from '../../../lib/shared/objects';

interface CountParams {
  readonly params: { [at: number]: number };
}

interface Sized {
  readonly cols: number;
  readonly rows: number;
}

const largestCounts: Readonly<Record<string, (size: Sized) => number>> = {
  S: ({ rows }) => rows,
  T: ({ rows }) => rows,
  L: ({ rows }) => rows,
  M: ({ rows }) => rows,
  I: ({ cols }) => cols,
  Z: ({ cols }) => cols,
  b: ({ cols, rows }) => cols * rows,
};

export function limitCounts(terminal: Sized): void {
  const core = propertyOf(terminal, '_core');
  const register = propertyOf(core, 'registerCsiHandler');
  if (typeof register !== 'function') {
    return;
  }
  for (const [final, largest] of Object.entries(largestCounts)) {
    Reflect.apply(register, core, [
      { final },
      ({ params }: CountParams) => {
        params[0] = Math.min(params[0] ?? 0, largest(terminal));
        return false;
      },
    ]);
  }
}
