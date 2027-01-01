import { sameColor, type Rgb } from './cursorPixels';
import { screenshotPixels } from './screenshotPixels';

interface PixelSample {
  readonly x: number;
  readonly y: number;
  readonly before: Rgb;
  readonly without: Rgb;
}

interface ScreenshotDiff {
  readonly size:
    | readonly [number, number]
    | readonly [readonly [number, number], readonly [number, number]];
  readonly sizeMismatch: boolean;
  readonly changed: number;
  readonly maxChannelDiff: number;
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  } | null;
  readonly samples: readonly PixelSample[];
}

export function screenshotDiff(
  before: Buffer,
  without: Buffer,
): ScreenshotDiff {
  const first = screenshotPixels(before);
  const second = screenshotPixels(without);
  if (first.width !== second.width || first.height !== second.height) {
    return {
      size: [
        [first.width, first.height],
        [second.width, second.height],
      ],
      sizeMismatch: true,
      changed: 0,
      maxChannelDiff: 0,
      box: null,
      samples: [],
    };
  }
  let changed = 0;
  let maxChannelDiff = 0;
  let left = Number.POSITIVE_INFINITY;
  let top = Number.POSITIVE_INFINITY;
  let right = -1;
  let bottom = -1;
  const samples: PixelSample[] = [];
  for (let y = 0; y < first.height; y++) {
    for (let x = 0; x < first.width; x++) {
      const at = (y * first.width + x) * 4;
      const beforeRgb: Rgb = [
        first.bgra[at + 2] ?? 0,
        first.bgra[at + 1] ?? 0,
        first.bgra[at] ?? 0,
      ];
      const withoutRgb: Rgb = [
        second.bgra[at + 2] ?? 0,
        second.bgra[at + 1] ?? 0,
        second.bgra[at] ?? 0,
      ];
      const channelDiff = Math.max(
        Math.abs(beforeRgb[0] - withoutRgb[0]),
        Math.abs(beforeRgb[1] - withoutRgb[1]),
        Math.abs(beforeRgb[2] - withoutRgb[2]),
      );
      if (channelDiff > maxChannelDiff) {
        maxChannelDiff = channelDiff;
      }
      if (!sameColor(beforeRgb, withoutRgb)) {
        changed += 1;
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
        if (samples.length < 6) {
          samples.push({ x, y, before: beforeRgb, without: withoutRgb });
        }
      }
    }
  }
  return {
    size: [first.width, first.height],
    sizeMismatch: false,
    changed,
    maxChannelDiff,
    box:
      changed === 0
        ? null
        : { x: left, y: top, width: right - left, height: bottom - top },
    samples,
  };
}
