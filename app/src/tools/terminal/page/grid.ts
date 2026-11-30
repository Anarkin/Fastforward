export interface Box {
  readonly width: number;
  readonly height: number;
}

export interface Grid {
  readonly columns: number;
  readonly rows: number;
}

const slack = 0.05;

export function gridWithin(
  screen: Box,
  cell: Box,
  grid: Grid,
  ratio: number,
  over = slack,
): Grid {
  const wholeCells = (room: number, size: number, had: number) =>
    size > 0
      ? Math.max(
          1,
          Math.floor(
            Math.round(room * ratio) / Math.round(size * ratio) + over,
          ),
        )
      : had;
  return {
    columns: wholeCells(screen.width, cell.width, grid.columns),
    rows: wholeCells(screen.height, cell.height, grid.rows),
  };
}
