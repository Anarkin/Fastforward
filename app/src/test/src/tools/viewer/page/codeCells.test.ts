import { strings } from '../../../../../lib/shared/strings';
import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterEach, suite, test, vi } from 'vitest';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import type { TextWidths } from '../../../../../lib/page/textWidths';
import { CodeBlocks } from '../../../../../tools/viewer/page/codeBlocks';
import {
  CodeCells,
  codeRows,
  lineSegments,
  type CodeLook,
} from '../../../../../tools/viewer/page/codeCells';

suite('Code blocks drawn as cells', () => {
  test('makes a row of each line of a code block, each starting after the line break of the one before, an empty line a row of its own and the line break ending the block none', () => {
    assert.deepStrictEqual(
      codeRows('const one = 1;\n\nlast\n').map(({ start, end, row, to }) => [
        start,
        end,
        row.text,
        to,
      ]),
      [
        [0, 15, 'const one = 1;', 14],
        [15, 16, '', 0],
        [16, 21, 'last', 4],
      ],
    );
    assert.deepStrictEqual(
      codeRows('').map(({ row }) => row.text),
      [''],
    );
  });

  test('ends each line of a code block followed by a line break with it, so the cells sign it while whitespace is shown as they sign the lines of a file viewed, and the last line of a block not ended by one with none', () => {
    const lineFeed = strings.symbols.lineFeed;
    assert.deepStrictEqual(
      codeRows('one\n\nlast\n').map(({ row }) => row.ending),
      [lineFeed, lineFeed, lineFeed],
    );
    assert.deepStrictEqual(
      codeRows('one\nlast').map(({ row }) => row.ending),
      [lineFeed, undefined],
    );
  });

  test('gives each row of a code block the colored pieces of its own line, and none to a row it has not', () => {
    const rows = codeRows('const one = 1;\nlast');
    const segmentsOf = lineSegments(rows, [
      [
        { start: 0, end: 5, kind: 'keyword' },
        { start: 12, end: 13, kind: 'number' },
      ],
      [],
    ]);

    assert.deepStrictEqual(
      [
        segmentsOf(rows[0].row),
        segmentsOf(rows[1].row),
        segmentsOf({ start: 99, end: 100, text: 'other' }),
      ],
      [
        [
          { text: 'const', kind: 'keyword' },
          { text: ' one = ' },
          { text: '1', kind: 'number' },
          { text: ';' },
        ],
        [{ text: 'last' }],
        undefined,
      ],
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('recreates CellView on fast WebGPU device recovery and on devicePixelRatio changes', () => {
    const env = setupCodeEnvironment();
    const device1 = env.makeDevice();
    const device2 = env.makeDevice();
    const within = { left: 0, top: 0, right: 400, bottom: 200 };
    const cells = new CodeCells(env.code, 'const a = 1;\n', codeLook(), {
      began: () => {},
      chosen: () => {},
      scroller: () => env.scroller,
    });
    env.sizeBox(env.code);

    cells.shown(device1.device, 1, within);
    const firstCanvas = env.code.querySelector('canvas');
    assert.ok(firstCanvas !== null);
    assert.strictEqual(device1.submits(), 1);
    const widthAt1x = firstCanvas.width;
    assert.ok(widthAt1x > 0);

    cells.shown(device2.device, 2, within, true);
    const secondCanvas = env.code.querySelector('canvas');
    assert.ok(secondCanvas !== null);
    assert.notStrictEqual(secondCanvas, firstCanvas);
    assert.strictEqual(firstCanvas.isConnected, false);
    assert.strictEqual(device2.submits(), 1);

    env.setRatio(2);
    cells.shown(device2.device, 2, within, false);
    const scaledCanvas = env.code.querySelector('canvas');
    assert.ok(scaledCanvas !== null);
    assert.strictEqual(device2.submits(), 2);
    assert.strictEqual(scaledCanvas.width, widthAt1x * 2);

    cells.looked({
      ...codeLook(),
      dotLook: { dot: 2, start: 3, advance: 8, pixel: 1 },
    });
    assert.strictEqual(env.code.querySelector('canvas'), null);
    cells.shown(device2.device, 2, within, false);
    assert.ok(env.code.querySelector('canvas') !== null);
    assert.strictEqual(device2.submits(), 3);

    env.setRatio(3);
    cells.looked({
      ...codeLook(),
      dotLook: { dot: 2, start: 3, advance: 8, pixel: 1 },
    });
    assert.strictEqual(env.code.querySelector('canvas'), null);
    assert.strictEqual(device2.submits(), 3);

    cells.dispose();
  });

  test('CodeBlocks watches devicePixelRatio changes, recreates views on fast GPU recovery and DPI changes, and unsubscribes on dispose', () => {
    const env = setupCodeEnvironment();
    const device1 = env.makeDevice();
    const device2 = env.makeDevice();
    let currentDevice: GPUDevice | undefined = device1.device;
    let currentGeneration = 1;
    let onGpu: (() => void) | undefined;
    vi.spyOn(gpuDeviceModule, 'gpuDevice').mockImplementation(
      () => currentDevice,
    );
    vi.spyOn(gpuDeviceModule, 'gpuGeneration').mockImplementation(
      () => currentGeneration,
    );
    vi.spyOn(gpuDeviceModule, 'watchGpu').mockImplementation((listener) => {
      onGpu = listener;
      return () => {
        if (onGpu === listener) {
          onGpu = undefined;
        }
      };
    });

    const blocks = new CodeBlocks(env.pane);
    blocks.relooked(codeLook());
    blocks.add(env.code, 'const a = 1;\n');
    env.sizeBox(env.code);
    env.flushFrames();

    const firstCanvas = env.code.querySelector('canvas');
    assert.ok(firstCanvas !== null);
    assert.strictEqual(device1.submits(), 1);
    const widthAt1x = firstCanvas.width;

    currentDevice = device2.device;
    currentGeneration = 2;
    onGpu?.();
    env.flushFrames();
    assert.strictEqual(device2.submits(), 1);
    assert.notStrictEqual(env.code.querySelector('canvas'), firstCanvas);

    env.setRatio(2);
    env.fireResolutionChange();
    env.flushFrames();
    const scaledCanvas = env.code.querySelector('canvas');
    assert.ok(scaledCanvas !== null);
    assert.strictEqual(device2.submits(), 2);
    assert.strictEqual(scaledCanvas.width, widthAt1x * 2);

    blocks.dispose();
    assert.strictEqual(env.resolutionListeners(), 0);
    assert.strictEqual(onGpu, undefined);
  });
});

const widths: TextWidths = {
  char: 8,
  of: () => 8,
  boxed: () => undefined,
  scaled: () => undefined,
};

function codeLook(): CodeLook {
  return {
    font: { char: 8, family: '12px monospace', spacing: 0 },
    dotLook: undefined,
    widths,
    showWhitespace: false,
    marking: false,
  };
}

function rectOf(width: number, height: number): DOMRect {
  return {
    left: 0,
    top: 0,
    right: width,
    bottom: height,
    width,
    height,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
}

function sizeBox(el: HTMLElement): void {
  const block = el.querySelector<HTMLElement>('.code-cells');
  if (block !== null) {
    block.getBoundingClientRect = () => rectOf(120, 20);
  }
}

function makeDevice() {
  let submitCount = 0;
  const { promise } = Promise.withResolvers<unknown>();
  const raw = {
    limits: {
      maxTextureDimension2D: 256,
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
        submitCount += 1;
      },
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    device: raw as unknown as GPUDevice,
    submits: () => submitCount,
  };
}

function setupCodeEnvironment() {
  const dom = new JSDOM(
    '<!doctype html><div class="viewer-body"><div class="markdown"><pre><code></code></pre></div></div>',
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

  const resolutionWatchers = new Set<() => void>();
  const matchMedia = (query: string) => ({
    matches: false,
    addEventListener: (_type: string, listener: () => void) => {
      if (query.startsWith('(resolution:')) {
        resolutionWatchers.add(listener);
      }
    },
    removeEventListener: (_type: string, listener: () => void) => {
      if (query.startsWith('(resolution:')) {
        resolutionWatchers.delete(listener);
      }
    },
  });
  Reflect.set(dom.window, 'matchMedia', matchMedia);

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
  class FakeResizeObserver {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  let ratio = 1;
  const setRatio = (next: number) => {
    ratio = next;
    Reflect.set(dom.window, 'devicePixelRatio', next);
    vi.stubGlobal('devicePixelRatio', next);
  };
  setRatio(1);

  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('Node', dom.window.Node);
  vi.stubGlobal('Element', dom.window.Element);
  vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
  vi.stubGlobal('getComputedStyle', (element: Element) =>
    dom.window.getComputedStyle(element),
  );
  vi.stubGlobal('matchMedia', matchMedia);
  vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('navigator', {
    gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
  });
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
    frames.push(cb);
    return frames.length;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {});
  vi.stubGlobal('requestIdleCallback', () => 1);
  vi.stubGlobal('cancelIdleCallback', () => {});

  const scroller = doc.querySelector<HTMLElement>('.viewer-body');
  const pane = doc.querySelector<HTMLElement>('.markdown');
  const pre = doc.querySelector<HTMLElement>('pre');
  const code = doc.querySelector<HTMLElement>('code');
  assert.ok(scroller && pane && pre && code);
  scroller.getBoundingClientRect = () => rectOf(400, 200);
  pre.getBoundingClientRect = () => rectOf(400, 200);

  return {
    scroller,
    pane,
    code,
    sizeBox,
    makeDevice,
    setRatio,
    ratio: () => ratio,
    fireResolutionChange: () => {
      for (const listener of Array.from(resolutionWatchers)) {
        listener();
      }
    },
    resolutionListeners: () => resolutionWatchers.size,
    flushFrames: () => {
      while (frames.length > 0) {
        const cb = frames.shift();
        cb?.(0);
      }
    },
  };
}
