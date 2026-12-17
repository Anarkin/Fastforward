import { blendConstantOf, cssOf, type Rgba } from './cellColors';
import { CellFrame, rectBytes, tileBytes } from './cellFrame';
import { GlyphAtlas } from './glyphAtlas';
import { GlyphTiles, type CellMetrics } from './glyphTiles';
import { bufferUsage, isGpuContext, shaderStage } from './gpuDevice';
import { ShapeLayer, type Shape } from './shapeLayer';
import { scissorOf } from './scissor';
import { opaqueTile, TileBatches } from './tileBatches';

const placed = `
  var out: Placed;
  out.position = vec4f(
    at.x / view.size.x * 2.0 - 1.0,
    1.0 - at.y / view.size.y * 2.0,
    0.0,
    1.0,
  );`;

const pulled = `
@group(1) @binding(0) var<storage, read> records: array<u32>;

fn low(word: u32) -> f32 {
  return f32(bitcast<i32>(word << 16u) >> 16u);
}

fn high(word: u32) -> f32 {
  return f32(bitcast<i32>(word) >> 16u);
}

fn pair(word: u32) -> vec2f {
  return vec2f(low(word), high(word));
}

fn corner(vertex: u32) -> vec2f {
  var corners = array<u32, 6>(0u, 1u, 2u, 2u, 1u, 3u);
  let turned = corners[vertex % 6u];
  return vec2f(f32(turned & 1u), f32(turned >> 1u));
}`;

const rectShader = `
struct View { size: vec2f };
@group(0) @binding(0) var<uniform> view: View;
${pulled}

struct Placed {
  @builtin(position) position: vec4f,
  @location(0) @interpolate(flat) fill: vec4f,
};

@vertex fn placedRect(@builtin(vertex_index) vertex: u32) -> Placed {
  let record = vertex / 6u * ${rectBytes / 4}u;
  let at = pair(records[record]) + corner(vertex) * pair(records[record + 1u]);
  ${placed}
  out.fill = unpack4x8unorm(records[record + 2u]);
  return out;
}

@fragment fn filled(rect: Placed) -> @location(0) vec4f {
  return vec4f(rect.fill.rgb, 1.0);
}`;

const tileShader = `
struct View { size: vec2f };
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var tiles: texture_2d<f32>;
${pulled}

override lighter: f32 = 1.0;

struct Placed {
  @builtin(position) position: vec4f,
  @location(0) texel: vec2f,
  @location(1) @interpolate(flat) under: vec3f,
};

@vertex fn placedTile(@builtin(vertex_index) vertex: u32) -> Placed {
  let record = vertex / 6u * ${tileBytes / 4}u;
  let reach = corner(vertex) * pair(records[record + 2u]);
  let at = pair(records[record]) + reach;
  ${placed}
  out.texel = pair(records[record + 1u]) + reach;
  out.under = unpack4x8unorm(records[record + 3u]).rgb;
  return out;
}

@fragment fn changed(tile: Placed) -> @location(0) vec4f {
  let drawn = textureLoad(tiles, vec2<i32>(tile.texel), 0).rgb;
  return vec4f(max((drawn - tile.under) * lighter, vec3f(0.0)), 0.0);
}

@fragment fn copied(tile: Placed) -> @location(0) vec4f {
  return textureLoad(tiles, vec2<i32>(tile.texel), 0);
}`;

const overShader = `
struct View { size: vec2f };
@group(0) @binding(0) var<uniform> view: View;
@group(0) @binding(1) var tiles: texture_2d<f32>;
${pulled}

struct Placed {
  @builtin(position) position: vec4f,
  @location(0) texel: vec2f,
  @location(1) @interpolate(flat) under: vec3f,
  @location(2) @interpolate(flat) ink: vec3f,
};

@vertex fn placedTile(@builtin(vertex_index) vertex: u32) -> Placed {
  let record = vertex / 6u * ${tileBytes / 4}u;
  let reach = corner(vertex) * pair(records[record + 2u]);
  let at = pair(records[record]) + reach;
  ${placed}
  out.texel = pair(records[record + 1u]) + reach;
  out.under = unpack4x8unorm(records[record + 3u]).rgb;
  out.ink = unpack4x8unorm(records[record + 4u]).rgb;
  return out;
}

@fragment fn covered(tile: Placed) -> @location(0) vec4f {
  let drawn = textureLoad(tiles, vec2<i32>(tile.texel), 0).rgb;
  let diff = tile.ink - tile.under;
  let span = abs(diff);
  let valid = span >= vec3f(0.5 / 255.0);
  let raw = clamp(
    (drawn - tile.under) / select(vec3f(1.0), diff, valid),
    vec3f(0.0),
    vec3f(1.0),
  );
  let best = select(
    select(raw.b, raw.g, span.g >= span.b),
    raw.r,
    span.r >= span.g && span.r >= span.b,
  );
  let mask = select(vec3f(best), raw, valid);
  return vec4f(mask, 0.0);
}`;

const firstRoom = 1 << 16;

const coveredOver: GPUBlendComponent = {
  operation: 'add',
  srcFactor: 'constant',
  dstFactor: 'one-minus-src',
};

const addedTo: GPUBlendComponent = {
  operation: 'add',
  srcFactor: 'one',
  dstFactor: 'one',
};

const takenFrom: GPUBlendComponent = {
  operation: 'reverse-subtract',
  srcFactor: 'one',
  dstFactor: 'one',
};

const alphaOver: GPUBlendComponent = {
  operation: 'add',
  srcFactor: 'src-alpha',
  dstFactor: 'one-minus-src-alpha',
};

const kept: GPUBlendComponent = {
  operation: 'add',
  srcFactor: 'zero',
  dstFactor: 'one',
};

const cornersOfEach = 6;

interface Glyphs {
  readonly key: string;
  readonly atlas: GlyphAtlas;
  readonly tiles: GlyphTiles;
  users: number;
}

interface Measured {
  readonly glyphs: Glyphs;
  readonly group: GPUBindGroup;
}

interface Room {
  buffer: GPUBuffer;
  group: GPUBindGroup;
  size: number;
}

const sparesKept = 1;

class CellDrawing {
  readonly format = navigator.gpu.getPreferredCanvasFormat();
  readonly rects: GPURenderPipeline;
  readonly over: GPURenderPipeline;
  readonly lighter: GPURenderPipeline;
  readonly darker: GPURenderPipeline;
  readonly copied: GPURenderPipeline;
  readonly rectGroups: GPUBindGroupLayout;
  readonly tileGroups: GPUBindGroupLayout;
  readonly recordGroups: GPUBindGroupLayout;
  private readonly glyphs = new Map<string, Glyphs>();

  constructor(private readonly device: GPUDevice) {
    const { format } = this;
    const sized: GPUBindGroupLayoutEntry = {
      binding: 0,
      visibility: shaderStage.vertex,
      buffer: {},
    };
    this.rectGroups = device.createBindGroupLayout({ entries: [sized] });
    this.tileGroups = device.createBindGroupLayout({
      entries: [
        sized,
        { binding: 1, visibility: shaderStage.fragment, texture: {} },
      ],
    });
    this.recordGroups = device.createBindGroupLayout({
      entries: [
        {
          binding: 0,
          visibility: shaderStage.vertex,
          buffer: { type: 'read-only-storage' },
        },
      ],
    });
    const rectModule = device.createShaderModule({ code: rectShader });
    const tileModule = device.createShaderModule({ code: tileShader });
    const overModule = device.createShaderModule({ code: overShader });
    this.rects = device.createRenderPipeline({
      layout: device.createPipelineLayout({
        bindGroupLayouts: [this.rectGroups, this.recordGroups],
      }),
      vertex: { module: rectModule },
      fragment: { module: rectModule, targets: [{ format }] },
    });
    const tiled = device.createPipelineLayout({
      bindGroupLayouts: [this.tileGroups, this.recordGroups],
    });
    this.over = device.createRenderPipeline({
      layout: tiled,
      vertex: { module: overModule },
      fragment: {
        module: overModule,
        targets: [{ format, blend: { color: coveredOver, alpha: kept } }],
      },
    });
    const blended = (
      color: GPUBlendComponent,
      lighter: number,
    ): GPURenderPipeline =>
      device.createRenderPipeline({
        layout: tiled,
        vertex: { module: tileModule, entryPoint: 'placedTile' },
        fragment: {
          module: tileModule,
          entryPoint: 'changed',
          constants: { lighter },
          targets: [{ format, blend: { color, alpha: kept } }],
        },
      });
    this.lighter = blended(addedTo, 1);
    this.darker = blended(takenFrom, -1);
    this.copied = device.createRenderPipeline({
      layout: tiled,
      vertex: { module: tileModule, entryPoint: 'placedTile' },
      fragment: {
        module: tileModule,
        entryPoint: 'copied',
        targets: [{ format, blend: { color: alphaOver, alpha: kept } }],
      },
    });
  }

  taken(key: string, metrics: CellMetrics): Glyphs {
    let glyphs = this.glyphs.get(key);
    if (glyphs === undefined) {
      const atlas = new GlyphAtlas(this.device, metrics);
      glyphs = {
        key,
        atlas,
        tiles: new GlyphTiles(metrics, atlas.size, atlas),
        users: 0,
      };
    }
    this.glyphs.delete(key);
    this.glyphs.set(key, glyphs);
    glyphs.users++;
    return glyphs;
  }

  left(glyphs: Glyphs): void {
    glyphs.users--;
    const unused = [...this.glyphs.values()].filter(({ users }) => users === 0);
    for (const spare of unused.slice(0, -sparesKept)) {
      spare.atlas.dispose();
      this.glyphs.delete(spare.key);
    }
  }

  dispose(): void {
    for (const glyphs of this.glyphs.values()) {
      glyphs.atlas.dispose();
    }
    this.glyphs.clear();
  }
}

const drawings = new WeakMap<GPUDevice, CellDrawing>();

function drawingOf(device: GPUDevice): CellDrawing {
  let drawing = drawings.get(device);
  if (drawing === undefined) {
    drawing = new CellDrawing(device);
    drawings.set(device, drawing);
    const created = drawing;
    void device.lost.then(() => {
      if (drawings.get(device) === created) {
        drawings.delete(device);
      }
      created.dispose();
    });
  }
  return drawing;
}

export class CellSurface {
  readonly canvas: HTMLCanvasElement;
  readonly frame = new CellFrame();
  readonly under = new CellFrame();
  private readonly context: GPUCanvasContext;
  private readonly drawing: CellDrawing;
  private readonly view: GPUBuffer;
  private readonly rectGroup: GPUBindGroup;
  private readonly rectRoom: Room;
  private readonly tileRoom: Room;
  private readonly batches = new TileBatches();
  private underRects: Room | undefined;
  private underTiles: Room | undefined;
  private clip = 0;
  private clipTop = 0;
  private measure: Measured | undefined;
  private textured:
    { readonly texture: GPUTexture; readonly group: GPUBindGroup } | undefined;
  private shapeLayer: ShapeLayer | undefined;
  private underShapeLayer: ShapeLayer | undefined;
  private ground: Rgba = [0, 0, 0, 1];

  constructor(
    readonly device: GPUDevice,
    page: Document = document,
  ) {
    this.canvas = page.createElement('canvas');
    this.canvas.className = 'cell-canvas';
    const context: unknown = this.canvas.getContext('webgpu');
    if (!isGpuContext(context)) {
      throw new Error('No WebGPU to draw cells with');
    }
    this.context = context;
    this.drawing = drawingOf(device);
    context.configure({
      device,
      format: this.drawing.format,
      alphaMode: 'opaque',
    });
    this.view = device.createBuffer({
      size: 16,
      usage: bufferUsage.uniform | bufferUsage.copyDst,
    });
    this.rectGroup = device.createBindGroup({
      layout: this.drawing.rectGroups,
      entries: [{ binding: 0, resource: { buffer: this.view } }],
    });
    this.rectRoom = this.roomOf(firstRoom);
    this.tileRoom = this.roomOf(firstRoom);
  }

  private maxStorageBytes(): number {
    const limits = this.device.limits;
    return Math.min(
      limits?.maxBufferSize ?? Number.MAX_SAFE_INTEGER,
      limits?.maxStorageBufferBindingSize ?? Number.MAX_SAFE_INTEGER,
    );
  }

  private roomOf(size: number): Room {
    const clamped = Math.max(4, Math.min(size, this.maxStorageBytes()));
    const buffer = this.device.createBuffer({
      size: clamped,
      usage: bufferUsage.storage | bufferUsage.copyDst,
    });
    return {
      size: clamped,
      buffer,
      group: this.device.createBindGroup({
        layout: this.drawing.recordGroups,
        entries: [{ binding: 0, resource: { buffer } }],
      }),
    };
  }

  private filled(room: Room, data: ArrayBuffer, bytes: number): GPUBindGroup {
    const limit = this.maxStorageBytes();
    const clamped = Math.min(bytes, limit);
    if (clamped > room.size) {
      room.buffer.destroy();
      Object.assign(
        room,
        this.roomOf(Math.min(Math.max(clamped, room.size * 2), limit)),
      );
    }
    this.device.queue.writeBuffer(room.buffer, 0, data, 0, clamped);
    return room.group;
  }

  measured(key: string, metrics: CellMetrics): GlyphTiles {
    if (this.measure?.glyphs.key !== key) {
      const before = this.measure?.glyphs;
      const glyphs = this.drawing.taken(key, metrics);
      if (before !== undefined) {
        this.drawing.left(before);
      }
      this.measure = {
        glyphs,
        group: this.device.createBindGroup({
          layout: this.drawing.tileGroups,
          entries: [
            { binding: 0, resource: { buffer: this.view } },
            { binding: 1, resource: glyphs.atlas.texture.createView() },
          ],
        }),
      };
    }
    return this.measure.glyphs.tiles;
  }

  texturedBy(texture: GPUTexture): void {
    if (this.textured?.texture === texture) {
      return;
    }
    this.textured = {
      texture,
      group: this.device.createBindGroup({
        layout: this.drawing.tileGroups,
        entries: [
          { binding: 0, resource: { buffer: this.view } },
          { binding: 1, resource: texture.createView() },
        ],
      }),
    };
  }

  shaped(shapes: readonly Shape[], origin: number): void {
    this.shapeLayer ??= new ShapeLayer(this.device);
    this.shapeLayer.written(
      shapes,
      this.canvas.width,
      this.canvas.height,
      origin,
    );
  }

  underShaped(shapes: readonly Shape[], origin: number): void {
    if (shapes.length === 0 && this.underShapeLayer === undefined) {
      return;
    }
    this.underShapeLayer ??= new ShapeLayer(this.device);
    this.underShapeLayer.written(
      shapes,
      this.canvas.width,
      this.canvas.height,
      origin,
    );
  }

  grounded(ground: Rgba): void {
    this.ground = ground;
    this.canvas.style.background = cssOf(ground);
  }

  clipped(left: number, top = 0): void {
    this.clip = left;
    this.clipTop = top;
  }

  sized(width: number, height: number): void {
    const limit = this.device.limits?.maxTextureDimension2D ?? 8192;
    const clampedWidth = Number.isFinite(width)
      ? Math.max(0, Math.min(Math.trunc(width), limit))
      : 0;
    const clampedHeight = Number.isFinite(height)
      ? Math.max(0, Math.min(Math.trunc(height), limit))
      : 0;
    if (
      this.canvas.width !== clampedWidth ||
      this.canvas.height !== clampedHeight
    ) {
      this.canvas.width = clampedWidth;
      this.canvas.height = clampedHeight;
    }
  }

  private drawTiles(
    pass: GPURenderPassEncoder,
    tileGroup: GPUBindGroup,
    room: Room,
    data: ArrayBuffer,
    count: number,
  ): void {
    const { drawing } = this;
    const plan = this.batches.plan(data, count);
    pass.setBindGroup(0, tileGroup);
    pass.setBindGroup(1, this.filled(room, plan.data, count * tileBytes));
    let overBound = false;
    for (const batch of plan.batches) {
      const vertices = batch.count * cornersOfEach;
      const first = batch.first * cornersOfEach;
      if (batch.ink === opaqueTile) {
        overBound = false;
        pass.setPipeline(drawing.copied);
        pass.draw(vertices, 1, first, 0);
      } else if (batch.ink !== 0) {
        if (!overBound) {
          pass.setPipeline(drawing.over);
          overBound = true;
        }
        pass.setBlendConstant(blendConstantOf(batch.ink));
        pass.draw(vertices, 1, first, 0);
      } else {
        overBound = false;
        pass.setPipeline(drawing.lighter);
        pass.draw(vertices, 1, first, 0);
        pass.setPipeline(drawing.darker);
        pass.draw(vertices, 1, first, 0);
      }
    }
  }

  draw(): void {
    const { device, frame, canvas, measure, ground, drawing } = this;
    const tileGroup = this.textured?.group ?? measure?.group;
    if (tileGroup === undefined || canvas.width === 0 || canvas.height === 0) {
      return;
    }
    measure?.glyphs.tiles.flush();
    device.queue.writeBuffer(
      this.view,
      0,
      new Float32Array([canvas.width, canvas.height, 0, 0]),
    );
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [
        {
          view: this.context.getCurrentTexture().createView(),
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: {
            r: ground[0] / 255,
            g: ground[1] / 255,
            b: ground[2] / 255,
            a: 1,
          },
        },
      ],
    });
    const { under, clip, clipTop } = this;
    const maxBytes = this.maxStorageBytes();
    const maxRects = Math.floor(maxBytes / rectBytes);
    const maxTiles = Math.floor(maxBytes / tileBytes);
    const underRectsCount = Math.min(under.rectCount, maxRects);
    if (underRectsCount > 0) {
      this.underRects ??= this.roomOf(firstRoom);
      pass.setPipeline(drawing.rects);
      pass.setBindGroup(0, this.rectGroup);
      pass.setBindGroup(
        1,
        this.filled(this.underRects, under.rects, underRectsCount * rectBytes),
      );
      pass.draw(underRectsCount * cornersOfEach);
    }
    this.underShapeLayer?.encoded(pass);
    const scissor = scissorOf(clip, clipTop, canvas.width, canvas.height);
    const cut = scissor !== undefined;
    if (cut) {
      pass.setScissorRect(scissor.x, scissor.y, scissor.width, scissor.height);
    }
    const frameRectsCount = Math.min(frame.rectCount, maxRects);
    if (frameRectsCount > 0) {
      pass.setPipeline(drawing.rects);
      pass.setBindGroup(0, this.rectGroup);
      pass.setBindGroup(
        1,
        this.filled(this.rectRoom, frame.rects, frameRectsCount * rectBytes),
      );
      pass.draw(frameRectsCount * cornersOfEach);
    }
    this.shapeLayer?.encoded(pass);
    const frameTilesCount = Math.min(frame.tileCount, maxTiles);
    if (frameTilesCount > 0) {
      this.drawTiles(
        pass,
        tileGroup,
        this.tileRoom,
        frame.tiles,
        frameTilesCount,
      );
    }
    if (cut) {
      pass.setScissorRect(0, 0, canvas.width, canvas.height);
    }
    const underTilesCount = Math.min(under.tileCount, maxTiles);
    if (underTilesCount > 0) {
      this.underTiles ??= this.roomOf(firstRoom);
      this.drawTiles(
        pass,
        tileGroup,
        this.underTiles,
        under.tiles,
        underTilesCount,
      );
    }
    pass.end();
    device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    this.canvas.remove();
    if (this.measure !== undefined) {
      this.drawing.left(this.measure.glyphs);
      this.measure = undefined;
    }
    this.rectRoom.buffer.destroy();
    this.tileRoom.buffer.destroy();
    this.underRects?.buffer.destroy();
    this.underTiles?.buffer.destroy();
    this.shapeLayer?.dispose();
    this.underShapeLayer?.dispose();
    this.view.destroy();
    this.context.unconfigure();
  }
}
