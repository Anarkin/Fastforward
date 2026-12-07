import type { Size } from '../../lib/shared/geometry';
import { cellReportOf, type CellReport } from '../shared/cellGrid';

export function cellReportWithin(
  screen: Size,
  cell: Size,
  page: Size,
  ratio: number,
): CellReport | undefined {
  const pixels = (length: number) => Math.round(length * ratio);
  return cellReportOf({
    cell: { width: pixels(cell.width), height: pixels(cell.height) },
    screen: { width: pixels(screen.width), height: pixels(screen.height) },
    page: { width: pixels(page.width), height: pixels(page.height) },
  });
}
