import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Box } from '../../../../../lib/shared/geometry';
import { placedFill } from '../../../../../tools/paint/page/fillPlacing';
import { coverageAt } from '../../../../../tools/paint/shared/fillRuns';
import type { ImageObject } from '../../../../../tools/paint/shared/objects';

function placed(
  filled: readonly number[],
  alphas: Readonly<Record<string, readonly number[]>>,
  walled = false,
) {
  const size = { width: filled.length, height: walled ? 3 : 1 };
  const row = walled ? 1 : 0;
  const empty = filled.map(() => 0);
  const objects = Object.keys(alphas).map((id): ImageObject => ({
    id,
    type: 'image',
    assetId: id,
    x: 0,
    y: 0,
    ...size,
  }));
  const drawn = (shown: readonly { readonly id: string }[], box: Box) => {
    const data = new Uint8ClampedArray(box.width * box.height * 4);
    for (let at = 0; at < box.width * box.height; at += 1) {
      const isWall = box.top + Math.floor(at / box.width) !== row;
      let clear = 1;
      for (const { id } of shown) {
        clear *= isWall ? 0 : 1 - alphas[id][box.left + (at % box.width)] / 255;
      }
      data[at * 4 + 3] = Math.round((1 - clear) * 255);
    }
    return data;
  };
  const { index, area } = placedFill(
    {
      filled: Uint8Array.from(
        walled ? [...empty, ...filled, ...empty] : filled,
      ),
      size,
      bounds: {
        left: filled.indexOf(1),
        top: row,
        width: filled.lastIndexOf(1) - filled.indexOf(1) + 1,
        height: 1,
      },
    },
    objects,
    drawn,
  );
  return {
    index,
    coverage: filled.map((_, at) =>
      coverageAt(area, { x: at + 0.5, y: row + 0.5 }),
    ),
  };
}

function coveredIn(rows: readonly (readonly (number | 'F')[])[]): number[][] {
  const size = { width: rows[0].length, height: rows.length };
  const object: ImageObject = {
    id: 'line',
    type: 'image',
    assetId: 'line',
    x: 0,
    y: 0,
    ...size,
  };
  const { area } = placedFill(
    {
      filled: Uint8Array.from(
        rows.flat().map((each) => (each === 'F' ? 1 : 0)),
      ),
      size,
      bounds: { left: 0, top: 0, ...size },
    },
    [object],
    (_shown, box) => {
      const data = new Uint8ClampedArray(box.width * box.height * 4);
      for (let at = 0; at < box.width * box.height; at += 1) {
        const alpha =
          rows[box.top + Math.floor(at / box.width)][
            box.left + (at % box.width)
          ];
        data[at * 4 + 3] = alpha === 'F' ? 0 : alpha;
      }
      return data;
    },
  );
  return rows.map((row, y) =>
    row.map((_, x) => coverageAt(area, { x: x + 0.5, y: y + 0.5 })),
  );
}

suite('Paint fill placing', () => {
  test('puts a fill under the stroke around it, reaching whole below its blended edge and fading under its solid middle, so the edge blends with the fill and the fill is smooth once moved', () => {
    assert.deepStrictEqual(
      placed([1, 1, 1, 0, 0, 0, 0, 0, 0], {
        stroke: [0, 0, 0, 102, 255, 255, 102, 0, 0],
      }),
      { index: 0, coverage: [255, 255, 255, 255, 153, 0, 0, 0, 0] },
    );
    assert.deepStrictEqual(
      placed([0, 0, 0, 1, 1], { stroke: [0, 255, 255, 0, 0] }),
      { index: 0, coverage: [0, 0, 255, 255, 255] },
    );
  });

  test('never comes out on the other side of a line however thin', () => {
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0], { line: [0, 0, 178, 77, 0, 0] }).coverage,
      [255, 255, 255, 0, 0, 0],
    );
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0], { line: [0, 0, 77, 178, 0] }).coverage,
      [255, 255, 255, 0, 0],
    );
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0], { line: [0, 0, 120, 0, 0] }).coverage,
      [255, 255, 255, 0, 0],
    );
  });

  test('takes exactly the pixels flooded where no object is at their edge, so nothing of the image beside them is drawn over', () => {
    assert.deepStrictEqual(placed([0, 1, 1, 0, 0], {}), {
      index: 0,
      coverage: [0, 255, 255, 0, 0],
    });
    assert.deepStrictEqual(
      placed([0, 1, 1, 0, 0, 0, 0], { apart: [0, 0, 0, 0, 0, 0, 255] }),
      { index: 1, coverage: [0, 255, 255, 0, 0, 0, 0] },
    );
  });

  test('stays above what it recolors and what lies under that, and goes under no more than what meets its edge', () => {
    assert.strictEqual(
      placed([1, 1, 1, 0, 0], {
        below: [0, 0, 0, 255, 255],
        recolored: [255, 255, 255, 0, 0],
        edge: [0, 0, 0, 255, 255],
        apart: [0, 0, 0, 0, 255],
      }).index,
      2,
    );
    assert.strictEqual(
      placed([1, 1, 1, 0, 0], {
        edge: [0, 0, 0, 255, 255],
        recolored: [255, 255, 255, 0, 0],
      }).index,
      2,
    );
  });

  test('tells a stroke drawn apart a little wider than on the canvas, so over the last pixels flooded too, from one that covers what is recolored, however faintly', () => {
    assert.deepStrictEqual(
      placed([1, 1, 1, 0, 0, 0], { stroke: [0, 0, 40, 180, 255, 255] }),
      { index: 0, coverage: [255, 255, 255, 255, 75, 0] },
    );
    assert.strictEqual(
      placed([1, 1, 1, 1, 0], { veil: [40, 40, 40, 40, 40] }).index,
      1,
    );
    assert.strictEqual(
      placed([0, 1, 0, 0], { solid: [0, 255, 255, 0] }).index,
      1,
    );
  });

  test('reaches whole below a blended edge as deep as it goes, as between two strokes meeting at a sharp angle, and the pockets between them that the outside does not reach, joined to the fill below the strokes so none floats apart from it once moved', () => {
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0, 0], {
        strokes: [0, 0, 100, 180, 230, 255, 255],
      }).coverage,
      [255, 255, 255, 255, 255, 25, 0],
    );
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0, 0], {
        strokes: [0, 0, 100, 200, 150, 255, 255],
      }).coverage,
      [255, 255, 255, 255, 255, 105, 0],
    );
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0, 0, 0], {
        strokes: [0, 0, 100, 255, 170, 255, 255, 0],
      }).coverage,
      [255, 255, 255, 255, 255, 85, 0, 0],
    );
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0, 0, 0, 0], {
        strokes: [0, 0, 100, 255, 255, 255, 170, 255, 0],
      }).coverage,
      [255, 255, 255, 255, 255, 255, 255, 85, 0],
    );
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0, 0, 0, 0], {
        strokes: [0, 0, 100, 255, 255, 230, 180, 100, 0],
      }).coverage,
      [255, 255, 255, 155, 0, 0, 0, 0, 0],
    );
  });

  test('goes no further below something seen through all over than an edge would take it', () => {
    const { coverage } = placed(
      Array.from({ length: 60 }, (_, at) => (at < 3 ? 1 : 0)),
      { veil: Array.from({ length: 60 }, (_, at) => (at < 3 ? 0 : 128)) },
    );
    assert.strictEqual(coverage[5], 255);
    assert.strictEqual(coverage[50], 0);
  });

  test('takes a hole of a few pixels walled in by strokes beside it along, but neither a larger one nor a speck of the image itself', () => {
    assert.deepStrictEqual(
      placed(
        [1, 1, 0, 0, 0, 0, 0, 0, 0, 0],
        { strokes: [0, 0, 100, 255, 60, 0, 0, 90, 255, 255] },
        true,
      ).coverage.slice(3, 9),
      [255, 255, 255, 255, 255, 165],
    );
    const wide = placed(
      Array.from({ length: 30 }, (_, at) => (at < 2 ? 1 : 0)),
      {
        strokes: Array.from({ length: 30 }, (_, at) =>
          at < 2 ? 0 : at === 2 ? 100 : at < 5 || at > 20 ? 255 : 0,
        ),
      },
      true,
    );
    assert.deepStrictEqual(wide.coverage.slice(2, 8), [255, 155, 0, 0, 0, 0]);
    assert.deepStrictEqual(
      placed([1, 1, 1, 0, 1, 1, 0, 0], {
        stroke: [0, 0, 0, 0, 0, 0, 120, 255],
      }).coverage,
      [255, 255, 255, 0, 255, 255, 255, 135],
    );
  });

  test('keeps what was there out of a sliver between strokes that nearly touch, the outside getting no further than a nearly solid pixel, whose own edge it still keeps', () => {
    assert.deepStrictEqual(
      placed([1, 1, 0, 0, 0, 0, 0, 0, 0], {
        strokes: [0, 0, 100, 255, 205, 230, 232, 90, 0],
      }).coverage,
      [255, 255, 255, 255, 255, 255, 0, 0, 0],
    );
  });

  test('stays inside a thin line drawn aslant, whose outer pixels touch the flood only at a corner, bare ones and faintly drawn ones alike', () => {
    assert.deepStrictEqual(
      coveredIn([
        ['F', 'F', 'F', 'F', 'F', 'F'],
        ['F', 'F', 'F', 'F', 'F', 200],
        ['F', 'F', 'F', 'F', 200, 0],
        ['F', 'F', 'F', 200, 0, 0],
        ['F', 'F', 200, 0, 0, 0],
        ['F', 200, 0, 0, 0, 0],
        [200, 0, 0, 0, 0, 0],
      ]),
      [
        [255, 255, 255, 255, 255, 255],
        [255, 255, 255, 255, 255, 255],
        [255, 255, 255, 255, 255, 0],
        [255, 255, 255, 255, 0, 0],
        [255, 255, 255, 0, 0, 0],
        [255, 255, 0, 0, 0, 0],
        [255, 0, 0, 0, 0, 0],
      ],
    );
    assert.deepStrictEqual(
      coveredIn([
        ['F', 'F', 255, 55, 0],
        ['F', 'F', 'F', 200, 0],
      ]),
      [
        [255, 255, 255, 0, 0],
        [255, 255, 255, 255, 0],
      ],
    );
  });

  test('keeps out of the far edge of a wide stroke just where its reach ends, the outside beside it being looked at too', () => {
    for (const wide of [20, 30, 31, 32, 33, 34]) {
      const far = wide + 2;
      const { coverage } = placed(
        Array.from({ length: far + 25 }, (_, at) => (at === 0 ? 1 : 0)),
        {
          stroke: Array.from({ length: far + 25 }, (_, at) =>
            at === 0 || at > far ? 0 : at === 1 ? 100 : at < far ? 255 : 130,
          ),
        },
      );
      assert.strictEqual(coverage[1], 255);
      assert.deepStrictEqual(
        coverage.slice(3).filter((level) => level > 0),
        [],
        `a stroke ${wide} wide`,
      );
    }
  });
});
