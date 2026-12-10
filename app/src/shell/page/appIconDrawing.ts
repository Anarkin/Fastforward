export const appIconColors = {
  sky: '#1F70E1',
  skyHorizon: '#0B3E9E',
  backTop: '#E68E08',
  backMid: '#DA7D06',
  backCrease: '#B76205',
  frontRim: '#FFE67D',
  frontTop: '#FFD533',
  frontBottom: '#F1B927',
} as const;

interface AppIconStop {
  readonly offset: number;
  readonly color: string;
}

export interface AppIconGradient {
  readonly from: number;
  readonly to: number;
  readonly stops: readonly AppIconStop[];
}

const skyGradientStart = 0.27;
const backCreaseStart = 0.72;
const frontRimEnd = 0.08;

const drawnSize = 480;

const drawn = {
  tabTop: 134,
  tabEnd: 198,
  cornerControl: 212,
  cornerEnd: { x: 221, y: 146 },
  stepEnd: 254,
  backTop: 190,
  frontTop: 254,
} as const;

export interface AppIconDrawing {
  readonly size: number;
  readonly tabTop: number;
  readonly tabEnd: number;
  readonly cornerControl: number;
  readonly cornerEnd: { readonly x: number; readonly y: number };
  readonly stepEnd: number;
  readonly backTop: number;
  readonly frontTop: number;
}

export function appIconDrawing(size = drawnSize): AppIconDrawing {
  const scale = size / drawnSize;
  const tabTop = Math.max(1, Math.round(drawn.tabTop * scale));
  const backTop = Math.max(tabTop + 1, Math.round(drawn.backTop * scale));
  const frontTop = Math.max(backTop + 1, Math.round(drawn.frontTop * scale));
  const bend =
    (drawn.cornerEnd.y - drawn.tabTop) / (drawn.backTop - drawn.tabTop);
  return {
    size,
    tabTop,
    tabEnd: drawn.tabEnd * scale,
    cornerControl: drawn.cornerControl * scale,
    cornerEnd: {
      x: drawn.cornerEnd.x * scale,
      y: tabTop + bend * (backTop - tabTop),
    },
    stepEnd: drawn.stepEnd * scale,
    backTop,
    frontTop,
  };
}

function written(length: number): string {
  return String(Number(length.toFixed(3)));
}

function rgbOf(hex: string): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff];
}

export function appIconGradients(drawing: AppIconDrawing): {
  readonly sky: AppIconGradient;
  readonly back: AppIconGradient;
  readonly front: AppIconGradient;
} {
  return {
    sky: {
      from: 0,
      to: drawing.backTop,
      stops: [
        { offset: 0, color: appIconColors.sky },
        { offset: skyGradientStart, color: appIconColors.sky },
        { offset: 1, color: appIconColors.skyHorizon },
      ],
    },
    back: {
      from: drawing.tabTop,
      to: drawing.frontTop,
      stops: [
        { offset: 0, color: appIconColors.backTop },
        { offset: backCreaseStart, color: appIconColors.backMid },
        { offset: 1, color: appIconColors.backCrease },
      ],
    },
    front: {
      from: drawing.frontTop,
      to: drawing.size,
      stops: [
        { offset: 0, color: appIconColors.frontRim },
        { offset: frontRimEnd, color: appIconColors.frontTop },
        { offset: 1, color: appIconColors.frontBottom },
      ],
    },
  };
}

export function appIconGradientSampler(
  gradient: AppIconGradient,
): (y: number) => readonly [number, number, number] {
  const stops = gradient.stops.map(({ offset, color }) => ({
    offset,
    rgb: rgbOf(color),
  }));
  const first = stops[0];
  const last = stops.at(-1);
  if (first === undefined || last === undefined) {
    return () => [0, 0, 0];
  }
  const span = gradient.to - gradient.from;
  return (y) => {
    const position =
      span <= 0 ? 0 : Math.min(1, Math.max(0, (y - gradient.from) / span));
    if (position <= first.offset) {
      return first.rgb;
    }
    for (let index = 1; index < stops.length; index++) {
      const end = stops[index];
      const start = stops[index - 1];
      if (end !== undefined && start !== undefined && position <= end.offset) {
        const range = end.offset - start.offset;
        const share = range <= 0 ? 0 : (position - start.offset) / range;
        return [
          start.rgb[0] + (end.rgb[0] - start.rgb[0]) * share,
          start.rgb[1] + (end.rgb[1] - start.rgb[1]) * share,
          start.rgb[2] + (end.rgb[2] - start.rgb[2]) * share,
        ];
      }
    }
    return last.rgb;
  };
}

export function folderBackOutline(drawing: AppIconDrawing): string {
  const { size, tabTop, tabEnd, cornerControl, cornerEnd, stepEnd, backTop } =
    drawing;
  return [
    `M0 ${written(tabTop)}`,
    `H${written(tabEnd)}`,
    `Q${written(cornerControl)} ${written(tabTop)} ${written(cornerEnd.x)} ${written(cornerEnd.y)}`,
    `L${written(stepEnd)} ${written(backTop)}`,
    `H${written(size)}`,
    `V${written(size)}`,
    'H0',
    'Z',
  ].join(' ');
}
