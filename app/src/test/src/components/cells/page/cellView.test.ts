import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { cellMetricsOf } from '../../../../../components/cells/page/cellLook';
import { dotLook } from '../../../../../lib/page/dotLook';
import {
  atlasKey,
  dotBoxOf,
  nudgeOf,
  paintedAgain,
  rasterBudget,
} from '../../../../../components/cells/page/cellView';

suite('View of cells', () => {
  test('paints again in the next frame what a frame left, once more with the atlas emptied when it filled, but not again and again when the screen needs more glyphs than it holds, as such a screen painted every frame for ever', () => {
    assert.deepStrictEqual(paintedAgain(true, false, 0), {
      again: false,
      refills: 0,
    });
    assert.deepStrictEqual(paintedAgain(false, false, 0), {
      again: true,
      refills: 0,
    });
    assert.deepStrictEqual(paintedAgain(false, true, 0), {
      again: true,
      refills: 1,
    });
    assert.deepStrictEqual(paintedAgain(false, true, 1), {
      again: false,
      refills: 0,
    });
    assert.deepStrictEqual(paintedAgain(true, true, 1), {
      again: false,
      refills: 0,
    });
  });

  test('draws the dot of a space where the stylesheet draws it, on whole device pixels at every scale, in the middle of its row', () => {
    assert.deepStrictEqual(dotBoxOf(dotLook(12, 7, 1), 1, 18), {
      size: 2,
      left: 2,
      top: 8,
      hairline: 1,
      gap: 2,
    });
    assert.deepStrictEqual(dotBoxOf(dotLook(12, 7.2, 0.8), 1.25, 23), {
      size: 2,
      left: 3,
      top: 10,
      hairline: 1,
      gap: 3,
    });
    assert.deepStrictEqual(dotBoxOf(undefined, 1, 18), {
      size: 1,
      left: 0,
      top: 8,
      hairline: 1,
      gap: 2,
    });
    assert.strictEqual(dotBoxOf(undefined, 2, 36).hairline, 2);
  });

  test('moves the canvas onto the whole device pixel nearest to where the text starts, across and down, and says by what part of a pixel its glyphs are to be drawn off it, none where the text starts on a pixel, as Chromium draws a text off the pixel it starts within, half a pixel at 125%', () => {
    assert.deepStrictEqual(nudgeOf(16.4, 71.2, 1.25), {
      shift: -0.5,
      left: 0.4,
      top: 0,
    });
    assert.deepStrictEqual(nudgeOf(16, 71.6, 1.25), {
      shift: 0,
      left: 0,
      top: 0.4,
    });
    assert.deepStrictEqual(nudgeOf(70, 88, 1), { shift: 0, left: 0, top: 0 });
  });

  test('gives a frame little time for new glyphs while the rows keep changing, so scrolling stays smooth, and plenty once they rested, so a text opened is drawn whole at once', () => {
    assert.strictEqual(rasterBudget(8, true, 50), 2);
    assert.strictEqual(rasterBudget(400, true, 2), 50);
  });

  test('keeps the time a frame has while the same rows are drawn again, as a frame finishing the one before it', () => {
    assert.strictEqual(rasterBudget(8, false, 50), 50);
    assert.strictEqual(rasterBudget(400, false, 2), 2);
  });

  test('clamps cell metrics rowHeight and advance to positive integers when DOM measurements are zero', () => {
    const dom = new JSDOM('<!doctype html><div id="host"></div>');
    const prevDoc: unknown = Reflect.get(globalThis, 'document');
    Reflect.set(globalThis, 'document', dom.window.document);
    try {
      const host = dom.window.document.getElementById('host');
      assert.ok(host);
      const metrics = cellMetricsOf(
        host,
        { family: '12px monospace', char: 0, spacing: 0 },
        1,
        0,
        'row',
      );
      assert.ok(metrics.rowHeight >= 1, `rowHeight was ${metrics.rowHeight}`);
      assert.ok(metrics.advance >= 1, `advance was ${metrics.advance}`);
      assert.ok(metrics.baseline > 0, `baseline was ${metrics.baseline}`);
    } finally {
      Reflect.set(globalThis, 'document', prevDoc);
    }
  });

  test('atlasKey distinguishes font, cell metrics, scale, device generation, and subpixel shift', () => {
    const font = { family: '12px monospace', char: 8, spacing: 0 };
    const cell = { rowHeight: 16, baseline: 12, shift: 0 };
    const base = atlasKey(font, cell, 1, 1);
    assert.notStrictEqual(
      base,
      atlasKey({ ...font, family: '14px monospace' }, cell, 1, 1),
    );
    assert.notStrictEqual(base, atlasKey({ ...font, char: 9 }, cell, 1, 1));
    assert.notStrictEqual(base, atlasKey({ ...font, spacing: 1 }, cell, 1, 1));
    assert.notStrictEqual(
      base,
      atlasKey(font, { ...cell, rowHeight: 18 }, 1, 1),
    );
    assert.notStrictEqual(
      base,
      atlasKey(font, { ...cell, baseline: 13 }, 1, 1),
    );
    assert.notStrictEqual(base, atlasKey(font, { ...cell, shift: -0.5 }, 1, 1));
    assert.notStrictEqual(base, atlasKey(font, cell, 2, 1));
    assert.notStrictEqual(base, atlasKey(font, cell, 1, 2));
  });
});
