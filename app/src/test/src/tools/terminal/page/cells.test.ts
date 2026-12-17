import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
import {
  cellHeightFor,
  cellOf,
  letterSpacingFor,
  lineHeightFor,
  terminalFont,
} from '../../../../../tools/terminal/page/cells';

function xtermRow(lineHeight: number, glyph: number, ratio: number): number {
  return Math.floor(Math.ceil(glyph * ratio) * lineHeight);
}

suite('Terminal line height', () => {
  test('makes a row as many device pixels tall as a line of the diff, at every display scale, as xterm.js rounds its rows to them', () => {
    for (const ratio of [1, 1.25, 1.5, 1.75, 2, 3]) {
      for (const [row, glyph] of [
        [17, 15.84],
        [17, 14.0625],
        [20, 16.5],
        [14, 13.97],
      ]) {
        assert.strictEqual(
          xtermRow(lineHeightFor(row, glyph, ratio), glyph, ratio),
          Math.round(row * ratio),
          `${row}px rows of ${glyph}px glyphs at ${ratio}`,
        );
      }
    }
  });

  test('keeps the line height at 1 for lines shorter than the glyphs, the least xterm.js takes', () => {
    assert.strictEqual(lineHeightFor(12, 15.84, 1), 1);
    assert.strictEqual(cellHeightFor(12, 15.84, 1), 16);
    assert.strictEqual(
      cellHeightFor(12, 15.84, 1.5),
      Math.ceil(15.84 * 1.5) / 1.5,
    );
    assert.strictEqual(cellHeightFor(17, 15.84, 1), 17);
  });

  test('reports a cell height at least as tall as xterm.js renders when line height is tighter than the font glyphs', () => {
    const dom = new JSDOM('<!doctype html><span></span>');
    const probe = dom.window.document.querySelector('span');
    assert.ok(probe);
    const style = dom.window.document.createElement('span').style;
    style.fontFamily = 'monospace';
    style.fontSize = '12px';
    style.width = '7.2px';
    style.lineHeight = '12px';
    dom.window.getComputedStyle = () => style;
    vi.stubGlobal('getComputedStyle', () => style);
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal(
      'OffscreenCanvas',
      class {
        getContext() {
          return {
            font: '',
            measureText: () => ({
              width: 7.2,
              fontBoundingBoxAscent: 12.1,
              fontBoundingBoxDescent: 3.74,
            }),
          };
        }
      },
    );
    try {
      assert.deepStrictEqual(cellOf(probe), { width: 7, height: 16 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

function webglCell(advance: number, glyph: number, ratio: number): number {
  return Math.floor(glyph * ratio) + letterSpacingFor(advance, glyph, ratio);
}

suite('Terminal letter spacing', () => {
  test('makes a WebGL cell as wide as a character of the diff, which the page spaces a whole number of device pixels apart, as WebGL rounds glyphs down to whole device pixels', () => {
    for (const ratio of [1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3]) {
      for (const [width, glyph] of [
        [7.2, 7.199999809265137],
        [7.2, 7.2],
        [6.6, 6.599999904632568],
        [7.8, 7.800000190734863],
      ]) {
        const advance = Math.round(width * ratio) / ratio;
        assert.strictEqual(
          webglCell(advance, glyph, ratio),
          Math.round(width * ratio),
          `${width}px characters at ${ratio}`,
        );
      }
    }
  });
});

suite('Terminal font', () => {
  test('takes the monospace font of the theme, falling back to 12 pixels for a size it cannot read', () => {
    assert.deepStrictEqual(terminalFont('Consolas, monospace', '13px'), {
      fontFamily: 'Consolas, monospace',
      fontSize: 13,
    });
    assert.strictEqual(terminalFont('monospace', 'large').fontSize, 12);
  });
});
