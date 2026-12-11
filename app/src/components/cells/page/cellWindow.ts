export interface CellWindow {
  readonly row: number;
  readonly rows: number;
  readonly column: number;
  readonly columns: number;
}

interface Block {
  readonly left: number;
  readonly top: number;
  readonly rows: number;
  readonly columns: number;
}

interface Cell {
  readonly advance: number;
  readonly rowHeight: number;
}

interface Shown {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function inSight(
  from: number,
  size: number,
  count: number,
  start: number,
  end: number,
): { readonly first: number; readonly last: number } | undefined {
  const first = Math.max(0, Math.floor((start - from) / size));
  const last = Math.min(count, Math.ceil((end - from) / size));
  return last > first ? { first, last } : undefined;
}

function boundedSpan(
  first: number,
  last: number,
  total: number,
  margin: number,
  limit: number | undefined,
): { readonly start: number; readonly count: number } {
  const visible = last - first;
  const clampedMargin =
    limit === undefined
      ? margin
      : Math.max(0, Math.min(margin, Math.floor((limit - visible) / 2)));
  const start = Math.max(0, first - clampedMargin);
  const end = Math.min(total, last + clampedMargin);
  const count = end - start;
  return {
    start,
    count: limit === undefined ? count : Math.min(count, Math.max(1, limit)),
  };
}

export function cellWindow(
  block: Block,
  { advance, rowHeight }: Cell,
  shown: Shown,
  margin: { readonly rows: number; readonly columns: number },
  limit?: { readonly rows: number; readonly columns: number },
): CellWindow | undefined {
  const down = inSight(
    block.top,
    rowHeight,
    block.rows,
    shown.top,
    shown.bottom,
  );
  const across = inSight(
    block.left,
    advance,
    block.columns,
    shown.left,
    shown.right,
  );
  if (down === undefined || across === undefined) {
    return undefined;
  }
  const rows = boundedSpan(
    down.first,
    down.last,
    block.rows,
    margin.rows,
    limit?.rows,
  );
  const columns = boundedSpan(
    across.first,
    across.last,
    block.columns,
    margin.columns,
    limit?.columns,
  );
  return {
    row: rows.start,
    rows: rows.count,
    column: columns.start,
    columns: columns.count,
  };
}

export function holds(
  drawn: CellWindow | undefined,
  block: Block,
  { advance, rowHeight }: Cell,
  shown: Shown,
): boolean {
  if (drawn === undefined) {
    return false;
  }
  const down = inSight(
    block.top,
    rowHeight,
    block.rows,
    shown.top,
    shown.bottom,
  );
  const across = inSight(
    block.left,
    advance,
    block.columns,
    shown.left,
    shown.right,
  );
  return (
    down !== undefined &&
    across !== undefined &&
    down.first >= drawn.row &&
    down.last <= drawn.row + drawn.rows &&
    across.first >= drawn.column &&
    across.last <= drawn.column + drawn.columns
  );
}
