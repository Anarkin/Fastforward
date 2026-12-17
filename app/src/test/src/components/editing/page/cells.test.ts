import * as assert from 'node:assert';
import { EditorState } from '@codemirror/state';
import { JSDOM } from 'jsdom';
import { afterEach, suite, test, vi } from 'vitest';
import * as gpuDeviceModule from '../../../../../components/cells/page/gpuDevice';
import { editorCells } from '../../../../../components/editing/page/cells';
import { EditorSurface } from '../../../../../components/editing/page/surface';
import { plainCells } from '../../../../../lib/page/cellTable';

function fakeGpuDevice(): GPUDevice {
  const { promise } = Promise.withResolvers<unknown>();
  const raw = {
    limits: {
      maxTextureDimension2D: 8192,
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
      submit: () => {},
    },
  };
  return Object.setPrototypeOf(raw, Object.prototype);
}

suite('Editor GPU cells', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('reuses cached TextWidths across frames when snapped advance, font family, spacing, and tabSize stay unchanged, and rebuilds when family changes', async () => {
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
    let zeroWidth = 7.1484375;
    let zeroCanvasCount = 0;
    class CountingOffscreen {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {
        if (width === 0 && height === 0) {
          zeroCanvasCount += 1;
        }
      }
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
          fillRect: () => {},
          fillText: () => {},
          measureText: (text: string) => ({
            width: text === '0' ? zeroWidth : text.length * zeroWidth,
          }),
        };
      }
    }
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', doc);
    vi.stubGlobal(
      'getComputedStyle',
      dom.window.getComputedStyle.bind(dom.window),
    );
    vi.stubGlobal('devicePixelRatio', 1.25);
    vi.stubGlobal('OffscreenCanvas', CountingOffscreen);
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
    vi.spyOn(gpuDeviceModule, 'gpuDevice').mockReturnValue(fakeGpuDevice());
    vi.spyOn(gpuDeviceModule, 'gpuGeneration').mockReturnValue(1);

    const main = doc.querySelector('main');
    assert.ok(main);
    let stampTick = 0;
    const extension = editorCells(plainCells, () => ({
      selected: [],
      showWhitespace: false,
      endingOf: () => undefined,
      colorsOf: () => undefined,
      marks: [],
      stamp: [stampTick],
    }));
    const view = new EditorSurface(
      main,
      EditorState.create({
        doc: 'alpha é\nbeta\ngamma',
        extensions: [extension],
      }),
      plainCells,
    );
    view.contentDOM.style.lineHeight = '20px';
    view.contentDOM.style.fontSize = '12px';
    view.contentDOM.style.fontFamily = 'monospace';
    Object.defineProperty(view.scrollDOM, 'clientWidth', {
      configurable: true,
      value: 400,
    });
    Object.defineProperty(view.scrollDOM, 'clientHeight', {
      configurable: true,
      value: 200,
    });
    view.refit();
    await Promise.resolve();
    await Promise.resolve();

    const countAfterFirstShow = zeroCanvasCount;

    for (let i = 0; i < 5; i += 1) {
      stampTick += 1;
      view.dispatch({ selection: { anchor: i % 5 } });
      await Promise.resolve();
      await Promise.resolve();
    }
    assert.strictEqual(
      zeroCanvasCount,
      countAfterFirstShow,
      'repeated frames with unchanged font/advance must not recreate OffscreenCanvas widths',
    );

    const host = view.scrollDOM.querySelector<HTMLElement>('.editor-cells');
    assert.ok(host);
    assert.strictEqual(
      host.style.height,
      '200px',
      'short document canvas should fill the scroller height so the gutter line runs to the bottom',
    );
    view.contentDOM.style.fontFamily = 'Consolas, monospace';
    zeroWidth = 7.1484375;
    stampTick += 1;
    view.dispatch({ selection: { anchor: 0 } });
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(
      zeroCanvasCount,
      countAfterFirstShow + 1,
      'changing fontFamily with the same snapped advance must rebuild widths',
    );
    const seen = host.seenRows?.();
    assert.ok(seen !== undefined && seen.length > 0);
    Object.defineProperty(view.scrollDOM, 'clientHeight', {
      configurable: true,
      value: 100,
    });
    view.refit();
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(host.style.height, '100px');
    Object.defineProperty(view.scrollDOM, 'clientHeight', {
      configurable: true,
      value: 502,
    });
    vi.spyOn(view.scrollDOM, 'getBoundingClientRect').mockReturnValue({
      x: 0,
      y: 0,
      left: 0,
      top: 0,
      right: 400,
      bottom: 501.6,
      width: 400,
      height: 501.6,
      toJSON: () => ({}),
    });
    view.refit();
    await Promise.resolve();
    await Promise.resolve();
    assert.strictEqual(
      host.style.height,
      '501.6px',
      'fractional-DPI viewport height must not round above the scroller rect and cause a 1px phantom scrollbar',
    );
    view.destroy();
  });
});
