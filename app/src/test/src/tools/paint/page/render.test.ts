import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type {
  BoxObject,
  ImageObject,
  PencilObject,
} from '../../../../../tools/paint/shared/objects';
import { encodeBmp } from '../../../../../lib/page/bmp';
import {
  drawBase,
  fitBoxSize,
  needsPngTranscode,
  renderObjects,
  resolveFontSpec,
  resolveRenderAssets,
  wrapBoxText,
  type PaintRenderContext,
} from '../../../../../tools/paint/page/render';

const fixedMeasure = (s: string) => s.length * 10;

const fixedResolver = () => ({
  family: 'sans-serif',
  sizePx: 20,
  lineHeightPx: 28,
});

function fakeStyle(values: Readonly<Record<string, string>>) {
  return {
    getPropertyValue: (name: string) => values[name] ?? '',
  };
}

suite('Paint Canvas 2D renderer helpers', () => {
  test('resolves app sans and monospace font CSS custom properties with safe fallbacks', () => {
    const style = fakeStyle({
      '--font-family': 'Inter, sans-serif',
      '--font-size': '14px',
      '--line-height': '1.5',
      '--monospace-font-family': 'Cascadia Code, monospace',
      '--monospace-font-size': '12px',
      '--monospace-line-height': '1.25',
    });
    assert.deepStrictEqual(resolveFontSpec('sans', 2, style), {
      family: 'Inter, sans-serif',
      sizePx: 28,
      lineHeightPx: 42,
    });
    assert.deepStrictEqual(resolveFontSpec('mono', 1.5, style), {
      family: 'Cascadia Code, monospace',
      sizePx: 18,
      lineHeightPx: 23,
    });
    const fallback = resolveFontSpec('mono', 1, fakeStyle({}));
    assert.strictEqual(fallback.family, 'monospace');
    assert.strictEqual(fallback.sizePx, 13);
  });

  test('wraps text by words, preserves explicit newlines, and breaks oversized tokens', () => {
    assert.deepStrictEqual(
      wrapBoxText(fixedMeasure, 'alpha beta\ngamma', Infinity),
      ['alpha beta', 'gamma'],
    );
    assert.deepStrictEqual(wrapBoxText(fixedMeasure, 'hello world foo', 100), [
      'hello',
      'world foo',
    ]);
    assert.deepStrictEqual(wrapBoxText(fixedMeasure, 'abcdefgh', 30), [
      'abc',
      'def',
      'gh',
    ]);
    assert.deepStrictEqual(wrapBoxText(fixedMeasure, 'hello ', 50), ['hello']);
  });

  test('fits auto-width text boxes to content and wraps fixed-width boxes', () => {
    const autoBox: BoxObject = {
      id: 't1',
      type: 'box',
      color: '#ff0000',
      borderWidth: 0,
      x: 0,
      y: 0,
      width: 24,
      height: 28,
      text: 'hello\nworld!',
      font: 'sans',
      fontSizeEm: 1,
      autoWidth: true,
    };
    assert.deepStrictEqual(fitBoxSize(autoBox, fixedResolver, fixedMeasure), {
      width: 64,
      height: 56,
    });

    const fixedBox: BoxObject = {
      ...autoBox,
      width: 60,
      height: 28,
      text: 'hello world',
      autoWidth: false,
    };
    assert.deepStrictEqual(fitBoxSize(fixedBox, fixedResolver, fixedMeasure), {
      width: 60,
      height: 56,
    });
  });

  test('renders pencil dots, strokes, rectangles, pasted images, and clipped text while skipping hiddenTextId', () => {
    const calls: string[] = [];
    const ctx: PaintRenderContext<{
      readonly naturalWidth: number;
      readonly naturalHeight: number;
    }> = {
      strokeStyle: '',
      fillStyle: '',
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      font: '',
      textBaseline: 'alphabetic',
      save: () => {
        calls.push('save');
      },
      restore: () => {
        calls.push('restore');
      },
      beginPath: () => {
        calls.push('beginPath');
      },
      moveTo: (x, y) => {
        calls.push(`moveTo:${x},${y}`);
      },
      lineTo: (x, y) => {
        calls.push(`lineTo:${x},${y}`);
      },
      arc: (x, y, r) => {
        calls.push(`arc:${x},${y},${r}`);
      },
      fill: () => {
        calls.push('fill');
      },
      stroke: () => {
        calls.push('stroke');
      },
      strokeRect: (x, y, w, h) => {
        calls.push(`strokeRect:${x},${y},${w},${h}`);
      },
      fillRect: (x, y, w, h) => {
        const color = typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '';
        calls.push(`fillRect:${x},${y},${w},${h}:${color}`);
      },
      clearRect: (x, y, w, h) => {
        calls.push(`clearRect:${x},${y},${w},${h}`);
      },
      rect: () => {
        calls.push('rect');
      },
      clip: () => {
        calls.push('clip');
      },
      measureText: (s) => ({ width: s.length * 10 }),
      fillText: (text) => {
        calls.push(`fillText:${text}`);
      },
      drawImage: (_image, dx, dy, dw, dh) => {
        calls.push(`drawImage:${dx},${dy},${dw},${dh}`);
      },
    };

    const dot: PencilObject = {
      id: 'p1',
      type: 'pencil',
      color: '#ff0000',
      width: 4,
      x: 5,
      y: 6,
      points: [{ x: 0, y: 0 }],
    };
    const stroke: PencilObject = {
      ...dot,
      id: 'p2',
      points: [
        { x: 0, y: 0 },
        { x: 10, y: 20 },
      ],
    };
    const box: BoxObject = {
      id: 'b1',
      type: 'box',
      color: '#0000ff',
      borderWidth: 3,
      x: 10,
      y: 12,
      width: 100,
      height: 50,
      text: 'Hello',
      font: 'sans',
      fontSizeEm: 2,
    };
    const pasted: ImageObject = {
      id: 'i1',
      type: 'image',
      assetId: 'a1',
      x: 3,
      y: 4,
      width: 24,
      height: 16,
    };
    const fakeImg = { naturalWidth: 24, naturalHeight: 16 };

    renderObjects(ctx, [dot, stroke, box, pasted], {
      resolveFont: fixedResolver,
      imageAsset: (id) => (id === 'a1' ? fakeImg : undefined),
    });
    assert.ok(calls.includes('arc:5,6,2'));
    assert.ok(calls.includes('lineTo:15,26'));
    assert.ok(calls.includes('strokeRect:10.5,12.5,100,50'));
    assert.ok(calls.includes('fillText:Hello'));
    assert.ok(calls.includes('drawImage:3,4,24,16'));

    calls.length = 0;
    renderObjects(ctx, [box], {
      hiddenTextId: 'b1',
      resolveFont: fixedResolver,
    });
    assert.ok(calls.includes('strokeRect:10.5,12.5,100,50'));
    assert.ok(!calls.some((each) => each.startsWith('fillText:')));

    calls.length = 0;
    renderObjects(ctx, [
      {
        id: 'f1',
        type: 'fill',
        color: '#00ffff',
        x: 5,
        y: 6,
        width: 4,
        height: 2,
        runs: new Uint8Array([1, 0, 6, 255]),
      },
    ]);
    assert.deepStrictEqual(
      calls.filter((each) => each.startsWith('fillRect:')),
      ['fillRect:6,6,3,1:#00ffff', 'fillRect:5,7,3,1:#00ffff'],
    );

    calls.length = 0;
    drawBase(ctx, fakeImg, undefined);
    assert.deepStrictEqual(calls, ['drawImage:0,0,24,16']);
    calls.length = 0;
    drawBase(ctx, fakeImg, {
      x: -3,
      y: 7,
      width: 50,
      height: 60,
      background: '#111111',
    });
    assert.deepStrictEqual(calls, [
      'fillRect:0,0,50,60:#111111',
      'clearRect:-3,7,24,16',
      'drawImage:-3,7,24,16',
    ]);

    assert.strictEqual(needsPngTranscode('/a/b.webp', false), true);
    assert.strictEqual(needsPngTranscode('/a/b.bmp', false), true);
    assert.strictEqual(needsPngTranscode('/a/b.JPG', false), true);
    assert.strictEqual(needsPngTranscode('/a/b.jpeg', false), true);
    assert.strictEqual(needsPngTranscode('/a/b.png', false), false);
    assert.strictEqual(needsPngTranscode('/a/b.bmp', true), false);
  });

  test('encodes uncompressed bottom-up 32-bit BGRA BMP files and rejects invalid sizes', () => {
    const rgba = new Uint8Array([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 10, 20, 30, 255,
    ]);
    const bmp = encodeBmp(2, 2, rgba);
    assert.strictEqual(bmp.byteLength, 54 + 16);
    const view = new DataView(bmp.buffer, bmp.byteOffset, bmp.byteLength);
    assert.strictEqual(bmp[0], 0x42);
    assert.strictEqual(bmp[1], 0x4d);
    assert.strictEqual(view.getUint32(2, true), 70);
    assert.strictEqual(view.getUint32(10, true), 54);
    assert.strictEqual(view.getInt32(18, true), 2);
    assert.strictEqual(view.getInt32(22, true), 2);
    assert.strictEqual(view.getUint16(28, true), 32);
    assert.deepStrictEqual(
      [...bmp.subarray(54, 62)],
      [255, 0, 0, 255, 30, 20, 10, 255],
    );
    assert.deepStrictEqual(
      [...bmp.subarray(62, 70)],
      [0, 0, 255, 255, 0, 255, 0, 255],
    );
    assert.throws(() => encodeBmp(0, 2, rgba));
    assert.throws(() => encodeBmp(2, 2, new Uint8Array(4)));
  });

  test('aligns text vertically with fontBoundingBoxAscent/Descent when available and fails renderSceneToBytes when an ImageObject asset cannot be resolved', async () => {
    let baseline: CanvasTextBaseline = 'top';
    let drawnY = 0;
    const ctx: PaintRenderContext<{ readonly naturalWidth: number }> = {
      strokeStyle: '',
      fillStyle: '',
      globalAlpha: 1,
      lineWidth: 1,
      lineCap: 'butt',
      lineJoin: 'miter',
      font: '',
      get textBaseline() {
        return baseline;
      },
      set textBaseline(value: CanvasTextBaseline) {
        baseline = value;
      },
      save: () => undefined,
      restore: () => undefined,
      beginPath: () => undefined,
      moveTo: () => undefined,
      lineTo: () => undefined,
      arc: () => undefined,
      fill: () => undefined,
      stroke: () => undefined,
      strokeRect: () => undefined,
      fillRect: () => undefined,
      clearRect: () => undefined,
      rect: () => undefined,
      clip: () => undefined,
      measureText: (s) => ({
        width: s.length * 10,
        fontBoundingBoxAscent: 16,
        fontBoundingBoxDescent: 4,
      }),
      fillText: (_text, _x, y) => {
        drawnY = y;
      },
      drawImage: () => undefined,
    };
    const textBox: BoxObject = {
      id: 'tb1',
      type: 'box',
      color: '#ff0000',
      borderWidth: 0,
      x: 0,
      y: 10,
      width: 100,
      height: 40,
      text: 'Ag',
      font: 'sans',
      fontSizeEm: 1,
    };
    renderObjects(ctx, [textBox], { resolveFont: fixedResolver });
    assert.strictEqual(baseline, 'alphabetic');
    assert.strictEqual(drawnY, 10 + (28 - 20) / 2 + 16);

    const missingImage: ImageObject = {
      id: 'i-missing',
      type: 'image',
      assetId: 'missing-asset',
      x: 0,
      y: 0,
      width: 10,
      height: 10,
    };
    const unresolved = await resolveRenderAssets([missingImage], {
      tab: 't1',
      loadAsset: () => Promise.resolve(undefined),
    });
    assert.strictEqual(unresolved, undefined);
    const broken = await resolveRenderAssets([missingImage], {
      tab: 't1',
      imageAsset: () => ({ naturalWidth: 0 }),
      loadAsset: () => Promise.resolve({ naturalWidth: 0 }),
    });
    assert.strictEqual(broken, undefined);
    const resolved = await resolveRenderAssets([missingImage], {
      tab: 't1',
      loadAsset: () => Promise.resolve({ naturalWidth: 10 }),
    });
    assert.strictEqual(resolved?.('missing-asset')?.naturalWidth, 10);
  });
});
