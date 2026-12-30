import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import { packedOf } from '../../../../../components/cells/page/cellColors';
import type { ListView } from '../../../../../components/cells/page/listCanvas';
import type { RunAtlas } from '../../../../../components/cells/page/runAtlas';
import { opaqueTile } from '../../../../../components/cells/page/runText';
import type { PaneLooks } from '../../../../../tools/commander/page/paneLooks';
import type { TileLooks } from '../../../../../tools/commander/page/tileProbes';
import {
  tileRowRecordOf,
  type ShownTile,
} from '../../../../../tools/commander/page/tileRecords';

interface PaintedCall {
  readonly key: string;
  readonly width: number;
  readonly ground: string | undefined;
  readonly height: number | undefined;
  readonly fillRects: readonly (readonly [number, number, number, number])[];
  readonly roundRects: readonly (readonly [
    number,
    number,
    number,
    number,
    number,
  ])[];
  readonly translates: readonly (readonly [number, number])[];
  readonly scales: readonly (readonly [number, number])[];
  readonly strokes: readonly string[];
}

function fakeRuns(tileHeight: number) {
  const paintedCalls: PaintedCall[] = [];
  const tileHeights: (number | undefined)[] = [];
  const texts: string[] = [];
  let nextU = 0;
  const runs = {
    tileHeight,
    measure: (text: string) => text.length * 8,
    tile: (
      text: string,
      _style?: unknown,
      _offset?: number,
      height?: number,
    ) => {
      texts.push(text);
      tileHeights.push(height);
      const u = nextU;
      const width = text.length * 8 + 4;
      nextU += width;
      return { u, v: 0, width, height: height ?? tileHeight };
    },
    painted: (
      key: string,
      width: number,
      ground: string | undefined,
      paint: (context: OffscreenCanvasRenderingContext2D) => void,
      height?: number,
    ) => {
      const fillRects: [number, number, number, number][] = [];
      const roundRects: [number, number, number, number, number][] = [];
      const translates: [number, number][] = [];
      const scales: [number, number][] = [];
      const strokes: string[] = [];
      const context = {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 0,
        lineCap: '',
        lineJoin: '',
        globalAlpha: 1,
        imageSmoothingQuality: 'high',
        beginPath: () => {},
        fill: () => {},
        clip: () => {},
        roundRect: (x: number, y: number, w: number, h: number, r: number) => {
          roundRects.push([x, y, w, h, r]);
        },
        fillRect: (x: number, y: number, w: number, h: number) => {
          fillRects.push([x, y, w, h]);
        },
        drawImage: () => {},
        save: () => {},
        restore: () => {},
        translate: (x: number, y: number) => {
          translates.push([x, y]);
        },
        scale: (x: number, y: number) => {
          scales.push([x, y]);
        },
        stroke: () => {
          strokes.push(context.strokeStyle);
        },
      };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      paint(context as unknown as OffscreenCanvasRenderingContext2D);
      paintedCalls.push({
        key,
        width,
        ground,
        height,
        fillRects,
        roundRects,
        translates,
        scales,
        strokes,
      });
      const u = nextU;
      nextU += width;
      return { u, v: 0, width, height: height ?? tileHeight };
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    runs: runs as unknown as RunAtlas,
    paintedCalls,
    tileHeights,
    texts,
  };
}

const tileGround = [20, 24, 28, 1] as const;
const markGround = [240, 200, 60, 1] as const;

function fakeLooks(): PaneLooks {
  return {
    ground: tileGround,
    font: { family: 'monospace', size: 12, weight: '400' },
    spacing: 0,
    advance: 8,
    baseline: 14,
    textScale: 1,
    height: 20,
    name: { left: 0, width: 100 },
    extension: { left: 100, width: 40 },
    size: { left: 140, width: 60 },
    date: { left: 200, width: 80 },
    iconLeft: 20,
    iconSize: 16,
    checkLeft: 4,
    checkSize: 12,
    markInk: 'rgb(0 0 0)',
    markGround,
    markTop: 2,
    markHeight: 16,
    hairline: 1,
    rowRadius: 4,
    border: [80, 80, 80, 1],
    gitMark: undefined,
    gitLeft: 0,
    gitSize: 0,
    inksOf: () => {
      throw new Error('unexpected line inks lookup');
    },
    dispose: () => {},
  };
}

function fakeTileLooks(
  tick?: readonly [number, number, number, number],
): TileLooks {
  return {
    width: 160,
    height: 180,
    padding: 8,
    thumbnail: { left: 8, top: 8, width: 144, height: 100 },
    nameTop: 112,
    sizeTop: 132,
    dateTop: 152,
    baseline: 15,
    check: { left: 12, top: 12, width: 12, height: 12 },
    iconSize: 32,
    genericSize: 48,
    inksOf: () => ({
      ground: tileGround,
      ink: 'rgb(220 220 220)',
      counting: 'rgb(140 140 140)',
      thumbnailOpacity: 1,
      check: {
        ring: [30, 34, 38, 1],
        edge: [120, 130, 140, 1],
        fill: [40, 90, 200, 1],
        tick,
        thickness: 0,
        radius: 4,
        ringRadius: 5,
      },
      outline: undefined,
    }),
    nameInkOf: () => 'rgb(220 220 220)',
    genericOf: () => undefined,
    dispose: () => {},
  };
}

function rectsOf(rects: readonly number[]) {
  const result: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
    readonly color: number;
  }[] = [];
  for (let at = 0; at < rects.length; at += 5) {
    result.push({
      x: rects[at] ?? 0,
      y: rects[at + 1] ?? 0,
      width: rects[at + 2] ?? 0,
      height: rects[at + 3] ?? 0,
      color: rects[at + 4] ?? 0,
    });
  }
  return result;
}

function tilesOf(tiles: readonly number[]) {
  const result: {
    readonly x: number;
    readonly y: number;
    readonly u: number;
    readonly v: number;
    readonly width: number;
    readonly height: number;
    readonly ground: number;
    readonly ink: number;
  }[] = [];
  for (let at = 0; at < tiles.length; at += 8) {
    result.push({
      x: tiles[at] ?? 0,
      y: tiles[at + 1] ?? 0,
      u: tiles[at + 2] ?? 0,
      v: tiles[at + 3] ?? 0,
      width: tiles[at + 4] ?? 0,
      height: tiles[at + 5] ?? 0,
      ground: tiles[at + 6] ?? 0,
      ink: tiles[at + 7] ?? 0,
    });
  }
  return result;
}

function fakeView(runs: RunAtlas, scale: number): ListView {
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    cells: {} as ListView['cells'],
    runs,
    scale,
    width: 320,
    origin: 0,
    viewHeight: 400,
    pixelWidth: Math.round(320 * scale),
    pixelHeight: Math.round(400 * scale),
    originPixels: 0,
    shiftX: 0,
  };
}

suite('Commander tile row records', () => {
  test('places filter highlight rectangles on the filename line rather than at the top of the tile', () => {
    for (const scale of [1, 1.5]) {
      const tileLooks = fakeTileLooks();
      const looks = fakeLooks();
      const { runs } = fakeRuns(Math.round(tileLooks.height * scale));
      const top = 40;
      const view = fakeView(runs, scale);
      const tile: ShownTile = {
        index: 0,
        picture: undefined,
        pictureKind: 'none',
        look: {
          key: 'photo.png',
          classes: 'row commander-row commander-tile',
          folder: false,
          image: 'raster',
          up: false,
          counting: false,
          nameClass: 'path-part',
          nameColor: undefined,
          base: 'photo',
          extension: '.png',
          size: '1 KB',
          date: 'today',
          baseFound: [{ start: 1, end: 4 }],
          extensionFound: [{ start: 1, end: 4 }],
        },
      };

      const record = tileRowRecordOf({
        tiles: [tile],
        top,
        pointed: undefined,
        looks,
        tileLooks,
        view,
        sign: 's',
      });

      const expectedTop = Math.round(
        (top + tileLooks.nameTop + looks.markTop) * scale,
      );
      const expectedHeight =
        Math.round(
          (top + tileLooks.nameTop + looks.markTop + looks.markHeight) * scale,
        ) - expectedTop;
      const markRects = rectsOf(record.rects).filter(
        (rect) => rect.color === packedOf(markGround),
      );
      assert.strictEqual(markRects.length, 2);
      for (const rect of markRects) {
        assert.strictEqual(rect.y, expectedTop);
        assert.strictEqual(rect.height, expectedHeight);
      }
    }
  });

  test('draws the tile checkbox as an opaque clipped tile over the thumbnail rather than delta-blending at full tile height', () => {
    class FakePath2D {
      constructor(readonly path: string) {}
    }
    vi.stubGlobal('Path2D', FakePath2D);
    try {
      const tileLooks = fakeTileLooks([255, 255, 255, 1]);
      const looks = fakeLooks();
      const scale = 2;
      const tileHeight = Math.round(tileLooks.height * scale);
      const { runs, paintedCalls, tileHeights } = fakeRuns(tileHeight);
      const top = 30;
      const view = fakeView(runs, scale);
      const picture = {
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        image: { naturalWidth: 144, naturalHeight: 100 } as HTMLImageElement,
        key: 'thumb:1',
        width: 144,
        height: 100,
      };
      const tile: ShownTile = {
        index: 0,
        picture,
        pictureKind: 'thumbnail',
        look: {
          key: 'photo.png',
          classes: 'row commander-row commander-tile marked',
          folder: false,
          image: 'raster',
          up: false,
          counting: false,
          nameClass: 'path-part',
          nameColor: undefined,
          base: 'photo',
          extension: '.png',
          size: '1 KB',
          date: 'today',
          baseFound: [],
          extensionFound: [],
        },
      };

      const record = tileRowRecordOf({
        tiles: [tile],
        top,
        pointed: undefined,
        looks,
        tileLooks,
        view,
        sign: 's',
      });

      const checkPaint = paintedCalls.find((call) =>
        call.key.startsWith('tile-check|'),
      );
      const picturePaint = paintedCalls.find((call) =>
        call.key.startsWith('picture|'),
      );
      assert.ok(checkPaint !== undefined);
      assert.ok(picturePaint !== undefined);
      assert.strictEqual(checkPaint.ground, undefined);
      assert.strictEqual(picturePaint.ground, 'rgb(20 24 28)');
      assert.strictEqual(picturePaint.height, 200);
      assert.strictEqual(checkPaint.height, 28);
      assert.ok(
        tileHeights.length > 0 &&
          tileHeights.every(
            (height) => height !== undefined && height < tileHeight,
          ),
      );
      const ring = Math.max(1, Math.round(looks.hairline * scale));
      const size = Math.round(tileLooks.check.width * scale);
      const boxSize = size + 2 * ring;
      assert.deepStrictEqual(checkPaint.roundRects, [
        [0, 0, boxSize, boxSize, 5 * scale],
        [ring, ring, size, size, 4 * scale],
      ]);
      assert.deepStrictEqual(checkPaint.translates, [[ring, ring]]);
      assert.deepStrictEqual(checkPaint.scales, [[size / 16, size / 16]]);
      assert.deepStrictEqual(checkPaint.strokes, ['rgb(255 255 255)']);

      const emitted = tilesOf(record.tiles);
      const pictureTile = emitted[0];
      const checkTile = emitted[1];
      assert.strictEqual(pictureTile?.ink, 0);
      assert.strictEqual(checkTile?.ink, opaqueTile);
      assert.strictEqual(
        checkTile?.x,
        Math.round(tileLooks.check.left * scale) - ring,
      );
      assert.strictEqual(
        checkTile?.y,
        Math.round(top * scale) +
          Math.round(tileLooks.check.top * scale) -
          ring,
      );
      assert.strictEqual(checkTile?.width, boxSize);
      assert.strictEqual(checkTile?.height, boxSize);

      const tinyShelf = fakeRuns(10);
      const clamped = tileRowRecordOf({
        tiles: [tile],
        top,
        pointed: undefined,
        looks,
        tileLooks,
        view: fakeView(tinyShelf.runs, scale),
        sign: 's',
      });
      const clampedCheck = tilesOf(clamped.tiles).find(
        (each) => each.ink === opaqueTile,
      );
      assert.strictEqual(clampedCheck?.height, 10);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('routes the group-start divider into shapes above a rounded tinted tile fill and keeps it in rects when square', () => {
    const tintedGround = [40, 60, 90, 1] as const;
    const baseLooks = fakeLooks();
    const baseTileLooks = fakeTileLooks();
    const tintedTileLooks: TileLooks = {
      ...baseTileLooks,
      inksOf: (classes, pointed, overCheck) => ({
        ...baseTileLooks.inksOf(classes, pointed, overCheck),
        ground: tintedGround,
      }),
    };
    const tile: ShownTile = {
      index: 0,
      picture: undefined,
      pictureKind: 'none',
      look: {
        key: 'a.png',
        classes: 'row commander-row commander-tile group-start',
        folder: false,
        image: 'raster',
        up: false,
        counting: false,
        nameClass: 'path-part',
        nameColor: undefined,
        base: 'a',
        extension: '.png',
        size: '1 KB',
        date: 'today',
        baseFound: [],
        extensionFound: [],
      },
    };
    const { runs } = fakeRuns(tintedTileLooks.height);
    const rounded = tileRowRecordOf({
      tiles: [tile],
      top: 20,
      pointed: undefined,
      looks: baseLooks,
      tileLooks: tintedTileLooks,
      view: fakeView(runs, 1),
      sign: 'rounded',
    });
    assert.deepStrictEqual(rounded.shapes, [
      {
        kind: 'rounded',
        x: 0,
        y: 20,
        width: tintedTileLooks.width,
        height: tintedTileLooks.height,
        radius: 4,
        fill: tintedGround,
      },
      {
        kind: 'rect',
        x: 4,
        y: 20,
        width: tintedTileLooks.width - 8,
        height: 1,
        fill: baseLooks.border,
      },
    ]);
    assert.strictEqual(
      rectsOf(rounded.rects).some(
        (rect) => rect.color === packedOf(baseLooks.border),
      ),
      false,
    );

    const square = tileRowRecordOf({
      tiles: [tile],
      top: 20,
      pointed: undefined,
      looks: { ...baseLooks, rowRadius: 0 },
      tileLooks: tintedTileLooks,
      view: fakeView(runs, 1),
      sign: 'square',
    });
    assert.deepStrictEqual(square.shapes, []);
    assert.ok(
      rectsOf(square.rects).some(
        (rect) =>
          rect.y === 20 &&
          rect.width === tintedTileLooks.width &&
          rect.height === 1 &&
          rect.color === packedOf(baseLooks.border),
      ),
    );
  });

  test('fits overflowing extension, size, and date within tile room and keeps truncated base flush with extension', () => {
    const baseLooks = fakeLooks();
    const narrowTileLooks: TileLooks = {
      ...fakeTileLooks(),
      width: 96,
      padding: 8,
    };
    const room = narrowTileLooks.width - 2 * narrowTileLooks.padding;
    const { runs, texts } = fakeRuns(narrowTileLooks.height);
    const tile: ShownTile = {
      index: 0,
      picture: undefined,
      pictureKind: 'none',
      look: {
        key: 'long-name.tar.gz.old.2026',
        classes: 'commander-tile',
        folder: false,
        image: undefined,
        up: false,
        counting: false,
        nameClass: 'path-part',
        nameColor: undefined,
        base: 'abcdefghijkl',
        extension: '.tar.gz.old.2026',
        size: '999,999,999,999 B',
        date: '2026-12-17 20:45:00 +0100',
        baseFound: [],
        extensionFound: [],
      },
    };
    const record = tileRowRecordOf({
      tiles: [tile],
      top: 0,
      pointed: undefined,
      looks: baseLooks,
      tileLooks: narrowTileLooks,
      view: fakeView(runs, 1),
      sign: 'narrow',
    });
    const drawnTiles = tilesOf(record.tiles);
    assert.ok(drawnTiles.length > 0);
    for (const drawn of drawnTiles) {
      assert.ok(
        drawn.x + 2 >= narrowTileLooks.padding,
        `expected text x=${drawn.x + 2} >= ${narrowTileLooks.padding}`,
      );
      assert.ok(
        drawn.x + drawn.width - 2 <= narrowTileLooks.padding + room,
        `expected text right=${drawn.x + drawn.width - 2} <= ${narrowTileLooks.padding + room}`,
      );
    }
    assert.ok(
      texts.every((text) => text.length * 8 <= room),
      `expected every fitted text to fit within ${room}px: ${texts.join(', ')}`,
    );
    assert.deepStrictEqual(record.seen[0]?.cut, ['name', 'size', 'date']);

    const { runs: runs2 } = fakeRuns(narrowTileLooks.height);
    const tile2: ShownTile = {
      index: 0,
      picture: undefined,
      pictureKind: 'none',
      look: {
        key: 'verylongfilename.ts',
        classes: 'commander-tile',
        folder: false,
        image: undefined,
        up: false,
        counting: false,
        nameClass: 'path-part',
        nameColor: undefined,
        base: 'verylongfilename',
        extension: '.ts',
        size: '1 B',
        date: 'today',
        baseFound: [],
        extensionFound: [],
      },
    };
    const wideGapTileLooks: TileLooks = {
      ...fakeTileLooks(),
      width: 92,
      padding: 8,
    };
    const record2 = tileRowRecordOf({
      tiles: [tile2],
      top: 0,
      pointed: undefined,
      looks: baseLooks,
      tileLooks: wideGapTileLooks,
      view: fakeView(runs2, 1),
      sign: 'flush',
    });
    const nameRuns = tilesOf(record2.tiles).filter(
      (drawn) => drawn.y === wideGapTileLooks.nameTop,
    );
    assert.ok(nameRuns.length >= 2);
    for (let at = 1; at < nameRuns.length; at++) {
      const prev = nameRuns[at - 1];
      const next = nameRuns[at];
      assert.ok(prev !== undefined && next !== undefined);
      assert.strictEqual(next.x + 2, prev.x + prev.width - 2);
    }
  });
});
