export type Rgba = readonly [number, number, number, number];

const transparent: Rgba = [0, 0, 0, 0];

const namedColors: Readonly<Record<string, Rgba>> = {
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  yellow: [255, 255, 0, 1],
  cyan: [0, 255, 255, 1],
  aqua: [0, 255, 255, 1],
  magenta: [255, 0, 255, 1],
  fuchsia: [255, 0, 255, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
  silver: [192, 192, 192, 1],
  maroon: [128, 0, 0, 1],
  olive: [128, 128, 0, 1],
  lime: [0, 255, 0, 1],
  teal: [0, 128, 128, 1],
  navy: [0, 0, 128, 1],
  purple: [128, 0, 128, 1],
  orange: [255, 165, 0, 1],
};

const hexColor = /^#([\da-f]+)$/;

const rgbColor = /^rgba?\(([^)]+)\)$/;

const hslColor = /^hsla?\(([^)]+)\)$/;

const spaceColor = /^color\(\s*[a-z][\w-]*\s+([^)]+)\)$/;

const tokenPattern = /(-?\d*\.?\d+(?:e[-+]?\d+)?)(deg|rad|grad|turn|%)?/gi;

interface ColorToken {
  readonly value: number;
  readonly unit: string;
}

function tokensOf(body: string): ColorToken[] {
  return Array.from(body.matchAll(tokenPattern), ([, raw, unit = '']) => ({
    value: Number(raw),
    unit: unit.toLowerCase(),
  }));
}

const clampedUnit = (value: number): number => Math.min(1, Math.max(0, value));

function alphaOf(token: ColorToken | undefined): number {
  if (token === undefined) {
    return 1;
  }
  return clampedUnit(token.unit === '%' ? token.value / 100 : token.value);
}

function parsedHex(digits: string): Rgba | undefined {
  if (digits.length === 3 || digits.length === 4) {
    const channel = (at: number) =>
      Number.parseInt(digits[at] + digits[at], 16);
    return [
      channel(0),
      channel(1),
      channel(2),
      digits.length === 4 ? channel(3) / 255 : 1,
    ];
  }
  if (digits.length === 6 || digits.length === 8) {
    const channel = (at: number) =>
      Number.parseInt(digits.slice(at, at + 2), 16);
    return [
      channel(0),
      channel(2),
      channel(4),
      digits.length === 8 ? channel(6) / 255 : 1,
    ];
  }
  return undefined;
}

function hueDegrees({ value, unit }: ColorToken): number {
  const degrees =
    unit === 'rad'
      ? (value * 180) / Math.PI
      : unit === 'grad'
        ? value * 0.9
        : unit === 'turn'
          ? value * 360
          : value;
  return ((degrees % 360) + 360) % 360;
}

function parsedHsl(body: string): Rgba | undefined {
  const tokens = tokensOf(body);
  if (tokens.length < 3) {
    return undefined;
  }
  const hue = hueDegrees(tokens[0]);
  const saturation = clampedUnit(tokens[1].value / 100);
  const lightness = clampedUnit(tokens[2].value / 100);
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const sector = hue / 60;
  const second = chroma * (1 - Math.abs((sector % 2) - 1));
  const base = lightness - chroma / 2;
  const [red, green, blue] =
    sector < 1
      ? [chroma, second, 0]
      : sector < 2
        ? [second, chroma, 0]
        : sector < 3
          ? [0, chroma, second]
          : sector < 4
            ? [0, second, chroma]
            : sector < 5
              ? [second, 0, chroma]
              : [chroma, 0, second];
  return [
    (red + base) * 255,
    (green + base) * 255,
    (blue + base) * 255,
    alphaOf(tokens[3]),
  ];
}

const rgbChannel = (token: ColorToken): number =>
  token.unit === '%' ? (token.value * 255) / 100 : token.value;

function parsedRgb(body: string): Rgba | undefined {
  const tokens = tokensOf(body);
  if (tokens.length < 3) {
    return undefined;
  }
  return [
    rgbChannel(tokens[0]),
    rgbChannel(tokens[1]),
    rgbChannel(tokens[2]),
    alphaOf(tokens[3]),
  ];
}

const spaceChannel = (token: ColorToken): number =>
  token.unit === '%' ? (token.value * 255) / 100 : token.value * 255;

function parsedSpace(body: string): Rgba | undefined {
  const tokens = tokensOf(body);
  if (tokens.length < 3) {
    return undefined;
  }
  return [
    spaceChannel(tokens[0]),
    spaceChannel(tokens[1]),
    spaceChannel(tokens[2]),
    alphaOf(tokens[3]),
  ];
}

export function tryParsedColor(css: string): Rgba | undefined {
  const text = css.trim().toLowerCase();
  if (text === '' || text === 'transparent') {
    return transparent;
  }
  if (Object.hasOwn(namedColors, text)) {
    return namedColors[text];
  }
  const hex = hexColor.exec(text);
  if (hex !== null) {
    return parsedHex(hex[1]);
  }
  const rgb = rgbColor.exec(text);
  if (rgb !== null) {
    return parsedRgb(rgb[1]);
  }
  const hsl = hslColor.exec(text);
  if (hsl !== null) {
    return parsedHsl(hsl[1]);
  }
  const space = spaceColor.exec(text);
  if (space !== null) {
    return parsedSpace(space[1]);
  }
  return undefined;
}

export function parsedColor(css: string): Rgba {
  return tryParsedColor(css) ?? transparent;
}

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
