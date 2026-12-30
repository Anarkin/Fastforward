import {
  cssOf,
  filled,
  packedOf,
} from '../../../components/cells/page/cellColors';
import type {
  ListView,
  RowRecord,
} from '../../../components/cells/page/listCanvas';
import {
  ellipsis,
  fitted,
  opaqueTile,
  putRun,
  type RowPaint,
} from '../../../components/cells/page/runText';
import type { FindRange } from '../../../lib/shared/textMatches';
import type { CutCell, LinePointed } from './lineRecords';
import type { PaneLooks } from './paneLooks';
import type { TileCheck, TileLooks } from './tileProbes';
import type { TileLook } from './tileLooks';
import { pushOutline } from './rowOutline';
import { strokeTick } from './checkTick';
import { laidOut } from '../../../lib/page/pixelBoxes';

export interface TilePicture {
  readonly image: HTMLImageElement | ImageBitmap;
  readonly key: string;
  readonly width: number;
  readonly height: number;
}

export interface SeenTile {
  readonly index: number;
  readonly key: string;
  readonly name: string;
  readonly drawn: string;
  readonly size: string;
  readonly date: string;
  readonly classes: readonly string[];
  readonly picture: 'thumbnail' | 'system' | 'generic' | 'none';
  readonly pictureUrl: string | undefined;
  readonly pictureWidth: number;
  readonly pictureHeight: number;
  readonly picturePixels: number;
  readonly check: 'none' | 'empty' | 'checked';
  readonly cut: readonly CutCell[];
  readonly found: readonly string[];
  readonly ground: string;
  readonly ink: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly checkLeft: number;
  readonly checkTop: number;
  readonly checkSize: number;
}

export interface TileRecord extends RowRecord {
  readonly seen: readonly Omit<SeenTile, 'top'>[];
}

export interface ShownTile {
  readonly look: TileLook;
  readonly index: number;
  readonly picture: TilePicture | undefined;
  readonly pictureKind: SeenTile['picture'];
}

function shownRanges(
  ranges: readonly FindRange[],
  shown: string,
): readonly FindRange[] {
  const length = shown.endsWith(ellipsis)
    ? shown.length - ellipsis.length
    : shown.length;
  return ranges.flatMap((range) =>
    range.start < length
      ? [{ start: range.start, end: Math.min(range.end, length) }]
      : [],
  );
}

export function tileRowRecordOf({
  tiles,
  top,
  pointed,
  looks,
  tileLooks,
  view,
  sign,
}: {
  readonly tiles: readonly ShownTile[];
  readonly top: number;
  readonly pointed: LinePointed | undefined;
  readonly looks: PaneLooks;
  readonly tileLooks: TileLooks;
  readonly view: ListView;
  readonly sign: string;
}): TileRecord {
  const { runs, scale, pixelWidth } = view;
  const shapes: NonNullable<RowPaint['shapes']> = [];
  const paint: RowPaint = { rects: [], tiles: [], shapes };
  const topPixels = Math.round(top * scale);
  const heightPixels = Math.round((top + tileLooks.height) * scale) - topPixels;
  paint.rects.push(
    0,
    topPixels,
    pixelWidth,
    heightPixels,
    packedOf(looks.ground),
  );
  const radius = looks.rowRadius * scale;
  const fontScale = scale / looks.textScale;
  const font = `${looks.font.weight} ${looks.font.size * fontScale}px ${looks.font.family}`;
  const spacing = looks.spacing * fontScale;
  const seen: Omit<SeenTile, 'top'>[] = [];
  tiles.forEach(({ look, index, picture, pictureKind }, column) => {
    const left = column * tileLooks.width;
    const leftPixels = Math.round(left * scale);
    const widthPixels =
      Math.round((left + tileLooks.width) * scale) - leftPixels;
    const isPointed = pointed?.index === index;
    const inks = tileLooks.inksOf(
      look.classes,
      isPointed,
      isPointed && pointed.overCheck,
    );
    const { ground } = inks;
    const groundCss = cssOf(ground);
    const tinted =
      ground[0] !== looks.ground[0] ||
      ground[1] !== looks.ground[1] ||
      ground[2] !== looks.ground[2] ||
      ground[3] !== looks.ground[3];
    if (radius > 0 && tinted) {
      shapes.push({
        kind: 'rounded',
        x: leftPixels,
        y: topPixels,
        width: widthPixels,
        height: heightPixels,
        radius,
        fill: ground,
      });
    } else {
      paint.rects.push(
        leftPixels,
        topPixels,
        widthPixels,
        heightPixels,
        packedOf(ground),
      );
    }
    if (look.classes.split(' ').includes('group-start')) {
      const dividerHeight = Math.max(1, Math.round(looks.hairline * scale));
      const dividerColor = filled(ground, looks.border);
      if (radius > 0 && tinted) {
        const inset = Math.min(Math.round(radius), Math.floor(widthPixels / 2));
        if (widthPixels > 2 * inset) {
          shapes.push({
            kind: 'rect',
            x: leftPixels + inset,
            y: topPixels,
            width: widthPixels - 2 * inset,
            height: dividerHeight,
            fill: dividerColor,
          });
        }
      } else {
        paint.rects.push(
          leftPixels,
          topPixels,
          widthPixels,
          dividerHeight,
          packedOf(dividerColor),
        );
      }
    }
    pushOutline(
      paint.rects,
      inks.outline,
      {
        left: leftPixels,
        top: topPixels,
        width: widthPixels,
        height: heightPixels,
      },
      scale,
      shapes,
      radius,
    );
    if (picture !== undefined) {
      const box = tileLooks.thumbnail;
      const across = Math.min(picture.width, box.width);
      const down = Math.min(picture.height, box.height);
      const x = left + box.left + (box.width - across) / 2;
      const y = box.top + (box.height - down) / 2;
      const xPixels = Math.round(x * scale);
      const widthOf = Math.round((x + across) * scale) - xPixels;
      const yPixels = Math.round(y * scale);
      const heightOf = Math.round((y + down) * scale) - yPixels;
      const thumbRadius =
        pictureKind === 'thumbnail'
          ? Math.min(radius, widthOf / 2, heightOf / 2)
          : 0;
      const tile = runs.painted(
        `picture|${picture.key}|${widthOf}|${heightOf}|${inks.thumbnailOpacity}|${thumbRadius}|${groundCss}`,
        widthOf,
        groundCss,
        (context) => {
          context.save();
          if (thumbRadius > 0) {
            context.beginPath();
            context.roundRect(0, 0, widthOf, heightOf, thumbRadius);
            context.clip();
          }
          context.globalAlpha = inks.thumbnailOpacity;
          context.imageSmoothingQuality = 'high';
          context.drawImage(picture.image, 0, 0, widthOf, heightOf);
          context.restore();
        },
        Math.min(heightOf, runs.tileHeight),
      );
      if (tile !== undefined) {
        paint.tiles.push(
          xPixels,
          topPixels + yPixels,
          tile.u,
          tile.v,
          tile.width,
          tile.height,
          packedOf(ground),
          0,
        );
      }
    }
    const { check } = inks;
    if (check !== undefined && !look.up) {
      const box = tileLooks.check;
      const x = Math.round((left + box.left) * scale);
      const size = Math.round((left + box.left + box.width) * scale) - x;
      const y = Math.round(box.top * scale);
      const ring = Math.max(1, Math.round(looks.hairline * scale));
      const checkSize = size + 2 * ring;
      const checkHeight = Math.min(checkSize, runs.tileHeight);
      const tile = runs.painted(
        `tile-check|${size}|${ring}|${scale}|${checkKey(check)}`,
        checkSize,
        undefined,
        (context) => drawCheck(context, check, size, ring, scale),
        checkHeight,
      );
      if (tile !== undefined) {
        paint.tiles.push(
          x - ring,
          topPixels + y - ring,
          tile.u,
          tile.v,
          tile.width,
          tile.height,
          packedOf(ground),
          opaqueTile,
        );
      }
    }
    const runLook = {
      ink: inks.ink,
      ground,
      markInk: looks.markInk,
      markGround: looks.markGround,
      markTop: looks.markTop,
      markHeight: looks.markHeight,
    };
    const textHeight = Math.min(
      Math.ceil(looks.height * scale) + 1,
      runs.tileHeight,
    );
    const found: string[] = [];
    const room = tileLooks.width - 2 * tileLooks.padding;
    const measured = (text: string) =>
      text === '' ? 0 : runs.measure(text, font, spacing) / scale;
    const put = (
      text: string,
      x: number,
      lineTop: number,
      ink: string,
      ranges: readonly FindRange[],
    ) => {
      if (text === '') {
        return;
      }
      const marks = shownRanges(ranges, text);
      found.push(...marks.map((range) => text.slice(range.start, range.end)));
      putRun(paint, runs, scale, top + lineTop, runLook, {
        text,
        font,
        x: (laidOut(x * scale) + view.shiftX) / scale,
        baseline: tileLooks.baseline,
        inks: [{ start: 0, end: text.length, ink }],
        marks,
        spacing,
        height: textHeight,
      });
    };
    const fit = (text: string, width: number) =>
      measured(text) <= width
        ? text
        : fitted(runs, text, font, Math.max(0, width) * scale, spacing);
    const extension = fit(look.extension, room);
    const extensionWidth = measured(extension);
    const cut = measured(look.base) + extensionWidth > room;
    const base = !cut
      ? look.base
      : fitted(
          runs,
          look.base,
          font,
          Math.max(0, room - extensionWidth) * scale,
          spacing,
        );
    const nameInk = look.up
      ? inks.ink
      : tileLooks.nameInkOf(look.classes, look.nameClass, look.nameColor);
    const baseWidth = measured(base);
    const nameLeft =
      left + tileLooks.padding + (room - baseWidth - extensionWidth) / 2;
    put(base, nameLeft, tileLooks.nameTop, nameInk, look.baseFound);
    put(
      extension,
      nameLeft + baseWidth,
      tileLooks.nameTop,
      nameInk,
      look.extensionFound,
    );
    const cutParts: CutCell[] = [];
    if (base !== look.base || extension !== look.extension) {
      cutParts.push('name');
    }
    const centered = (
      part: 'size' | 'date',
      text: string,
      lineTop: number,
      ink: string,
    ) => {
      const shown = fit(text, room);
      if (shown !== text) {
        cutParts.push(part);
      }
      put(
        shown,
        left + tileLooks.padding + (room - measured(shown)) / 2,
        lineTop,
        ink,
        [],
      );
    };
    centered(
      'size',
      look.size,
      tileLooks.sizeTop,
      look.counting ? inks.counting : inks.ink,
    );
    centered('date', look.date, tileLooks.dateTop, inks.ink);
    seen.push({
      index,
      key: look.key,
      name: `${look.base}${look.extension}`,
      drawn: `${base}${extension}`,
      size: look.size,
      date: look.date,
      classes: [...look.classes.split(' '), ...(isPointed ? ['pointed'] : [])],
      picture: pictureKind,
      pictureUrl: picture?.key,
      pictureWidth: picture?.width ?? 0,
      pictureHeight: picture?.height ?? 0,
      picturePixels: picture === undefined ? 0 : pixelWidthOf(picture.image),
      check:
        check === undefined || look.up
          ? 'none'
          : check.tick === undefined
            ? 'empty'
            : 'checked',
      cut: cutParts,
      found,
      ground: groundCss,
      ink: inks.ink,
      left,
      width: tileLooks.width,
      height: tileLooks.height,
      checkLeft: tileLooks.check.left,
      checkTop: tileLooks.check.top,
      checkSize: tileLooks.check.width,
    });
  });
  return { sign, ...paint, seen };
}

const pixelWidthOf = (image: HTMLImageElement | ImageBitmap): number =>
  'naturalWidth' in image ? image.naturalWidth : image.width;

function checkKey(check: TileCheck): string {
  return [
    check.ring,
    check.edge,
    check.fill,
    check.tick ?? [],
    [check.thickness, check.radius, check.ringRadius],
  ]
    .map((color) => color.join(','))
    .join('|');
}

function drawCheck(
  context: OffscreenCanvasRenderingContext2D,
  check: TileCheck,
  size: number,
  ring: number,
  scale: number,
): void {
  const outer = size + 2 * ring;
  const ringR = Math.min(check.ringRadius * scale, outer / 2);
  const r = Math.min(check.radius * scale, size / 2);
  context.fillStyle = cssOf(check.ring);
  context.beginPath();
  context.roundRect(0, 0, outer, outer, ringR);
  context.fill();
  if (check.thickness > 0) {
    const stroke = Math.max(1, Math.floor(check.thickness * scale + 1e-6));
    context.fillStyle = cssOf(check.edge);
    context.beginPath();
    context.roundRect(ring, ring, size, size, r);
    context.fill();
    context.fillStyle = cssOf(check.fill);
    context.beginPath();
    context.roundRect(
      ring + stroke,
      ring + stroke,
      size - 2 * stroke,
      size - 2 * stroke,
      Math.max(0, r - stroke),
    );
    context.fill();
  } else {
    context.fillStyle = cssOf(check.fill);
    context.beginPath();
    context.roundRect(ring, ring, size, size, r);
    context.fill();
  }
  if (check.tick === undefined) {
    return;
  }
  strokeTick(context, { left: ring, top: ring, size }, check.tick);
}
