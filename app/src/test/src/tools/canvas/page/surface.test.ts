import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterEach, suite, test, vi } from 'vitest';
import { CellSurface } from '../../../../../components/cells/page/cellSurface';
import { CellView } from '../../../../../components/cells/page/cellView';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import { plainCells } from '../../../../../lib/page/cellTable';
import { fontOf } from '../../../../../lib/page/textWidths';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { BoardSurface } from '../../../../../tools/canvas/page/surface';

function rectOf(
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
    x: left,
    y: top,
    toJSON: () => ({}),
  };
}

function fakeDevice(maxTextureDimension2D: number) {
  let submits = 0;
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
      submit: () => {
        submits += 1;
      },
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    device: raw as unknown as GPUDevice,
    submits: () => submits,
  };
}

function setupBoardEnv(maxTextureDimension2D: number) {
  const dom = new JSDOM(
    '<!doctype html><style>.board-probe, .board-probe-row, .row { font: 12px monospace; line-height: 16px; color: rgb(220, 220, 220); }</style>' +
      '<div class="board-body"><div class="board-host"></div><span class="board-probe"></span><span class="board-unit"></span><div class="cell-rows"></div></div>',
    { pretendToBeVisual: true },
  );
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

  const gpu = fakeDevice(maxTextureDimension2D);
  vi.spyOn(gpuDeviceModule, 'gpuDevice').mockReturnValue(gpu.device);
  vi.spyOn(gpuDeviceModule, 'gpuGeneration').mockReturnValue(1);

  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('Node', dom.window.Node);
  vi.stubGlobal('Element', dom.window.Element);
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('getComputedStyle', (element: Element) =>
    dom.window.getComputedStyle(element),
  );
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
  vi.stubGlobal('navigator', {
    gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
  });
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('requestIdleCallback', () => 1);
  vi.stubGlobal('cancelIdleCallback', () => {});

  const body = doc.querySelector<HTMLElement>('.board-body');
  const host = doc.querySelector<HTMLElement>('.board-host');
  const probe = doc.querySelector<HTMLElement>('.board-probe');
  const unitProbe = doc.querySelector<HTMLElement>('.board-unit');
  const rowsEl = doc.querySelector<HTMLElement>('.cell-rows');
  assert.ok(body && host && probe && unitProbe && rowsEl);

  let bodyLeft = 0;
  body.getBoundingClientRect = () => rectOf(bodyLeft, 0, 400, 200);
  const surface = new BoardSurface(host, body, probe, unitProbe);
  return {
    doc,
    body,
    host,
    probe,
    rowsEl,
    gpu,
    surface,
    setBodyLeft: (left: number) => {
      bodyLeft = left;
    },
  };
}

function boardWithLabel(text: string): Board {
  return {
    nodes: [
      { id: 'n1', type: 'text', text, x: 0, y: 0, width: 320, height: 80 },
    ],
    edges: [],
  };
}

suite('Canvas BoardSurface glyph atlas lifecycle', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('recovers from GlyphAtlas overflow by resetting and re-emitting the frame once', () => {
    const env = setupBoardEnv(64);
    const spy = vi.spyOn(CellSurface.prototype, 'measured');

    env.surface.draw(boardWithLabel('abcdefghi'), plainCells, {
      column: -1,
      row: -1,
    });
    const lastSurface = spy.mock.contexts.at(-1);
    const lastTiles = spy.mock.results.at(-1)?.value;
    assert.ok(lastSurface instanceof CellSurface && lastTiles !== undefined);
    const generationAfterFirst = lastTiles.generation;
    const submitsBeforeOverflow = env.gpu.submits();

    env.surface.draw(boardWithLabel('jklm'), plainCells, {
      column: -1,
      row: -1,
    });
    assert.ok(lastTiles.generation > generationAfterFirst);
    assert.strictEqual(lastTiles.full, false);
    assert.strictEqual(lastTiles.tilesOf('j').length, 1);
    assert.strictEqual(lastTiles.tilesOf('m').length, 1);
    assert.strictEqual(lastSurface.frame.missing, 0);
    assert.strictEqual(lastSurface.frame.tileCount, 4);
    assert.strictEqual(env.gpu.submits(), submitsBeforeOverflow + 1);
    const rectsOnRecovered = lastSurface.frame.rectCount;

    env.surface.draw(boardWithLabel('jklm'), plainCells, {
      column: -1,
      row: -1,
    });
    assert.strictEqual(lastSurface.frame.rectCount, rectsOnRecovered);

    const generationBeforeOversized = lastTiles.generation;
    env.surface.draw(
      boardWithLabel('abcdefghijklmnopqrstuvwxyz0123456789'),
      plainCells,
      { column: -1, row: -1 },
    );
    assert.strictEqual(lastTiles.generation, generationBeforeOversized + 1);
    assert.strictEqual(lastTiles.full, true);
    assert.ok(lastSurface.frame.tileCount > 0);

    const submitsBeforeAlreadyFull = env.gpu.submits();
    env.surface.draw(boardWithLabel('pq'), plainCells, {
      column: -1,
      row: -1,
    });
    assert.strictEqual(lastTiles.generation, generationBeforeOversized + 2);
    assert.strictEqual(lastTiles.full, false);
    assert.strictEqual(lastSurface.frame.missing, 0);
    assert.strictEqual(lastSurface.frame.tileCount, 2);
    assert.strictEqual(lastTiles.tilesOf('p').length, 1);
    assert.strictEqual(lastTiles.tilesOf('q').length, 1);
    assert.strictEqual(env.gpu.submits(), submitsBeforeAlreadyFull + 1);
    env.surface.dispose();
  });

  test('resets expired GlyphTiles budget via within(Infinity) before drawing text', () => {
    const env = setupBoardEnv(256);
    const spy = vi.spyOn(CellSurface.prototype, 'measured');

    env.surface.draw(boardWithLabel('a'), plainCells, {
      column: -1,
      row: -1,
    });
    const lastSurface = spy.mock.contexts.at(-1);
    const lastTiles = spy.mock.results.at(-1)?.value;
    assert.ok(lastSurface instanceof CellSurface && lastTiles !== undefined);
    lastTiles.within(-10_000);

    env.surface.draw(boardWithLabel('xyz'), plainCells, {
      column: -1,
      row: -1,
    });
    assert.strictEqual(lastTiles.tilesOf('x').length, 1);
    assert.strictEqual(lastTiles.tilesOf('y').length, 1);
    assert.strictEqual(lastTiles.tilesOf('z').length, 1);
    assert.ok(lastSurface.frame.tileCount >= 3);
    env.surface.dispose();
  });

  test('keys its shared GlyphAtlas by subpixel shift and font.spacing and matches CellView', () => {
    const env = setupBoardEnv(256);
    const spy = vi.spyOn(CellSurface.prototype, 'measured');

    vi.stubGlobal('devicePixelRatio', 1.25);
    env.setBodyLeft(16);
    env.surface.draw(boardWithLabel('a'), plainCells, {
      column: -1,
      row: -1,
    });
    const keyShiftZero = spy.mock.calls.at(-1)?.[0];

    env.setBodyLeft(16.4);
    env.surface.draw(boardWithLabel('a'), plainCells, {
      column: -1,
      row: -1,
    });
    const keyShiftHalf = spy.mock.calls.at(-1)?.[0];
    assert.ok(keyShiftZero !== undefined && keyShiftHalf !== undefined);
    assert.notStrictEqual(keyShiftZero, keyShiftHalf);

    env.setBodyLeft(16);
    env.probe.style.letterSpacing = '2px';
    env.surface.draw(boardWithLabel('a'), plainCells, {
      column: -1,
      row: -1,
    });
    const keySpaced = spy.mock.calls.at(-1)?.[0];
    assert.ok(keySpaced !== undefined);
    assert.notStrictEqual(keyShiftZero, keySpaced);
    assert.strictEqual(keySpaced.split('|')[2], '2');

    env.probe.style.letterSpacing = '0px';
    env.surface.draw(boardWithLabel('a'), plainCells, {
      column: -1,
      row: -1,
    });
    const canvasKey = spy.mock.calls.at(-1)?.[0];
    const canvasTiles = spy.mock.results.at(-1)?.value;

    const viewHost = env.doc.createElement('div');
    env.body.append(viewHost);
    const view = new CellView(
      env.gpu.device,
      1,
      viewHost,
      env.rowsEl,
      {
        font: { char: 8, family: fontOf(env.probe), spacing: 0 },
        dotLook: { dot: 2, start: 3, advance: 8, pixel: 0.8 },
      },
      {
        rowClass: 'row',
        lookOf: () => ({
          ground: [0, 0, 0, 1],
          muted: 'rgb(120 120 120)',
          dots: [120, 120, 120, 1],
          dot: [120, 120, 120, 1],
          plain: 'rgb(220 220 220)',
          kinds: new Map(),
          match: { ink: 'rgb(0 0 0)', ground: [255, 255, 0, 1] },
          current: { ink: 'rgb(0 0 0)', ground: [255, 160, 0, 1] },
          occurrence: { ink: 'rgb(0 0 0)', ground: [180, 180, 255, 1] },
          selected: [60, 90, 140, 1],
        }),
        pressedAs: () => undefined,
      },
      {
        origin: () => ({ left: 16, top: 0 }),
        area: () => undefined,
      },
    );
    const cellViewKey = spy.mock.calls.at(-1)?.[0];
    const cellViewTiles = spy.mock.results.at(-1)?.value;
    assert.strictEqual(canvasKey, cellViewKey);
    assert.strictEqual(canvasTiles, cellViewTiles);

    view.dispose();
    env.surface.dispose();
  });

  test('hides the board cursor when another control has focus and keeps it drawn when the OS window loses focus while the board stays activeElement', () => {
    const env = setupBoardEnv(256);
    const { doc, body, host, surface } = env;
    body.tabIndex = 0;
    const other = doc.createElement('input');
    doc.body.append(other);
    let windowFocused = true;
    Object.assign(doc, { hasFocus: () => windowFocused });
    const typing = {
      id: 'n1',
      text: 'hello',
      anchor: 2,
      head: 2,
    };

    surface.draw(
      boardWithLabel('hello'),
      plainCells,
      { column: -1, row: -1 },
      { selected: new Set(), typing },
    );
    assert.strictEqual(host.querySelector('.board-cursor'), null);

    body.focus();
    assert.strictEqual(doc.activeElement, body);
    assert.ok(host.querySelector('.board-cursor') !== null);

    windowFocused = false;
    body.dispatchEvent(new doc.defaultView!.FocusEvent('blur'));
    assert.strictEqual(doc.activeElement, body);
    assert.ok(host.querySelector('.board-cursor') !== null);

    windowFocused = true;
    other.focus();
    assert.strictEqual(doc.activeElement, other);
    assert.strictEqual(host.querySelector('.board-cursor'), null);

    body.focus();
    assert.ok(host.querySelector('.board-cursor') !== null);

    surface.dispose();
  });
});
