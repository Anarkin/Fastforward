import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { packedOf } from '../../../../../components/cells/page/cellColors';
import { opaqueTile } from '../../../../../components/cells/page/runText';
import type { ListView } from '../../../../../components/cells/page/listCanvas';
import type { RunAtlas } from '../../../../../components/cells/page/runAtlas';
import type { PaneImages } from '../../../../../tools/commander/page/paneImages';
import type { PaneLooks } from '../../../../../tools/commander/page/paneLooks';
import { lineRecordOf } from '../../../../../tools/commander/page/lineRecords';

function fakeRuns(
  tileHeight: number,
  paintedGrounds: (string | undefined)[] = [],
): RunAtlas {
  let nextU = 0;
  const runs = {
    tileHeight,
    measure: (text: string) => text.length * 8,
    tile: (text: string) => {
      const u = nextU;
      const width = text.length * 8 + 4;
      nextU += width;
      return { u, v: 0, width, height: tileHeight };
    },
    painted: (
      _key: string,
      width: number,
      ground: string | undefined,
      _paint?: unknown,
      height = tileHeight,
    ) => {
      paintedGrounds.push(ground);
      const u = nextU;
      nextU += width;
      return { u, v: 0, width, height };
    },
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return runs as unknown as RunAtlas;
}

const baseGround = [20, 24, 28, 1] as const;
const tintedGround = [40, 60, 90, 1] as const;
const border = [80, 80, 80, 1] as const;

function fakeLooks(rowRadius: number): PaneLooks {
  return {
    ground: baseGround,
    font: { family: 'monospace', size: 12, weight: '400' },
    spacing: 0,
    advance: 8,
    baseline: 14,
    textScale: 1,
    height: 20,
    name: { left: 24, width: 120 },
    extension: { left: 144, width: 40 },
    size: { left: 184, width: 60 },
    date: { left: 244, width: 80 },
    iconLeft: 20,
    iconSize: 16,
    checkLeft: 4,
    checkSize: 16,
    markInk: 'rgb(0 0 0)',
    markGround: [240, 200, 60, 1],
    markTop: 2,
    markHeight: 16,
    hairline: 1,
    rowRadius,
    border,
    gitMark: undefined,
    gitLeft: 0,
    gitSize: 0,
    inksOf: () => ({
      ground: tintedGround,
      ink: 'rgb(220 220 220)',
      iconOpacity: 1,
      counting: 'rgb(180 180 180)',
      check: undefined,
      icon: undefined,
      outline: undefined,
    }),
    dispose: () => {},
  };
}

function fakeView(runs: RunAtlas): ListView {
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    cells: {} as ListView['cells'],
    runs,
    scale: 1,
    width: 320,
    origin: 0,
    viewHeight: 400,
    pixelWidth: 320,
    pixelHeight: 400,
    originPixels: 0,
    shiftX: 0,
  };
}

// oxlint-disable-next-line typescript/no-unsafe-type-assertion
const emptyImages = { get: () => undefined } as unknown as PaneImages;

const groupStartLook = {
  key: 'note.txt',
  classes: 'row commander-row group-start',
  folder: false,
  up: false,
  repository: false,
  counting: false,
  name: 'note',
  extension: '.txt',
  size: '1 KB',
  date: 'today',
  nameFound: [],
  extensionFound: [],
};

suite('Commander line records', () => {
  test('routes the group-start divider into shapes above a rounded tinted row background and keeps it in rects when square', () => {
    const runs = fakeRuns(20);
    const rounded = lineRecordOf({
      look: groupStartLook,
      index: 0,
      top: 40,
      pointed: undefined,
      icon: undefined,
      iconKey: undefined,
      looks: fakeLooks(4),
      view: fakeView(runs),
      images: emptyImages,
      sign: 'rounded',
    });
    assert.deepStrictEqual(rounded.shapes, [
      {
        kind: 'rounded',
        x: 0,
        y: 40,
        width: 320,
        height: 20,
        radius: 4,
        fill: tintedGround,
      },
      {
        kind: 'rect',
        x: 4,
        y: 40,
        width: 312,
        height: 1,
        fill: border,
      },
    ]);
    assert.strictEqual(rounded.rects.includes(packedOf(border)), false);

    const square = lineRecordOf({
      look: groupStartLook,
      index: 0,
      top: 40,
      pointed: undefined,
      icon: undefined,
      iconKey: undefined,
      looks: fakeLooks(0),
      view: fakeView(runs),
      images: emptyImages,
      sign: 'square',
    });
    assert.deepStrictEqual(square.shapes, []);
    assert.strictEqual(square.rects.includes(packedOf(border)), true);
  });

  test('composites a detail-row checkbox transparently with opaqueTile so its rounded corners never overwrite the row edge or dull the check colors', () => {
    const paintedGrounds: (string | undefined)[] = [];
    const runs = fakeRuns(20, paintedGrounds);
    const base = fakeLooks(4);
    const looks: PaneLooks = {
      ...base,
      checkLeft: 0,
      checkSize: 20,
      inksOf: () => ({
        ground: tintedGround,
        ink: 'rgb(220 220 220)',
        iconOpacity: 1,
        counting: 'rgb(180 180 180)',
        check: {
          edge: [0, 0, 0, 0],
          fill: [0, 102, 204, 1],
          tick: [255, 255, 255, 1],
          thickness: 0,
          radius: 4,
        },
        icon: undefined,
        outline: undefined,
      }),
    };
    const record = lineRecordOf({
      look: { ...groupStartLook, classes: 'row commander-row marked selected' },
      index: 0,
      top: 40,
      pointed: undefined,
      icon: undefined,
      iconKey: undefined,
      looks,
      view: fakeView(runs),
      images: emptyImages,
      sign: 'checked',
    });
    assert.deepStrictEqual(paintedGrounds, [undefined]);
    assert.deepStrictEqual(record.tiles.slice(0, 8), [
      0,
      40,
      0,
      0,
      20,
      20,
      packedOf(tintedGround),
      opaqueTile,
    ]);
  });
});
