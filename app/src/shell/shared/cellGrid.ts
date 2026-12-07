import { ownPropertyOf } from '../../lib/shared/objects';

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface CellReport {
  readonly cell: Size;
  readonly screen: Size;
  readonly page: Size;
}

export interface CellGrid {
  readonly cell: Size;
  readonly around: Size;
  readonly scale: number;
}

const mostPixels = 1 << 16;

const pixelsOf = (value: unknown): number | undefined =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value < mostPixels
    ? value
    : undefined;

function sizeOf(value: unknown): Size | undefined {
  const width = pixelsOf(ownPropertyOf(value, 'width'));
  const height = pixelsOf(ownPropertyOf(value, 'height'));
  return width === undefined || height === undefined
    ? undefined
    : { width, height };
}

export function cellReportOf(value: unknown): CellReport | undefined {
  const cell = sizeOf(ownPropertyOf(value, 'cell'));
  const screen = sizeOf(ownPropertyOf(value, 'screen'));
  const page = sizeOf(ownPropertyOf(value, 'page'));
  return cell === undefined || screen === undefined || page === undefined
    ? undefined
    : { cell, screen, page };
}

const hair = 1e-9;

export const pagePixels = (client: number, scale: number): number =>
  Math.ceil(Math.ceil(client / scale - hair) * scale - hair);

export function gridAround(
  { cell, screen, page }: CellReport,
  scale = 1,
): CellGrid | undefined {
  const around = {
    width: page.width - screen.width,
    height: page.height - screen.height,
  };
  return around.width < 0 || around.height < 0
    ? undefined
    : { cell, around, scale };
}
