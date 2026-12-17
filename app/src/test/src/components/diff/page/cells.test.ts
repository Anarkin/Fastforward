import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterEach, suite, test, vi } from 'vitest';
import {
  DiffCells,
  rowAt,
  windowAround,
  type CellsShown,
} from '../../../../../components/diff/page/cells';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import type { DiffRow } from '../../../../../components/diff/page/rows';
import type { KeptPaneSelection } from '../../../../../components/diff/page/place';
import { noop } from '../../../../helpers/fixtures';

const heights = [20, 40, 20, 100, 20, 20, 60, 20];

const places = heights.map((size, index) => ({
  start: heights.slice(0, index).reduce((sum, each) => sum + each, 0),
  size,
}));

const placeOf = (index: number) => places[index];

function fakeGpuDevice(): GPUDevice {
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
    createTexture: () => ({ createView: () => ({}), destroy: noop }),
    createBuffer: () => ({ destroy: noop }),
    createCommandEncoder: () => ({
      beginRenderPass: () => ({
        setPipeline: noop,
        setBindGroup: noop,
        setScissorRect: noop,
        setBlendConstant: noop,
        draw: noop,
        end: noop,
      }),
      finish: () => ({}),
    }),
    queue: {
      writeBuffer: noop,
      copyExternalImageToTexture: noop,
      submit: noop,
    },
  };
  return Object.setPrototypeOf(raw, Object.prototype);
}

function fakeDiffDom() {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  const doc = dom.window.document;
  const origCreate = doc.createElement.bind(doc);
  Reflect.set(doc, 'createElement', (tag: string) => {
    const el = origCreate(tag);
    if (tag === 'canvas') {
      Reflect.set(el, 'getContext', () => ({
        configure: noop,
        unconfigure: noop,
        getCurrentTexture: () => ({ createView: () => ({}) }),
      }));
    }
    return el;
  });
  return dom;
}

class FakeOffscreenCanvas {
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
      save: noop,
      restore: noop,
      beginPath: noop,
      rect: noop,
      clip: noop,
      translate: noop,
      scale: noop,
      fillRect: noop,
      fillText: noop,
      measureText: (text: string) => ({ width: text.length * 8 }),
    };
  }
}

suite('Rows of a diff drawn as cells', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('finds the row a place down the diff is in from where each row starts, the first for a place above them all and the last for one below', () => {
    assert.deepStrictEqual(
      [-50, 0, 19, 20, 59, 60, 179, 180, 299, 5000].map((offset) =>
        rowAt(places.length, placeOf, offset),
      ),
      [0, 0, 0, 1, 1, 2, 3, 4, 7, 7],
    );
  });

  test('draws what is in sight and a margin above and below it, from a whole line to a whole line and no further than the rows reach, the rows it touches told with it, so a canvas holds whole lines and a scroll within the margin draws nothing anew', () => {
    assert.deepStrictEqual(
      windowAround(places.length, placeOf, 70, 60, 30, 20),
      { first: 1, last: 3, top: 40, bottom: 160 },
    );
    assert.deepStrictEqual(windowAround(places.length, placeOf, 0, 60, 0, 20), {
      first: 0,
      last: 1,
      top: 0,
      bottom: 60,
    });
    assert.deepStrictEqual(
      windowAround(places.length, placeOf, 250, 100, 40, 20),
      { first: 5, last: 7, top: 200, bottom: 300 },
    );
    assert.strictEqual(windowAround(0, placeOf, 0, 60, 30, 20), undefined);
  });

  test('draws only the lines in sight of a row taller than a canvas may be, as a line of a megabyte wraps onto a hundred screens of rows', () => {
    const tall = [
      { start: 0, size: 20 },
      { start: 20, size: 100_000 },
    ];

    assert.deepStrictEqual(
      windowAround(2, (index) => tall[index], 50_000, 600, 300, 20),
      { first: 1, last: 1, top: 49_700, bottom: 50_900 },
    );
  });

  test('clears chosen and kept selection when dropping the right pane on Side-by-Side to Inline and selects the non-empty left pane on selectAll for deleted files', () => {
    vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
    const dom = fakeDiffDom();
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
      addEventListener: noop,
      removeEventListener: noop,
    }));
    vi.stubGlobal('requestAnimationFrame', () => 1);
    vi.stubGlobal('cancelAnimationFrame', noop);
    vi.stubGlobal('requestIdleCallback', () => 1);
    vi.stubGlobal('cancelIdleCallback', noop);
    vi.spyOn(gpuDeviceModule, 'gpuDevice').mockReturnValue(fakeGpuDevice());

    const list = dom.window.document.createElement('div');
    const spacer = dom.window.document.createElement('div');
    const host0 = dom.window.document.createElement('div');
    const host1 = dom.window.document.createElement('div');
    spacer.append(host0, host1);
    list.append(spacer);
    dom.window.document.body.append(list);
    Object.defineProperty(list, 'clientHeight', {
      configurable: true,
      value: 200,
    });
    list.scrollTop = 0;

    const hosts: HTMLElement[] = [host0, host1];
    const cells = new DiffCells(list, spacer, hosts);
    try {
      const chosenCalls: (string | undefined)[] = [];
      let liveKept: KeptPaneSelection | undefined;
      const keptNow = () => liveKept;
      const keepCalls: (KeptPaneSelection | undefined)[] = [];
      const baseShown = (
        rows: readonly DiffRow[],
        keys: readonly (readonly string[])[],
        boxes: readonly { left: number; right: number; code: number }[],
        stampId: number,
      ): CellsShown => ({
        rows,
        keys,
        wrapping: undefined,
        widths: { char: 8, of: () => 1 },
        font: { char: 8, family: '12px monospace', spacing: 0 },
        dotLook: undefined,
        lineHeight: 20,
        zoom: 1,
        showWhitespace: false,
        syntax: new Map(),
        words: new Map(),
        finds: new Map(),
        foundKey: undefined,
        found: undefined,
        copiesOf: undefined,
        placeOf: (index) => ({ start: index * 20, size: 20 }),
        boxes: () => boxes,
        sideways: () => 0,
        chosen: (copy) => chosenCalls.push(copy),
        kept: () => liveKept,
        keep: (selected) => {
          liveKept = selected;
          keepCalls.push(selected);
        },
        sized: noop,
        stamp: [stampId],
      });

      const deletedRows: DiffRow[] = [
        {
          kind: 'split',
          file: 0,
          left: {
            index: 0,
            line: {
              kind: 'removed',
              oldNumber: 1,
              newNumber: undefined,
              text: 'removed line',
            },
          },
          right: undefined,
        },
      ];
      const bothBoxes = [
        { left: 0, right: 200, code: 40 },
        { left: 200, right: 400, code: 240 },
      ];
      cells.show(baseShown(deletedRows, [['0:0']], bothBoxes, 1));
      cells.selectAll();
      assert.strictEqual(cells.selection()?.pane, 0);

      const twoSidedRows: DiffRow[] = [
        {
          kind: 'split',
          file: 0,
          left: {
            index: 0,
            line: {
              kind: 'removed',
              oldNumber: 1,
              newNumber: undefined,
              text: 'old',
            },
          },
          right: {
            index: 1,
            line: {
              kind: 'added',
              oldNumber: undefined,
              newNumber: 1,
              text: 'newText',
            },
          },
        },
      ];
      cells.show(baseShown(twoSidedRows, [['0:0', '0:1']], bothBoxes, 2));
      liveKept = undefined;
      cells.selectAll();
      assert.strictEqual(cells.selection()?.pane, 1);
      assert.strictEqual(keptNow()?.pane, 1);

      chosenCalls.length = 0;
      keepCalls.length = 0;
      hosts.length = 1;
      const inlineRows: DiffRow[] = [
        {
          kind: 'line',
          file: 0,
          line: {
            kind: 'added',
            oldNumber: undefined,
            newNumber: 1,
            text: 'newText',
          },
        },
      ];
      cells.show(baseShown(inlineRows, [['0:0']], [bothBoxes[0]], 3));
      assert.deepStrictEqual(chosenCalls, [undefined]);
      assert.deepStrictEqual(keepCalls, [undefined]);
      assert.strictEqual(liveKept, undefined);

      hosts.push(host1);
      cells.show(baseShown(twoSidedRows, [['0:0', '0:1']], bothBoxes, 4));
      assert.strictEqual(cells.selection(), undefined);
    } finally {
      cells.dispose();
      dom.window.close();
    }
  });
});
