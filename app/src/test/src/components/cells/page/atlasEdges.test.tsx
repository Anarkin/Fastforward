import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { afterEach, suite, test, vi } from 'vitest';
import { useCellFont } from '../../../../../components/cells/page/cellFont';
import { GlyphAtlas } from '../../../../../components/cells/page/glyphAtlas';
import { GlyphTiles } from '../../../../../components/cells/page/glyphTiles';
import { HeldSurface } from '../../../../../components/cells/page/heldSurface';
import { RunAtlas } from '../../../../../components/cells/page/runAtlas';
import { fitted, putRun } from '../../../../../components/cells/page/runText';
import {
  CellView,
  viewKey,
} from '../../../../../components/cells/page/cellView';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import { look, metrics, rowOf, shown } from './cellFixtures';

interface RecordedCanvas {
  readonly ops: { readonly kind: string; readonly args: readonly unknown[] }[];
  readonly Offscreen: new (width: number, height: number) => unknown;
}

function recordedOffscreen(
  widthOf: (text: string) => number = (t) => t.length * 8,
): RecordedCanvas {
  const ops: { readonly kind: string; readonly args: readonly unknown[] }[] =
    [];
  class FakeOffscreen {
    constructor(
      readonly width: number,
      readonly height: number,
    ) {}
    getContext() {
      return {
        textBaseline: '',
        fillStyle: '',
        font: '',
        letterSpacing: '',
        save: () => ops.push({ kind: 'save', args: [] }),
        restore: () => ops.push({ kind: 'restore', args: [] }),
        beginPath: () => ops.push({ kind: 'beginPath', args: [] }),
        rect: (...args: unknown[]) => ops.push({ kind: 'rect', args }),
        clip: () => ops.push({ kind: 'clip', args: [] }),
        translate: (...args: unknown[]) =>
          ops.push({ kind: 'translate', args }),
        scale: (...args: unknown[]) => ops.push({ kind: 'scale', args }),
        fillRect: (...args: unknown[]) => ops.push({ kind: 'fillRect', args }),
        fillText: (...args: unknown[]) => ops.push({ kind: 'fillText', args }),
        measureText: (text: string) => ({ width: widthOf(text) }),
      };
    }
  }
  return { ops, Offscreen: FakeOffscreen };
}

function fakeGpuDevice(
  maxTextureDimension2D = 256,
  onSubmit?: () => void,
): GPUDevice {
  const { promise } = Promise.withResolvers<unknown>();
  const raw = {
    limits: {
      maxTextureDimension2D,
      maxBufferSize: 1024 * 1024,
      maxStorageBufferBindingSize: 1024 * 1024,
    },
    lost: promise,
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({}),
    createRenderPipeline: () => ({}),
    createBindGroup: () => ({}),
    createTexture: () => ({
      createView: () => ({}),
      destroy: () => {},
    }),
    createBuffer: () => ({ destroy: () => {} }),
    createCommandEncoder: () => ({
      beginRenderPass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        setScissorRect: () => {},
        setBlendConstant: () => {},
        draw: () => {},
        end: () => {},
      }),
      finish: () => ({}),
    }),
    queue: {
      writeBuffer: () => {},
      copyExternalImageToTexture: () => {},
      submit: () => onSubmit?.(),
    },
  };
  return Object.setPrototypeOf(raw, Object.prototype);
}

function fakeDom(): JSDOM {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  const doc = dom.window.document;
  const origCreate = doc.createElement.bind(doc);
  Reflect.set(doc, 'createElement', (tag: string) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      Reflect.set(el, 'getContext', () => ({
        configure: () => {},
        unconfigure: () => {},
        getCurrentTexture: () => ({ createView: () => ({}) }),
      }));
    }
    return el;
  });
  return dom;
}

function FontProbe({
  onRead,
}: {
  readonly onRead: (
    dotLook: ReturnType<typeof useCellFont>['dotLook'],
    onFont: ReturnType<typeof useCellFont>['onFont'],
  ) => void;
}) {
  const { dotLook, onFont } = useCellFont();
  onRead(dotLook, onFont);
  return null;
}

suite('WebGPU atlas, surface, font, and run-text edge cases', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('clips GlyphAtlas.paint and RunAtlas.tile to their tile rects before drawing text', () => {
    const recorded = recordedOffscreen();
    vi.stubGlobal('OffscreenCanvas', recorded.Offscreen);
    const device = fakeGpuDevice(256);

    const glyphAtlas = new GlyphAtlas(device, metrics);
    const tiles = new GlyphTiles(metrics, glyphAtlas.size, glyphAtlas);
    const style = tiles.style('rgb(0 0 0)', [255, 255, 255, 1]);
    recorded.ops.length = 0;
    glyphAtlas.paint(style, 'W', 10, 15, {
      cells: 1,
      centered: false,
      scale: 1,
    });
    const glyphFillIndex = recorded.ops.findIndex(
      (op) => op.kind === 'fillText',
    );
    const glyphClipIndex = recorded.ops.findIndex((op) => op.kind === 'clip');
    const glyphRectOp = recorded.ops.find(
      (op) => op.kind === 'rect' && op.args[0] === 10 && op.args[2] === 15,
    );
    assert.ok(
      glyphRectOp !== undefined,
      'GlyphAtlas.paint must define clip rect',
    );
    assert.ok(
      glyphClipIndex >= 0 && glyphClipIndex < glyphFillIndex,
      'GlyphAtlas.paint must clip before fillText',
    );

    const runAtlas = new RunAtlas(device, 20);
    recorded.ops.length = 0;
    runAtlas.tile(
      'hello',
      {
        key: 'k',
        font: '12px monospace',
        ink: 'rgb(0 0 0)',
        ground: 'rgb(255 255 255)',
        baseline: 14,
      },
      0,
    );
    const runFillIndex = recorded.ops.findIndex((op) => op.kind === 'fillText');
    const runClipIndex = recorded.ops.findIndex((op) => op.kind === 'clip');
    const runRectOp = recorded.ops.find(
      (op) => op.kind === 'rect' && op.args[0] === 0 && op.args[3] === 20,
    );
    assert.ok(runRectOp !== undefined, 'RunAtlas.tile must define clip rect');
    assert.ok(
      runClipIndex >= 0 && runClipIndex < runFillIndex,
      'RunAtlas.tile must clip before fillText',
    );
  });

  test('reattaches the cached canvas in HeldSurface when the host element remounts on the same device', () => {
    const dom = fakeDom();
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('navigator', {
      gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
    });
    const device = fakeGpuDevice(256);
    vi.spyOn(gpuDeviceModule, 'gpuDevice').mockReturnValue(device);

    const held = new HeldSurface('held-canvas');
    const hostA = dom.window.document.createElement('div');
    const hostB = dom.window.document.createElement('div');
    const surfaceA = held.in(hostA);
    assert.ok(surfaceA !== undefined);
    assert.strictEqual(surfaceA.canvas.parentElement, hostA);

    const surfaceB = held.in(hostB);
    assert.strictEqual(surfaceB, surfaceA);
    assert.strictEqual(surfaceA.canvas.parentElement, hostB);
    held.dispose();
  });

  test('truncates fitted text on grapheme cluster boundaries and includes strike geometry in RunAtlas keys', () => {
    const recorded = recordedOffscreen((text) => Array.from(text).length * 10);
    vi.stubGlobal('OffscreenCanvas', recorded.Offscreen);
    const atlas = new RunAtlas(fakeGpuDevice(512), 24);

    assert.strictEqual(fitted(atlas, 'ae\u0301b', '12px monospace', 35), 'a…');
    assert.strictEqual(fitted(atlas, 'a👍🏽b', '12px monospace', 35), 'a…');
    assert.strictEqual(
      fitted(atlas, 'a👨\u200d👩\u200d👧b', '12px monospace', 35),
      'a…',
    );

    const paintA = { rects: [] as number[], tiles: [] as number[] };
    const paintB = { rects: [] as number[], tiles: [] as number[] };
    const runLook = {
      ink: 'rgb(0 0 0)',
      ground: [255, 255, 255, 1] as const,
      markInk: 'rgb(0 0 0)',
      markGround: [255, 255, 0, 1] as const,
      markTop: 0,
      markHeight: 16,
    };
    putRun(paintA, atlas, 1, 0, runLook, {
      text: 'abc',
      font: '12px monospace',
      x: 0,
      baseline: 12,
      inks: [],
      strike: { rise: 4, thickness: 1 },
    });
    putRun(paintB, atlas, 1, 0, runLook, {
      text: 'abc',
      font: '12px monospace',
      x: 0,
      baseline: 12,
      inks: [],
      strike: { rise: 6, thickness: 2 },
    });
    assert.notStrictEqual(
      paintA.tiles[2],
      paintB.tiles[2],
      'distinct strike metrics must not share the same cached atlas tile',
    );
    assert.strictEqual(paintA.tiles.length, 8);
    assert.strictEqual(paintA.tiles[7], 0xff000000);

    const emojiPaint = { rects: [] as number[], tiles: [] as number[] };
    putRun(emojiPaint, atlas, 1, 0, runLook, {
      text: 'hi ✅',
      font: '12px monospace',
      x: 0,
      baseline: 12,
      inks: [],
    });
    assert.strictEqual(emojiPaint.tiles[7], 0);
  });

  test('resets a full glyph atlas and repaints before presenting so CellView avoids a 1-frame partial draw', () => {
    const recorded = recordedOffscreen();
    vi.stubGlobal('OffscreenCanvas', recorded.Offscreen);
    const dom = fakeDom();
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal(
      'getComputedStyle',
      dom.window.getComputedStyle.bind(dom.window),
    );
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal('navigator', {
      gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
    });
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', () => {});
    vi.stubGlobal('requestIdleCallback', () => 1);
    vi.stubGlobal('cancelIdleCallback', () => {});

    let submitted = 0;
    const device = fakeGpuDevice(64, () => {
      submitted += 1;
    });
    const host = dom.window.document.createElement('div');
    const rowsEl = dom.window.document.createElement('div');
    dom.window.document.body.append(rowsEl, host);
    const view = new CellView(
      device,
      1,
      host,
      rowsEl,
      {
        font: { char: 7, family: '12px monospace', spacing: 0 },
        dotLook: undefined,
      },
      {
        rowClass: 'row',
        lookOf: () => look,
        pressedAs: () => undefined,
      },
      {
        origin: () => ({ left: 0, top: 0 }),
        area: () => undefined,
      },
    );

    const events = {
      chosen: () => {},
      move: () => {},
    };
    view.show({
      shown: shown([rowOf('abcdefghij', 0)]),
      columns: 10,
      ahead: [],
      held: [rowOf('abcdefghij', 0)],
      events,
    });
    submitted = 0;
    view.show({
      shown: shown([rowOf('klmn', 0)]),
      columns: 4,
      ahead: [],
      held: [rowOf('klmn', 0)],
      events,
    });
    assert.strictEqual(submitted, 1);
    assert.strictEqual(host.seenGlyphs?.('k').length, 1);
    assert.strictEqual(host.seenGlyphs?.('n').length, 1);
    view.dispose();
  });

  test('recomputes dotLook in useCellFont when devicePixelRatio changes', async () => {
    const dom = fakeDom();
    const listeners: (() => void)[] = [];
    let dpr = 1;
    Object.defineProperty(dom.window, 'devicePixelRatio', {
      configurable: true,
      get: () => dpr,
    });
    Reflect.set(dom.window, 'matchMedia', () => ({
      addEventListener: (_type: string, listener: () => void) =>
        listeners.push(listener),
      removeEventListener: () => {},
    }));
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    let latestDot: ReturnType<typeof useCellFont>['dotLook'];
    let setFontFn: ReturnType<typeof useCellFont>['onFont'] | undefined;
    const root = createRoot(main);
    try {
      act(() => {
        root.render(
          <FontProbe
            onRead={(dotLook, onFont) => {
              latestDot = dotLook;
              setFontFn = onFont;
            }}
          />,
        );
      });
      act(() => {
        setFontFn?.(7.2, '12px monospace', 0);
      });
      const atOne = latestDot;
      assert.ok(atOne !== undefined);

      dpr = 2;
      act(() => {
        for (const listener of listeners.splice(0)) {
          listener();
        }
      });
      assert.notDeepStrictEqual(latestDot, atOne);
      const sampleFont = { char: 7.2, family: '12px monospace', spacing: 0 };
      assert.notStrictEqual(
        viewKey({ font: sampleFont, dotLook: atOne }, 2, 0),
        viewKey({ font: sampleFont, dotLook: latestDot }, 2, 0),
      );
    } finally {
      act(() => {
        root.unmount();
      });
    }
  });

  test('packs compact text, check, and picture tiles onto height-matched shelves in RunAtlas without overflowing on dense thumbnail grids and uploads dirty horizontal subrects', () => {
    const recorded = recordedOffscreen((text) => text.length * 8);
    vi.stubGlobal('OffscreenCanvas', recorded.Offscreen);
    const uploads: {
      readonly sourceOrigin: readonly number[] | undefined;
      readonly destOrigin: readonly number[];
      readonly size: readonly number[];
    }[] = [];
    const device = fakeGpuDevice(4096);
    Reflect.set(
      device.queue,
      'copyExternalImageToTexture',
      (
        source: GPUCopyExternalImageSourceInfo,
        dest: GPUCopyExternalImageDestInfo,
        copySize: GPUExtent3D | Iterable<number>,
      ) => {
        uploads.push({
          sourceOrigin: Array.isArray(source.origin)
            ? source.origin
            : undefined,
          destOrigin: Array.isArray(dest.origin) ? dest.origin : [0, 0],
          size: Array.isArray(copySize) ? copySize : [0, 0],
        });
      },
    );

    const atlas = new RunAtlas(device, 428);
    for (let card = 0; card < 60; card += 1) {
      const pic = atlas.painted(
        `pic-${card}`,
        288,
        'rgb(0 0 0)',
        () => {},
        200,
      );
      assert.ok(pic !== undefined, `picture ${card} should fit`);
      assert.strictEqual(pic.height, 200);
      const check = atlas.painted(
        `check-${card % 4}`,
        28,
        'rgb(0 0 0)',
        () => {},
        28,
      );
      assert.ok(check !== undefined, `check ${card} should fit`);
      assert.strictEqual(check.height, 28);
      for (const label of [
        `photo_${card}`,
        '.png',
        `${card + 1} KB`,
        `2026-01-${String((card % 28) + 1).padStart(2, '0')}`,
      ]) {
        const textTile = atlas.tile(
          label,
          {
            key: 'text',
            font: '24px sans-serif',
            ink: 'rgb(255 255 255)',
            ground: 'rgb(0 0 0)',
            baseline: 28,
          },
          0,
          40,
        );
        assert.ok(textTile !== undefined, `text ${label} should fit`);
        assert.strictEqual(textTile.height, 40);
      }
    }
    atlas.flush();
    assert.strictEqual(atlas.full, false);
    assert.ok(
      uploads.some((u) => (u.sourceOrigin?.[0] ?? 0) > 0 && u.size[0] < 4096),
      'switching back to a partially filled shelf must upload only the newly painted horizontal span',
    );
  });

  test('flushes pending opaque shelf writes before uploading a transparent painted tile from an alpha scratch canvas and never overwrites it on later flushes', () => {
    const contextOptions: unknown[] = [];
    class AlphaTrackingOffscreen {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext(_kind: string, options?: unknown) {
        contextOptions.push(options);
        return {
          textBaseline: '',
          fillStyle: '',
          font: '',
          letterSpacing: '',
          save: () => {},
          restore: () => {},
          beginPath: () => {},
          rect: () => {},
          clip: () => {},
          translate: () => {},
          scale: () => {},
          fillRect: () => {},
          fillText: () => {},
          measureText: (text: string) => ({ width: text.length * 8 }),
        };
      }
    }
    vi.stubGlobal('OffscreenCanvas', AlphaTrackingOffscreen);
    const uploads: {
      readonly sourceWidth: number;
      readonly sourceOrigin: readonly number[] | undefined;
      readonly destOrigin: readonly number[];
      readonly size: readonly number[];
    }[] = [];
    const device = fakeGpuDevice(512);
    Reflect.set(
      device.queue,
      'copyExternalImageToTexture',
      (
        source: GPUCopyExternalImageSourceInfo,
        dest: GPUCopyExternalImageDestInfo,
        copySize: GPUExtent3D | Iterable<number>,
      ) => {
        uploads.push({
          sourceWidth: 'width' in source.source ? source.source.width : 0,
          sourceOrigin: Array.isArray(source.origin)
            ? source.origin
            : undefined,
          destOrigin: Array.isArray(dest.origin) ? dest.origin : [0, 0],
          size: Array.isArray(copySize) ? copySize : [0, 0],
        });
      },
    );

    const atlas = new RunAtlas(device, 32);
    contextOptions.length = 0;

    const firstOpaque = atlas.painted(
      'opaque-1',
      20,
      'rgb(0 0 0)',
      () => {},
      24,
    );
    assert.ok(firstOpaque !== undefined);
    assert.strictEqual(uploads.length, 0);

    let paintCalls = 0;
    const transparent = atlas.painted(
      'alpha-tile',
      16,
      undefined,
      () => {
        paintCalls += 1;
      },
      24,
    );
    assert.ok(transparent !== undefined);
    assert.strictEqual(paintCalls, 1);
    assert.deepStrictEqual(contextOptions, [undefined]);
    assert.deepStrictEqual(uploads, [
      {
        sourceWidth: 512,
        sourceOrigin: [0, 0],
        destOrigin: [0, 0],
        size: [20, 24],
      },
      {
        sourceWidth: 16,
        sourceOrigin: undefined,
        destOrigin: [20, 0],
        size: [16, 24],
      },
    ]);

    atlas.flush();
    assert.strictEqual(uploads.length, 2);

    const cached = atlas.painted(
      'alpha-tile',
      16,
      undefined,
      () => {
        paintCalls += 1;
      },
      24,
    );
    assert.strictEqual(cached, transparent);
    assert.strictEqual(paintCalls, 1);

    const secondOpaque = atlas.painted(
      'opaque-2',
      24,
      'rgb(0 0 0)',
      () => {},
      24,
    );
    assert.ok(secondOpaque !== undefined);
    atlas.flush();
    assert.deepStrictEqual(uploads[2], {
      sourceWidth: 512,
      sourceOrigin: [36, 0],
      destOrigin: [36, 0],
      size: [24, 24],
    });
  });

  test('splits text runs wider than RunAtlas.size across multiple tiles instead of dropping them', () => {
    let measureCalls = 0;
    const recorded = recordedOffscreen((text) => {
      measureCalls += 1;
      return text.length * 10;
    });
    vi.stubGlobal('OffscreenCanvas', recorded.Offscreen);
    const device = fakeGpuDevice(128);
    const atlas = new RunAtlas(device, 24);
    const paint = { rects: [] as number[], tiles: [] as number[] };
    const longText = '0123456789'.repeat(3);
    putRun(
      paint,
      atlas,
      1,
      0,
      {
        ink: 'rgb(0 0 0)',
        ground: [255, 255, 255, 1],
        markInk: 'rgb(0 0 0)',
        markGround: [255, 255, 0, 1],
        markTop: 0,
        markHeight: 24,
      },
      {
        text: longText,
        font: '12px monospace',
        x: 0,
        baseline: 18,
        inks: [],
      },
    );
    assert.strictEqual(paint.tiles.length, 24);
    const xs = [paint.tiles[0], paint.tiles[8], paint.tiles[16]];
    const widths = [paint.tiles[4], paint.tiles[12], paint.tiles[20]];
    assert.deepStrictEqual(xs, [-2, 118, 238]);
    assert.deepStrictEqual(widths, [124, 124, 64]);
    assert.ok(
      widths.every((width) => width !== undefined && width <= atlas.size),
    );
    assert.ok(measureCalls < longText.length);
    const drawn = recorded.ops
      .filter((op) => op.kind === 'fillText')
      .map((op) => String(op.args[0]))
      .join('');
    assert.strictEqual(drawn, longText);
  });
});
