import { graphemes } from '../../../lib/page/graphemes';
import { metricsIn } from '../../../lib/page/textWidths';
import { cssOf, packedInkOf, packedOf, type Rgba } from './cellColors';
import { hasColorGlyph } from './glyphTiles';
import { offsetOf, runPadding, type RunAtlas } from './runAtlas';
import type { Shape } from './shapeLayer';
export { opaqueTile } from './tileBatches';

export const tileInkOf = (text: string, ink: string, ground: Rgba): number =>
  hasColorGlyph(text) ? 0 : packedInkOf(ink, ground);

export const ellipsis = '…';

export interface RowPaint {
  readonly rects: number[];
  readonly tiles: number[];
  readonly shapes?: Shape[];
}

export interface Ink {
  readonly start: number;
  readonly end: number;
  readonly ink: string;
}

export interface Range {
  readonly start: number;
  readonly end: number;
}

export interface RunLook {
  readonly ink: string;
  readonly ground: Rgba;
  readonly markInk: string;
  readonly markGround: Rgba;
  readonly markTop: number;
  readonly markHeight: number;
}

interface Strike {
  readonly rise: number;
  readonly thickness: number;
}

export interface Run {
  readonly text: string;
  readonly font: string;
  readonly x: number;
  readonly baseline: number;
  readonly inks: readonly Ink[];
  readonly marks?: readonly Range[];
  readonly strike?: Strike;
  readonly spacing?: number;
  readonly height?: number;
}

const noMarks: readonly Range[] = [];

function boundariesOf(
  length: number,
  inks: readonly Ink[],
  marks: readonly Range[],
): number[] {
  const cuts = new Set([0, length]);
  for (const { start, end } of [...inks, ...marks]) {
    cuts.add(Math.max(0, Math.min(length, start)));
    cuts.add(Math.max(0, Math.min(length, end)));
  }
  return [...cuts].toSorted((a, b) => a - b);
}

export function putRun(
  paint: RowPaint,
  runs: RunAtlas,
  scale: number,
  top: number,
  look: RunLook,
  {
    text,
    font,
    x,
    baseline,
    inks,
    marks = noMarks,
    strike,
    spacing = 0,
    height,
  }: Run,
): void {
  const cuts = boundariesOf(text.length, inks, marks);
  const topPixels = Math.round(top * scale);
  const shift = Math.round((top + baseline) * scale) - topPixels;
  for (let at = 0; at + 1 < cuts.length; at++) {
    const start = cuts[at] ?? 0;
    const end = cuts[at + 1] ?? start;
    if (end <= start) {
      continue;
    }
    const marked = marks.some((mark) => mark.start <= start && mark.end >= end);
    const ink = marked
      ? look.markInk
      : (inks.find((each) => each.start <= start && each.end > start)?.ink ??
        look.ink);
    const ground = marked ? look.markGround : look.ground;
    const piece = text.slice(start, end);
    const from =
      x * scale +
      (start === 0 ? 0 : runs.measure(text.slice(0, start), font, spacing));
    if (marked) {
      const markLeft = Math.round(from);
      const markTop = Math.round((top + look.markTop) * scale);
      const markWidth =
        Math.round(from + runs.measure(piece, font, spacing)) - markLeft;
      const markHeight =
        Math.round((top + look.markTop + look.markHeight) * scale) - markTop;
      if (paint.shapes !== undefined && paint.shapes.length > 0) {
        paint.shapes.push({
          kind: 'rect',
          x: markLeft,
          y: markTop,
          width: markWidth,
          height: markHeight,
          fill: look.markGround,
        });
      } else {
        paint.rects.push(
          markLeft,
          markTop,
          markWidth,
          markHeight,
          packedOf(look.markGround),
        );
      }
    }
    const strikeKey =
      strike === undefined ? '' : `${strike.rise},${strike.thickness}`;
    const style = {
      key: `${font}|${ink}|${ground.join(',')}|${shift}|${strikeKey}${spacing === 0 ? '' : `|${spacing}`}`,
      font,
      ink,
      ground: cssOf(ground),
      baseline: shift,
      ...(spacing !== 0 && { spacing }),
      ...(strike !== undefined && {
        strike: {
          top: shift - strike.rise - strike.thickness,
          thickness: strike.thickness,
        },
      }),
    };
    const pushTile = (segment: string, atX: number) => {
      const tile = runs.tile(segment, style, offsetOf(atX), height);
      if (tile !== undefined) {
        paint.tiles.push(
          Math.floor(atX) - runPadding,
          topPixels,
          tile.u,
          tile.v,
          tile.width,
          tile.height,
          packedOf(ground),
          tileInkOf(segment, ink, ground),
        );
      }
    };
    const maxWidth = runs.size - 2 * runPadding - 1;
    if (maxWidth <= 0 || runs.measure(piece, font, spacing) <= maxWidth) {
      pushTile(piece, from);
    } else {
      const clusters = Array.from(
        graphemes.segment(piece),
        ({ segment }) => segment,
      );
      let chunkFrom = from;
      let startCluster = 0;
      while (startCluster < clusters.length) {
        let low = startCluster + 1;
        let high = clusters.length;
        for (let step = 2; low < high; step *= 2) {
          const probe = Math.min(high, startCluster + step);
          const candidate = clusters.slice(startCluster, probe).join('');
          if (runs.measure(candidate, font, spacing) <= maxWidth) {
            low = probe;
          } else {
            high = probe - 1;
            break;
          }
        }
        while (low < high) {
          const middle = (low + high + 1) >> 1;
          const candidate = clusters.slice(startCluster, middle).join('');
          if (runs.measure(candidate, font, spacing) <= maxWidth) {
            low = middle;
          } else {
            high = middle - 1;
          }
        }
        const chunk = clusters.slice(startCluster, low).join('');
        pushTile(chunk, chunkFrom);
        if (low < clusters.length) {
          chunkFrom += runs.measure(chunk, font, spacing);
        }
        startCluster = low;
      }
    }
  }
}

export function fitted(
  atlas: Pick<RunAtlas, 'measure'>,
  text: string,
  font: string,
  room: number,
  spacing = 0,
): string {
  if (atlas.measure(text, font, spacing) <= room) {
    return text;
  }
  const characters = Array.from(
    graphemes.segment(text),
    ({ segment }) => segment,
  );
  let low = 0;
  let high = characters.length;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    const cut = characters.slice(0, middle).join('') + ellipsis;
    if (atlas.measure(cut, font, spacing) <= room) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low === 0 ? '' : characters.slice(0, low).join('') + ellipsis;
}

export function ascentOf(font: string): number {
  return Math.round(metricsIn(font, 'x')?.fontBoundingBoxAscent ?? 0);
}
