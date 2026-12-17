import { mostTextureSize } from './glyphAtlas';
import { laidOut } from '../../../lib/page/pixelBoxes';
import { textureUsage } from './gpuDevice';

export interface RunStyle {
  readonly key: string;
  readonly font: string;
  readonly ink: string;
  readonly ground: string;
  readonly baseline: number;
  readonly spacing?: number;
  readonly strike?: { readonly top: number; readonly thickness: number };
}

export interface RunTile {
  readonly u: number;
  readonly v: number;
  readonly width: number;
  readonly height: number;
}

interface Shelf {
  readonly y: number;
  readonly height: number;
  x: number;
}

const mostMeasured = 20_000;

export const runPadding = 2;

export function offsetOf(x: number): number {
  return laidOut(x - Math.floor(x));
}

export class RunAtlas {
  readonly size: number;
  readonly texture: GPUTexture;
  generation = 0;
  full = false;
  textScale = 1;
  private readonly maxTileHeight: number;
  private readonly shelf: OffscreenCanvas;
  private readonly stage: OffscreenCanvasRenderingContext2D;
  private readonly measuring: OffscreenCanvasRenderingContext2D;
  private readonly tiles = new Map<string, RunTile>();
  private readonly widths = new Map<string, number>();
  private readonly shelves: Shelf[] = [];
  private nextY = 0;
  private activeShelf: Shelf | undefined;
  private dirtyFrom = 0;
  private dirtyTo = 0;
  private font = '';
  private spacing = 0;
  private measuredFont = '';
  private measuredSpacing = 0;

  constructor(
    private readonly device: GPUDevice,
    readonly tileHeight: number,
  ) {
    this.size = Math.min(mostTextureSize, device.limits.maxTextureDimension2D);
    this.maxTileHeight = Math.min(Math.max(1, tileHeight), this.size);
    this.shelf = new OffscreenCanvas(this.size, this.maxTileHeight);
    const stage = this.shelf.getContext('2d', { alpha: false });
    const measuring = new OffscreenCanvas(1, 1).getContext('2d');
    if (stage === null || measuring === null) {
      throw new Error('No 2D canvas to draw text on');
    }
    stage.textBaseline = 'alphabetic';
    this.stage = stage;
    this.measuring = measuring;
    this.texture = device.createTexture({
      size: [this.size, this.size],
      format: 'rgba8unorm',
      usage:
        textureUsage.textureBinding |
        textureUsage.copyDst |
        textureUsage.renderAttachment,
    });
  }

  measure(text: string, font: string, spacing = 0): number {
    const key = `${font}\u0000${spacing}\u0000${text}`;
    const known = this.widths.get(key);
    if (known !== undefined) {
      return known * this.textScale;
    }
    if (this.measuredFont !== font) {
      this.measuring.font = font;
      this.measuredFont = font;
    }
    if (this.measuredSpacing !== spacing) {
      this.measuring.letterSpacing = `${spacing}px`;
      this.measuredSpacing = spacing;
    }
    const width = this.measuring.measureText(text).width;
    if (this.widths.size >= mostMeasured) {
      this.widths.clear();
    }
    this.widths.set(key, width);
    return width * this.textScale;
  }

  private allocate(
    width: number,
    height: number,
  ): { readonly shelf: Shelf; readonly x: number } | undefined {
    if (
      this.full ||
      width <= 0 ||
      height <= 0 ||
      width > this.size ||
      height > this.maxTileHeight
    ) {
      return undefined;
    }
    const maxFit = Math.max(height * 2, height + 16);
    let chosen: Shelf | undefined;
    for (const shelf of this.shelves) {
      if (
        shelf.height >= height &&
        shelf.height <= maxFit &&
        shelf.x + width <= this.size &&
        (chosen === undefined || shelf.height < chosen.height)
      ) {
        chosen = shelf;
      }
    }
    if (chosen === undefined) {
      if (this.nextY + height <= this.size) {
        chosen = { y: this.nextY, height, x: 0 };
        this.nextY += height;
        this.shelves.push(chosen);
      } else {
        for (const shelf of this.shelves) {
          if (
            shelf.height >= height &&
            shelf.x + width <= this.size &&
            (chosen === undefined || shelf.height < chosen.height)
          ) {
            chosen = shelf;
          }
        }
        if (chosen === undefined) {
          this.full = true;
          return undefined;
        }
      }
    }
    if (this.activeShelf !== chosen) {
      this.flush();
      this.activeShelf = chosen;
      this.dirtyFrom = chosen.x;
      this.dirtyTo = chosen.x;
    }
    const x = chosen.x;
    chosen.x += width;
    this.dirtyTo = chosen.x;
    return { shelf: chosen, x };
  }

  tile(
    text: string,
    style: RunStyle,
    offset: number,
    height = this.maxTileHeight,
  ): RunTile | undefined {
    const tileH = Math.round(height);
    const key = `${style.key}\u0000${this.textScale}\u0000${offset}\u0000${tileH}\u0000${text}`;
    const known = this.tiles.get(key);
    if (known !== undefined) {
      return known;
    }
    const spacing = style.spacing ?? 0;
    const width =
      Math.ceil(this.measure(text, style.font, spacing) + offset) +
      2 * runPadding;
    const placed = this.allocate(width, tileH);
    if (placed === undefined) {
      return undefined;
    }
    const { shelf, x } = placed;
    const { stage } = this;
    stage.fillStyle = style.ground;
    stage.fillRect(x, 0, width, tileH);
    if (this.font !== style.font) {
      stage.font = style.font;
      this.font = style.font;
    }
    if (this.spacing !== spacing) {
      stage.letterSpacing = `${spacing}px`;
      this.spacing = spacing;
    }
    stage.fillStyle = style.ink;
    stage.save();
    stage.beginPath();
    stage.rect(x, 0, width, tileH);
    stage.clip();
    if (this.textScale === 1) {
      stage.fillText(text, x + runPadding + offset, style.baseline);
    } else {
      stage.translate(x + runPadding + offset, style.baseline);
      stage.scale(this.textScale, this.textScale);
      stage.fillText(text, 0, 0);
    }
    stage.restore();
    if (style.strike !== undefined) {
      stage.save();
      stage.beginPath();
      stage.rect(x, 0, width, tileH);
      stage.clip();
      const left = x + runPadding + Math.round(offset);
      stage.fillRect(
        left,
        style.strike.top,
        x +
          runPadding +
          Math.round(offset + this.measure(text, style.font, spacing)) -
          left,
        style.strike.thickness,
      );
      stage.restore();
    }
    const tile = { u: x, v: shelf.y, width, height: tileH };
    this.tiles.set(key, tile);
    return tile;
  }

  painted(
    key: string,
    width: number,
    ground: string | undefined,
    paint: (context: OffscreenCanvasRenderingContext2D) => void,
    height = this.maxTileHeight,
  ): RunTile | undefined {
    const known = this.tiles.get(key);
    if (known !== undefined) {
      return known;
    }
    const tileW = Math.round(width);
    const tileH = Math.round(height);
    if (ground === undefined) {
      this.flush();
    }
    const placed = this.allocate(tileW, tileH);
    if (placed === undefined) {
      return undefined;
    }
    const { shelf, x } = placed;
    if (ground === undefined) {
      const scratch = new OffscreenCanvas(tileW, tileH);
      const context = scratch.getContext('2d');
      if (context !== null) {
        paint(context);
        this.device.queue.copyExternalImageToTexture(
          { source: scratch },
          { texture: this.texture, origin: [x, shelf.y] },
          [tileW, tileH],
        );
      }
      this.dirtyFrom = this.dirtyTo;
    } else {
      const { stage } = this;
      stage.fillStyle = ground;
      stage.fillRect(x, 0, tileW, tileH);
      stage.save();
      stage.beginPath();
      stage.rect(x, 0, tileW, tileH);
      stage.clip();
      stage.translate(x, 0);
      paint(stage);
      stage.restore();
      this.font = '';
      this.spacing = Number.NaN;
    }
    const tile = { u: x, v: shelf.y, width: tileW, height: tileH };
    this.tiles.set(key, tile);
    return tile;
  }

  flush(): void {
    const shelf = this.activeShelf;
    if (shelf !== undefined && this.dirtyTo > this.dirtyFrom) {
      this.device.queue.copyExternalImageToTexture(
        { source: this.shelf, origin: [this.dirtyFrom, 0] },
        { texture: this.texture, origin: [this.dirtyFrom, shelf.y] },
        [this.dirtyTo - this.dirtyFrom, shelf.height],
      );
      this.dirtyFrom = this.dirtyTo;
    }
  }

  reset(): void {
    this.tiles.clear();
    this.shelves.length = 0;
    this.nextY = 0;
    this.activeShelf = undefined;
    this.dirtyFrom = 0;
    this.dirtyTo = 0;
    this.full = false;
    this.generation++;
  }

  dispose(): void {
    this.texture.destroy();
  }
}
