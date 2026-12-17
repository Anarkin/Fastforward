import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
import { CellSurface } from '../../../../../components/cells/page/cellSurface';
import { ShapeLayer } from '../../../../../components/cells/page/shapeLayer';
import { opaqueTile } from '../../../../../components/cells/page/tileBatches';

function fakeWebGpu(limits: {
  readonly maxTextureDimension2D: number;
  readonly maxBufferSize: number;
  readonly maxStorageBufferBindingSize: number;
}) {
  const lost = Promise.withResolvers<unknown>();
  const bufferSizes: number[] = [];
  const writtenSizes: number[] = [];
  let destroyedTextures = 0;
  let destroyedBuffers = 0;
  let drawVertices: number[] = [];
  let passOps: string[] = [];
  let drawCalls: {
    readonly pipeline: string;
    readonly vertices: number;
    readonly first: number;
    readonly blendConstant: unknown;
  }[] = [];
  let currentPipeline = '';
  let currentBlend: unknown;
  const pipelines: {
    readonly name: string;
    readonly blend: unknown;
  }[] = [];
  const device = {
    limits,
    lost: lost.promise,
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createShaderModule: () => ({}),
    createRenderPipeline: (descriptor: {
      readonly fragment?: {
        readonly entryPoint?: string;
        readonly constants?: { readonly lighter?: number };
        readonly targets?: readonly {
          readonly blend?: { readonly color?: { readonly srcFactor?: string } };
        }[];
      };
    }) => {
      const target = descriptor.fragment?.targets?.[0];
      const blend = target?.blend;
      const entryPoint = descriptor.fragment?.entryPoint;
      const lighter = descriptor.fragment?.constants?.lighter;
      const name =
        entryPoint === 'copied'
          ? 'copied'
          : blend === undefined
            ? 'rects'
            : lighter === 1
              ? 'lighter'
              : lighter === -1
                ? 'darker'
                : blend.color?.srcFactor === 'one'
                  ? 'shapes'
                  : 'over';
      pipelines.push({ name, blend });
      return { name };
    },
    createBindGroup: () => ({}),
    createTexture: () => ({
      createView: () => ({}),
      destroy: () => {
        destroyedTextures += 1;
      },
    }),
    createBuffer: ({ size }: { readonly size: number }) => {
      bufferSizes.push(size);
      return {
        destroy: () => {
          destroyedBuffers += 1;
        },
      };
    },
    createCommandEncoder: () => ({
      beginRenderPass: () => ({
        setPipeline: (pipeline: { readonly name?: string }) => {
          currentPipeline = pipeline.name ?? '';
        },
        setBindGroup: () => {},
        setScissorRect: (x: number, y: number, w: number, h: number) => {
          passOps.push(`scissor:${x},${y},${w},${h}`);
        },
        setBlendConstant: (color: unknown) => {
          currentBlend = color;
        },
        draw: (vertices: number, _instances?: number, first = 0) => {
          drawVertices.push(vertices);
          passOps.push(`draw:${currentPipeline}:${vertices}`);
          drawCalls.push({
            pipeline: currentPipeline,
            vertices,
            first,
            blendConstant: currentBlend,
          });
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
    destroyedBuffers: () => destroyedBuffers,
    drawVertices: () => drawVertices,
    passOps: () => passOps,
    drawCalls: () => drawCalls,
    pipelines,
    resetDraws: () => {
      drawVertices = [];
      passOps = [];
      drawCalls = [];
      currentPipeline = '';
      currentBlend = undefined;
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
        surface.frame.tile(i, 0, 0, 0, 8, 16, 0xff111111, 0xffdddddd);
      }
      surface.draw();
      assert.deepStrictEqual(gpu.drawVertices(), [60, 36]);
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

  test('batches monochrome tiles by ink using constant-factor over blending and routes multi-color tiles to lighter/darker delta passes and opaque tiles to the copied pass', () => {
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
        maxBufferSize: 1024 * 1024,
        maxStorageBufferBindingSize: 1024 * 1024,
      });
      const surface = new CellSurface(gpu.device, fakePage());
      surface.sized(200, 100);
      surface.measured('k1', {
        advance: 8,
        rowHeight: 16,
        baseline: 12,
        spacing: 0,
        shift: 0,
        fontAt: () => '12px monospace',
      });
      const overPipeline = gpu.pipelines.find((each) => each.name === 'over');
      assert.ok(overPipeline !== undefined, 'over pipeline must be created');
      assert.deepStrictEqual(overPipeline.blend, {
        color: {
          operation: 'add',
          srcFactor: 'constant',
          dstFactor: 'one-minus-src',
        },
        alpha: {
          operation: 'add',
          srcFactor: 'zero',
          dstFactor: 'one',
        },
      });

      const copiedPipeline = gpu.pipelines.find(
        (each) => each.name === 'copied',
      );
      assert.ok(
        copiedPipeline !== undefined,
        'copied pipeline must be created',
      );
      assert.deepStrictEqual(copiedPipeline.blend, {
        color: {
          operation: 'add',
          srcFactor: 'src-alpha',
          dstFactor: 'one-minus-src-alpha',
        },
        alpha: {
          operation: 'add',
          srcFactor: 'zero',
          dstFactor: 'one',
        },
      });

      const inkA = 0xffcc9955;
      const inkB = 0xffdddddd;
      surface.frame.tile(0, 0, 0, 0, 12, 24, 0xff111111, inkA);
      surface.frame.tile(8, 0, 12, 0, 12, 24, 0xff111111, inkB);
      surface.frame.tile(16, 0, 0, 0, 12, 24, 0xff111111, inkA);
      surface.frame.tile(24, 0, 24, 0, 12, 24, 0xff111111, 0);
      surface.frame.tile(32, 0, 36, 0, 14, 14, 0xff111111, opaqueTile);
      surface.under.tile(0, 0, 0, 0, 12, 24, 0xff111111, inkB);
      gpu.resetDraws();
      surface.draw();

      assert.deepStrictEqual(gpu.drawCalls(), [
        {
          pipeline: 'over',
          vertices: 12,
          first: 0,
          blendConstant: { r: 85 / 255, g: 153 / 255, b: 204 / 255, a: 1 },
        },
        {
          pipeline: 'over',
          vertices: 6,
          first: 12,
          blendConstant: { r: 221 / 255, g: 221 / 255, b: 221 / 255, a: 1 },
        },
        {
          pipeline: 'lighter',
          vertices: 6,
          first: 18,
          blendConstant: { r: 221 / 255, g: 221 / 255, b: 221 / 255, a: 1 },
        },
        {
          pipeline: 'darker',
          vertices: 6,
          first: 18,
          blendConstant: { r: 221 / 255, g: 221 / 255, b: 221 / 255, a: 1 },
        },
        {
          pipeline: 'copied',
          vertices: 6,
          first: 24,
          blendConstant: { r: 221 / 255, g: 221 / 255, b: 221 / 255, a: 1 },
        },
        {
          pipeline: 'over',
          vertices: 6,
          first: 0,
          blendConstant: { r: 221 / 255, g: 221 / 255, b: 221 / 255, a: 1 },
        },
      ]);
      surface.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('encodes underShaped before scissor clipping and frame shapes, resets when emptied, and disposes its layer buffers', () => {
    vi.stubGlobal('navigator', {
      gpu: { getPreferredCanvasFormat: () => 'bgra8unorm' },
    });
    try {
      const gpu = fakeWebGpu({
        maxTextureDimension2D: 2048,
        maxBufferSize: 1024 * 1024,
        maxStorageBufferBindingSize: 1024 * 1024,
      });
      const surface = new CellSurface(gpu.device, fakePage());
      surface.sized(200, 100);
      surface.texturedBy(
        gpu.device.createTexture({
          size: [1, 1],
          format: 'rgba8unorm',
          usage: 0,
        }),
      );
      surface.clipped(0, 20);
      surface.underShaped(
        [
          {
            kind: 'rounded',
            x: 0,
            y: 0,
            width: 200,
            height: 20,
            radius: 4,
            fill: [10, 20, 30, 1],
          },
        ],
        0,
      );
      surface.shaped(
        [
          {
            kind: 'rounded',
            x: 0,
            y: 20,
            width: 200,
            height: 20,
            radius: 4,
            fill: [40, 50, 60, 1],
          },
        ],
        0,
      );
      gpu.resetDraws();
      surface.draw();
      assert.deepStrictEqual(gpu.passOps(), [
        'draw:shapes:6',
        'scissor:0,20,200,80',
        'draw:shapes:6',
        'scissor:0,0,200,100',
      ]);

      surface.underShaped([], 0);
      gpu.resetDraws();
      surface.draw();
      assert.deepStrictEqual(gpu.passOps(), [
        'scissor:0,20,200,80',
        'draw:shapes:6',
        'scissor:0,0,200,100',
      ]);

      const buffersCreated = gpu.bufferSizes.length;
      surface.dispose();
      assert.strictEqual(gpu.destroyedBuffers(), buffersCreated);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
