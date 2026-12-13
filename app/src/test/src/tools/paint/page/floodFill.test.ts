import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { fillRects } from '../../../../../tools/paint/shared/fillRuns';
import { placedFill } from '../../../../../tools/paint/page/fillPlacing';
import { floodFill } from '../../../../../tools/paint/page/floodFill';

const inks: Readonly<Record<string, readonly number[]>> = {
  '.': [255, 255, 255, 255],
  '#': [0, 0, 0, 255],
  '~': [254, 255, 255, 255],
  ' ': [0, 0, 0, 0],
};

function pictureOf(rows: readonly string[]) {
  return {
    width: rows[0].length,
    height: rows.length,
    data: new Uint8ClampedArray(
      rows.flatMap((row) => Array.from(row, (sign) => inks[sign]).flat()),
    ),
  };
}

function filledIn(
  rows: readonly string[],
  x: number,
  y: number,
  color = '#ff0000',
): readonly string[] {
  const flood = floodFill(pictureOf(rows), { x, y }, color);
  const area = flood && placedFill(flood, [], () => undefined).area;
  const drawn = rows.map((row) => row.split(''));
  if (area !== undefined) {
    for (const rect of fillRects(area)) {
      for (let down = 0; down < rect.height; down += 1) {
        for (let across = 0; across < rect.width; across += 1) {
          const row = drawn[area.y + rect.top + down];
          const at = area.x + rect.left + across;
          assert.notStrictEqual(row[at], '@', 'a pixel filled twice');
          row[at] = '@';
        }
      }
    }
  }
  return drawn.map((row) => row.join(''));
}

suite('Paint flood fill', () => {
  test('fills the pixels of one color joined to the one clicked, stopping at any other color and at a corner', () => {
    assert.deepStrictEqual(
      filledIn(
        ['......', '.####.', '.#..#.', '.#.##.', '.###..', '......'],
        3,
        2,
      ),
      ['......', '.####.', '.#@@#.', '.#@##.', '.###..', '......'],
    );
    assert.deepStrictEqual(
      filledIn(
        ['......', '.####.', '.#..#.', '.#.##.', '.###..', '......'],
        0,
        0,
      ),
      ['@@@@@@', '@####@', '@#..#@', '@#.##@', '@###@@', '@@@@@@'],
    );
    assert.deepStrictEqual(filledIn(['.~.', '~..', '...'], 0, 0), [
      '@~.',
      '~..',
      '...',
    ]);
    assert.deepStrictEqual(filledIn(['  #', '#  '], 0, 0), ['@@#', '#@@']);
  });

  test('reaches around walls, up as well as down', () => {
    assert.deepStrictEqual(
      filledIn(['.#...', '.#.#.', '.#.#.', '...#.'], 0, 0),
      ['@#@@@', '@#@#@', '@#@#@', '@@@#@'],
    );
  });

  test('fills a whole blank picture as one run however large, so a sync stays small', () => {
    const width = 1920;
    const height = 1080;
    const data = new Uint8ClampedArray(width * height * 4).fill(255);
    const flood = floodFill({ width, height, data }, { x: 7, y: 9 }, '#008000');
    assert.ok(flood !== undefined);
    const { area } = placedFill(flood, [], () => undefined);
    assert.deepStrictEqual(
      { ...area, runs: area.runs.byteLength <= 8 },
      { x: 0, y: 0, width, height, runs: true },
    );
    assert.deepStrictEqual(fillRects(area), [
      { left: 0, top: 0, width, height, level: 255 },
    ]);
  });

  test('has nothing to fill outside the picture or where the color is there already', () => {
    assert.strictEqual(
      floodFill(pictureOf(['..']), { x: 0, y: 0 }, '#ffffff'),
      undefined,
    );
    assert.strictEqual(
      floodFill(pictureOf(['..']), { x: 2, y: 0 }, '#ff0000'),
      undefined,
    );
    assert.strictEqual(
      floodFill(pictureOf(['..']), { x: 0, y: -1 }, '#ff0000'),
      undefined,
    );
    assert.ok(
      floodFill(pictureOf(['  ']), { x: 0, y: 0 }, '#000000') !== undefined,
    );
  });
});
