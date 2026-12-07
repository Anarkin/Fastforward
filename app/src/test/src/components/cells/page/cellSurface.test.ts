import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
import { CellSurface } from '../../../../../components/cells/page/cellSurface';
import { ShapeLayer } from '../../../../../components/cells/page/shapeLayer';

function fakeWebGpu(limits: {
  readonly maxTextureDimension2D: number;
  readonly maxBufferSize: number;
  readonly maxStorageBufferBindingSize: number;
}) {
  const lost = Promise.withResolvers<unknown>();
  const bufferSizes: number[] = [];
  const writtenSizes: number[] = [];
  let destroyedTextures = 0;
  let drawVertices: number[] = [];
  const device = {
    limits,
    lost: lost.promise,
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({}),
    createRenderPipeline: () => ({}),
    createBindGroup: () => ({}),
    createTexture: () => ({
      createView: () => ({}),
      destroy: () => {
        destroyedTextures += 1;
      },
    }),
    createBuffer: ({ size }: { readonly size: number }) => {
      bufferSizes.push(size);
      return { destroy: () => {} };
    },
    createCommandEncoder: () => ({
      beginRenderPass: () => ({
        setPipeline: () => {},
        setBindGroup: () => {},
        setScissorRect: () => {},
        draw: (vertices: number) => {
          drawVertices.push(vertices);
        },
        end: () => {},
      }),
      finish: () => ({}),
    }),
    queue: {
      writeBuffer: (
        _buffer: unknown,
        _offset: number,
        _data: unknown,
        _dataOffset?: number,
        size?: number,
      ) => {
        if (size !== undefined) {
          writtenSizes.push(size);
        }
      },
      copyExternalImageToTexture: () => {},
      submit: () => {},
    },
  };
  return {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    device: device as unknown as GPUDevice,
    lose: () => lost.resolve(undefined),
    bufferSizes,
    writtenSizes,
    destroyedTextures: () => destroyedTextures,
    drawVertices: () => drawVertices,
    resetDraws: () => {
      drawVertices = [];
    },
  };
}

function fakePage() {
  const dom = new JSDOM('<!doctype html>');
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
  return doc;
}

suite('WebGPU cell surface limits and device-loss cleanup', () => {
  test('clamps canvas dimensions and storage buffers to device limits and disposes cached glyph atlases on device loss', async () => {
    vi.stubGlobal('navigator', {
      gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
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
          save: () => {},
          restore: () => {},
          beginPath: () => {},
          rect: () => {},
          clip: () => {},
          fillRect: () => {},
          fillText: () => {},
          measureText: () => ({ width: 8 }),
        };
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
    try {
      const gpu = fakeWebGpu({
        maxTextureDimension2D: 2048,
        maxBufferSize: 128,
        maxStorageBufferBindingSize: 128,
      });
      const surface = new CellSurface(gpu.device, fakePage());
      surface.sized(4000, 3000);
      assert.strictEqual(surface.canvas.width, 2048);
      assert.strictEqual(surface.canvas.height, 2048);

      surface.measured('k1', {
        advance: 8,
        rowHeight: 16,
        baseline: 12,
        spacing: 0,
        shift: 0,
        fontAt: () => '12px monospace',
      });
      for (let i = 0; i < 20; i++) {
        surface.frame.rect(i, 0, 8, 16, 0xff0000ff);
      }
      surface.draw();
      assert.deepStrictEqual(gpu.drawVertices(), [60]);
      assert.ok(
        gpu.bufferSizes.every((size) => size <= 128),
        `buffer sizes exceeded limit: ${String(gpu.bufferSizes)}`,
      );
      assert.ok(
        gpu.writtenSizes.every((size) => size <= 128),
        `written sizes exceeded limit: ${String(gpu.writtenSizes)}`,
      );

      gpu.resetDraws();
      const shapes = new ShapeLayer(gpu.device);
      shapes.written(
        Array.from({ length: 10 }, (_, i) => ({
          kind: 'rect' as const,
          x: i,
          y: 0,
          width: 4,
          height: 4,
          fill: [255, 0, 0, 1] as const,
        })),
        100,
        100,
        0,
      );
      const pass = gpu.device.createCommandEncoder().beginRenderPass(
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion
        {} as GPURenderPassDescriptor,
      );
      shapes.encoded(pass);
      assert.deepStrictEqual(gpu.drawVertices(), [12]);
      assert.ok(
        gpu.bufferSizes.every((size) => size <= 128),
        `shape buffer sizes exceeded limit: ${String(gpu.bufferSizes)}`,
      );

      surface.dispose();
      shapes.dispose();
      assert.strictEqual(gpu.destroyedTextures(), 0);
      gpu.lose();
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.strictEqual(gpu.destroyedTextures(), 1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
