type Triple = readonly [number, number, number];

const channel =
  /^(none|[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)(%|deg|rad|grad|turn)?$/i;

const degreesOf: Readonly<Record<string, number>> = {
  rad: 180 / Math.PI,
  grad: 0.9,
  turn: 360,
};

const labColor = /^(oklab|oklch|lab|lch)\(([^)]+)\)$/;

const full = {
  oklab: [1, 0.4, 0.4],
  oklch: [1, 0.4, 1],
  lab: [100, 125, 125],
  lch: [100, 150, 1],
} as const;

const times = (rows: readonly Triple[], [x, y, z]: Triple): Triple => {
  const [a, b, c] = rows.map(([p, q, r]) => p * x + q * y + r * z);
  return [a ?? 0, b ?? 0, c ?? 0];
};

const oklabToCone: readonly Triple[] = [
  [1, 0.3963377774, 0.2158037573],
  [1, -0.1055613458, -0.0638541728],
  [1, -0.0894841775, -1.291485548],
];

const coneToLinear: readonly Triple[] = [
  [4.0767416621, -3.3077115913, 0.2309699292],
  [-1.2684380046, 2.6097574011, -0.3413193965],
  [-0.0041960863, -0.7034186147, 1.707614701],
];

const d50ToLinear: readonly Triple[] = [
  [3.1341358529, -1.6173863321, -0.4906619461],
  [-0.9787954765, 1.9162543773, 0.0334427265],
  [0.0719553803, -0.2289768264, 1.4053860351],
];

const white: Triple = [0.9642956764, 1, 0.8251046025];

const cubed = (value: number): number =>
  value ** 3 > 216 / 24389 ? value ** 3 : (116 * value - 16) / (24389 / 27);

function linearOfLab([light, a, b]: Triple): Triple {
  const y = (light + 16) / 116;
  return times(d50ToLinear, [
    cubed(y + a / 500) * white[0],
    cubed(y) * white[1],
    cubed(y - b / 200) * white[2],
  ]);
}

function linearOfOklab(color: Triple): Triple {
  const [l, m, s] = times(oklabToCone, color);
  return times(coneToLinear, [l ** 3, m ** 3, s ** 3]);
}

const shownChannel = (linear: number): number => {
  const held = Math.min(1, Math.max(0, linear));
  return (
    255 * (held <= 0.0031308 ? 12.92 * held : 1.055 * held ** (1 / 2.4) - 0.055)
  );
};

function valueOf(token: string | undefined, whole: number): number {
  const [, digits = '', unit = ''] = channel.exec(token ?? '') ?? [];
  if (digits === '') {
    return Number.NaN;
  }
  const value = digits.toLowerCase() === 'none' ? 0 : Number(digits);
  return unit === '%'
    ? (value / 100) * whole
    : value * (degreesOf[unit.toLowerCase()] ?? 1);
}

export function parsedLab(
  css: string,
): readonly [number, number, number, number] | undefined {
  const [, space, body = ''] = labColor.exec(css) ?? [];
  if (
    space !== 'oklab' &&
    space !== 'oklch' &&
    space !== 'lab' &&
    space !== 'lch'
  ) {
    return undefined;
  }
  const [channels = '', alpha = '1'] = body.split('/');
  const tokens = channels.trim().split(/\s+/);
  const [light, second, third] = full[space].map((whole, at) =>
    valueOf(tokens[at], whole),
  );
  const opacity = valueOf(alpha.trim(), 1);
  if (
    light === undefined ||
    second === undefined ||
    third === undefined ||
    tokens.length !== 3 ||
    [light, second, third, opacity].some(Number.isNaN)
  ) {
    return undefined;
  }
  const turned = (third * Math.PI) / 180;
  const color: Triple =
    space === 'oklch' || space === 'lch'
      ? [light, second * Math.cos(turned), second * Math.sin(turned)]
      : [light, second, third];
  const [red, green, blue] = (
    space === 'oklab' || space === 'oklch' ? linearOfOklab : linearOfLab
  )(color);
  return [
    shownChannel(red),
    shownChannel(green),
    shownChannel(blue),
    Math.min(1, Math.max(0, opacity)),
  ];
}
