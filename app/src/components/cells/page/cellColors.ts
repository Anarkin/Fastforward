import {
  parsedColor,
  tryParsedColor,
  type Rgba,
} from '../../../lib/shared/cssColor';

export { parsedColor, tryParsedColor, type Rgba };

export function over(base: Rgba, layer: Rgba): Rgba {
  const alpha = layer[3];
  return [
    Math.round(base[0] + (layer[0] - base[0]) * alpha),
    Math.round(base[1] + (layer[1] - base[1]) * alpha),
    Math.round(base[2] + (layer[2] - base[2]) * alpha),
    1,
  ];
}

const byte = 255;

export function filled(base: Rgba, layer: Rgba): Rgba {
  const share = layer[3];
  const kept = (byte - Math.round(share * byte)) / byte;
  const blended = (under: number, above: number) =>
    Math.round(Math.round(above * share) + under * kept);
  return [
    blended(base[0], layer[0]),
    blended(base[1], layer[1]),
    blended(base[2], layer[2]),
    1,
  ];
}

export const cssOf = ([red, green, blue]: Rgba): string =>
  `rgb(${red} ${green} ${blue})`;

const byteOf = (part: number): number =>
  Math.min(byte, Math.max(0, Math.trunc(part)));

export const packedOf = ([red, green, blue]: Rgba): number =>
  ((255 << 24) | (byteOf(blue) << 16) | (byteOf(green) << 8) | byteOf(red)) >>>
  0;

export function packedInkOf(ink: string, ground: Rgba): number {
  const parsed = tryParsedColor(ink);
  return parsed === undefined ? 0 : packedOf(over(ground, parsed));
}

export interface BlendColor {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
}

export const blendConstantOf = (packed: number): BlendColor => ({
  r: (packed & byte) / byte,
  g: ((packed >>> 8) & byte) / byte,
  b: ((packed >>> 16) & byte) / byte,
  a: 1,
});
