import {
  appIconDrawing,
  appIconGradients,
  appIconGradientSampler,
} from '../../shell/page/appIconDrawing';

function channelWithin(actual: number, one: number, other: number): boolean {
  return (
    actual >= Math.floor(Math.min(one, other)) - 3 &&
    actual <= Math.ceil(Math.max(one, other)) + 3
  );
}

export function mismatchedAppIconRows(
  size: number,
  rows: readonly number[],
  pixels: readonly string[],
): {
  readonly row: number;
  readonly pixel: string;
  readonly expected: readonly number[];
}[] {
  const drawing = appIconDrawing(size);
  const gradients = appIconGradients(drawing);
  const sky = appIconGradientSampler(gradients.sky);
  const back = appIconGradientSampler(gradients.back);
  const front = appIconGradientSampler(gradients.front);
  return rows.flatMap((row, index) => {
    const pixel = pixels[index] ?? '';
    const [r = -1, g = -1, b = -1, a = -1] = pixel.split(',').map(Number);
    const band =
      row < drawing.tabTop ? sky : row < drawing.frontTop ? back : front;
    const [loR, loG, loB] = band(row);
    const [hiR, hiG, hiB] = band(row + 1);
    return a === 255 &&
      channelWithin(r, loR, hiR) &&
      channelWithin(g, loG, hiG) &&
      channelWithin(b, loB, hiB)
      ? []
      : [{ row, pixel, expected: band(row + 0.5).map(Math.round) }];
  });
}
