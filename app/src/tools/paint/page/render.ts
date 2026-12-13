import { maxImageSize } from '../../../lib/shared/images';
import { encodeBmp } from '../../../lib/page/bmp';
import type { Box } from '../../../lib/shared/geometry';
import type { PaintCanvas, PaintScene } from '../shared/canvas';
import { paintedAssetUrl } from '../shared/images';
import {
  boxTextPadding,
  strokeOffset,
  type BoxObject,
  type PaintFont,
  type PaintObject,
} from '../shared/objects';
import { drawFill } from './fillDrawing';

export interface ResolvedFontSpec {
  readonly family: string;
  readonly sizePx: number;
  readonly lineHeightPx: number;
}

export type FontResolver = (
  font: PaintFont,
  sizeEm: number,
) => ResolvedFontSpec;

export interface PaintRenderContext<
  Img extends { readonly naturalWidth: number } = HTMLImageElement,
> {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  font: string;
  textBaseline: CanvasTextBaseline;
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  fill(): void;
  stroke(): void;
  strokeRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  measureText(text: string): {
    readonly width: number;
    readonly fontBoundingBoxAscent?: number;
    readonly fontBoundingBoxDescent?: number;
  };
  fillText(text: string, x: number, y: number): void;
  drawImage(
    image: Img | HTMLCanvasElement,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

const defaultBaseSizePx = 13;
const defaultLineHeightRatio = 1.4;

function parsePositive(value: string, fallback: number): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function resolveFontSpec(
  font: PaintFont,
  sizeEm: number,
  rootStyle?: Pick<CSSStyleDeclaration, 'getPropertyValue'>,
): ResolvedFontSpec {
  const style =
    rootStyle ??
    (typeof document !== 'undefined' &&
    typeof getComputedStyle === 'function' &&
    document.documentElement !== null
      ? getComputedStyle(document.documentElement)
      : undefined);
  const familyVar =
    font === 'mono' ? '--monospace-font-family' : '--font-family';
  const sizeVar = font === 'mono' ? '--monospace-font-size' : '--font-size';
  const lineVar = font === 'mono' ? '--monospace-line-height' : '--line-height';
  const fallbackFamily = font === 'mono' ? 'monospace' : 'sans-serif';
  const rawFamily = style?.getPropertyValue(familyVar).trim() ?? '';
  const family = rawFamily === '' ? fallbackFamily : rawFamily;
  const baseSize = parsePositive(
    style?.getPropertyValue(sizeVar) ?? '',
    defaultBaseSizePx,
  );
  const lineRatio = parsePositive(
    style?.getPropertyValue(lineVar) ?? '',
    defaultLineHeightRatio,
  );
  const sizePx = Math.max(1, Math.round(baseSize * sizeEm));
  const lineHeightPx = Math.max(sizePx, Math.round(sizePx * lineRatio));
  return { family, sizePx, lineHeightPx };
}

function canvasFontOf(spec: ResolvedFontSpec): string {
  return `${spec.sizePx}px ${spec.family}`;
}

export function wrapBoxText(
  measureWidth: (text: string) => number,
  text: string,
  maxWidth: number,
): string[] {
  const paragraphs = text.split('\n');
  if (!Number.isFinite(maxWidth) || maxWidth <= 0) {
    return paragraphs;
  }
  const lines: string[] = [];
  for (const paragraph of paragraphs) {
    if (paragraph.length === 0) {
      lines.push('');
      continue;
    }
    const startCount = lines.length;
    const tokens = paragraph.match(/\S+|\s+/g) ?? [paragraph];
    let current = '';
    for (const token of tokens) {
      const candidate = current + token;
      if (measureWidth(candidate) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (/^\s+$/.test(token)) {
        if (current.length > 0) {
          lines.push(current.trimEnd());
          current = '';
        }
        continue;
      }
      if (current.length > 0) {
        lines.push(current.trimEnd());
        current = '';
      }
      if (measureWidth(token) <= maxWidth) {
        current = token;
      } else {
        let chunk = '';
        for (const char of token) {
          const next = chunk + char;
          if (chunk.length > 0 && measureWidth(next) > maxWidth) {
            lines.push(chunk);
            chunk = char;
          } else {
            chunk = next;
          }
        }
        current = chunk;
      }
    }
    if (current.length > 0 || lines.length === startCount) {
      lines.push(current);
    }
  }
  return lines;
}

const minAutoTextWidth = 24;
const autoWidthBuffer = 4;

let measureContext: CanvasRenderingContext2D | null | undefined;

function textMeasureContext(): CanvasRenderingContext2D | null {
  if (measureContext !== undefined) {
    return measureContext;
  }
  if (typeof document === 'undefined') {
    measureContext = null;
    return null;
  }
  const canvas = document.createElement('canvas');
  measureContext = canvas.getContext('2d');
  return measureContext;
}

export function fitBoxSize(
  box: BoxObject,
  resolveFont: FontResolver = resolveFontSpec,
  measure?: (text: string, spec: ResolvedFontSpec) => number,
): { readonly width: number; readonly height: number } {
  const spec = resolveFont(box.font, box.fontSizeEm);
  const pad = boxTextPadding(box.borderWidth);
  const measureWidth = (sample: string): number => {
    if (measure !== undefined) {
      return measure(sample, spec);
    }
    const ctx = textMeasureContext();
    if (ctx === null) {
      return sample.length * spec.sizePx * 0.6;
    }
    ctx.font = canvasFontOf(spec);
    return ctx.measureText(sample).width;
  };
  if (box.autoWidth === true) {
    const rawLines = box.text.split('\n');
    const widest = rawLines.reduce(
      (best, line) => Math.max(best, measureWidth(line)),
      0,
    );
    const width = Math.ceil(
      Math.max(minAutoTextWidth, widest + autoWidthBuffer) + pad * 2,
    );
    const height = Math.ceil(
      Math.max(1, rawLines.length) * spec.lineHeightPx + pad * 2,
    );
    return { width, height };
  }
  const innerWidth = Math.max(1, box.width - pad * 2);
  const wrapped = wrapBoxText(measureWidth, box.text, innerWidth);
  const neededHeight = Math.ceil(
    Math.max(1, wrapped.length) * spec.lineHeightPx + pad * 2,
  );
  return {
    width: box.width,
    height:
      box.borderWidth === 0 ? neededHeight : Math.max(box.height, neededHeight),
  };
}

export function drawBase<
  Img extends { readonly naturalWidth: number; readonly naturalHeight: number },
>(
  ctx: PaintRenderContext<Img>,
  image: Img,
  canvas: PaintCanvas | undefined,
): void {
  const { naturalWidth, naturalHeight } = image;
  const { x, y } = canvas ?? { x: 0, y: 0 };
  if (canvas !== undefined) {
    ctx.fillStyle = canvas.background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.clearRect(x, y, naturalWidth, naturalHeight);
  }
  ctx.drawImage(image, x, y, naturalWidth, naturalHeight);
}

export function renderObjects<Img extends { readonly naturalWidth: number }>(
  ctx: PaintRenderContext<Img>,
  objects: readonly PaintObject[],
  options: {
    readonly hiddenTextId?: string;
    readonly resolveFont?: FontResolver;
    readonly imageAsset?: (assetId: string) => Img | undefined;
  } = {},
): void {
  const resolveFont = options.resolveFont ?? resolveFontSpec;
  for (const object of objects) {
    if (object.type === 'image') {
      const asset = options.imageAsset?.(object.assetId);
      if (asset !== undefined && asset.naturalWidth > 0) {
        ctx.drawImage(asset, object.x, object.y, object.width, object.height);
      }
      continue;
    }

    if (object.type === 'fill') {
      ctx.save();
      drawFill(ctx, object);
      ctx.restore();
      continue;
    }

    if (object.type === 'pencil') {
      if (object.points.length === 0) {
        continue;
      }
      ctx.save();
      ctx.strokeStyle = object.color;
      ctx.fillStyle = object.color;
      ctx.lineWidth = object.width;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (object.points.length === 1) {
        const only = object.points[0];
        ctx.beginPath();
        ctx.arc(
          object.x + only.x,
          object.y + only.y,
          object.width / 2,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      } else {
        ctx.beginPath();
        const first = object.points[0];
        ctx.moveTo(object.x + first.x, object.y + first.y);
        for (let i = 1; i < object.points.length; i += 1) {
          const point = object.points[i];
          ctx.lineTo(object.x + point.x, object.y + point.y);
        }
        ctx.stroke();
      }
      ctx.restore();
      continue;
    }

    if (object.borderWidth > 0) {
      ctx.save();
      ctx.strokeStyle = object.color;
      ctx.lineWidth = object.borderWidth;
      ctx.lineJoin = 'miter';
      const offset = strokeOffset(object.borderWidth);
      ctx.strokeRect(
        Math.round(object.x) + offset,
        Math.round(object.y) + offset,
        Math.round(object.width),
        Math.round(object.height),
      );
      ctx.restore();
    }

    if (object.text.length > 0 && object.id !== options.hiddenTextId) {
      const pad = boxTextPadding(object.borderWidth);
      const innerX = object.x + pad;
      const innerY = object.y + pad;
      const innerWidth = Math.max(1, object.width - pad * 2);
      const innerHeight = Math.max(1, object.height - pad * 2);
      const spec = resolveFont(object.font, object.fontSizeEm);
      ctx.save();
      ctx.beginPath();
      ctx.rect(innerX, innerY, innerWidth, innerHeight);
      ctx.clip();
      ctx.fillStyle = object.color;
      ctx.font = canvasFontOf(spec);
      const metrics = ctx.measureText('Mg');
      const ascent = metrics.fontBoundingBoxAscent;
      const descent = metrics.fontBoundingBoxDescent;
      const useAlphabetic =
        typeof ascent === 'number' &&
        typeof descent === 'number' &&
        ascent > 0 &&
        descent >= 0;
      ctx.textBaseline = useAlphabetic ? 'alphabetic' : 'top';
      const lines = wrapBoxText(
        (sample) => ctx.measureText(sample).width,
        object.text,
        object.autoWidth === true ? Infinity : innerWidth,
      );
      const topOffset = useAlphabetic
        ? (spec.lineHeightPx - (ascent + descent)) / 2 + ascent
        : (spec.lineHeightPx - spec.sizePx) / 2;
      for (let i = 0; i < lines.length; i += 1) {
        ctx.fillText(
          lines[i],
          innerX,
          innerY + i * spec.lineHeightPx + topOffset,
        );
      }
      ctx.restore();
    }
  }
}

export function drawnPixels(
  { left, top, width, height }: Box,
  draw: (ctx: CanvasRenderingContext2D) => void,
): Uint8ClampedArray | undefined {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (ctx === null) {
    return undefined;
  }
  ctx.translate(-left, -top);
  draw(ctx);
  return ctx.getImageData(0, 0, width, height).data;
}

export async function loadImageElement(
  url: string,
): Promise<HTMLImageElement | undefined> {
  if (typeof fetch !== 'function' || typeof Image === 'undefined') {
    return undefined;
  }
  try {
    const response = await fetch(url);
    if (!response.ok) {
      return undefined;
    }
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    try {
      return await new Promise<HTMLImageElement | undefined>((resolve) => {
        const element = new Image();
        element.addEventListener('load', () => resolve(element), {
          once: true,
        });
        element.addEventListener('error', () => resolve(undefined), {
          once: true,
        });
        element.src = objectUrl;
      });
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  } catch {
    return undefined;
  }
}

export async function resolveRenderAssets<
  Img extends { readonly naturalWidth: number },
>(
  objects: readonly PaintObject[],
  options: {
    readonly tab?: string;
    readonly imageAsset?: (assetId: string) => Img | undefined;
    readonly loadAsset?: (url: string) => Promise<Img | undefined>;
  } = {},
): Promise<((assetId: string) => Img | undefined) | undefined> {
  const requiredIds = [
    ...new Set(
      objects
        .filter((each) => each.type === 'image')
        .map((each) => each.assetId),
    ),
  ];
  const missingIds = requiredIds.filter((id) => {
    const existing = options.imageAsset?.(id);
    return existing === undefined || existing.naturalWidth <= 0;
  });
  const fetched = new Map<string, Img>();
  if (
    missingIds.length > 0 &&
    options.tab !== undefined &&
    options.loadAsset !== undefined
  ) {
    const tab = options.tab;
    const loadAsset = options.loadAsset;
    await Promise.all(
      missingIds.map(async (assetId) => {
        const loaded = await loadAsset(paintedAssetUrl(tab, assetId));
        if (loaded !== undefined && loaded.naturalWidth > 0) {
          fetched.set(assetId, loaded);
        }
      }),
    );
  }
  const resolveAsset = (id: string) => {
    const existing = options.imageAsset?.(id);
    if (existing !== undefined && existing.naturalWidth > 0) {
      return existing;
    }
    return fetched.get(id);
  };
  for (const id of requiredIds) {
    if (resolveAsset(id) === undefined) {
      return undefined;
    }
  }
  return resolveAsset;
}

export async function renderSceneToBytes(
  image: HTMLImageElement,
  { objects, canvas: area }: PaintScene,
  mimeType: string,
  options: {
    readonly tab?: string;
    readonly resolveFont?: FontResolver;
    readonly imageAsset?: (assetId: string) => HTMLImageElement | undefined;
  } = {},
): Promise<Uint8Array | undefined> {
  if (
    typeof document === 'undefined' ||
    image.naturalWidth <= 0 ||
    image.naturalHeight <= 0
  ) {
    return undefined;
  }
  const resolveAsset = await resolveRenderAssets<HTMLImageElement>(objects, {
    ...(options.tab !== undefined && { tab: options.tab }),
    ...(options.imageAsset !== undefined && { imageAsset: options.imageAsset }),
    loadAsset: loadImageElement,
  });
  if (resolveAsset === undefined) {
    return undefined;
  }
  const canvas = document.createElement('canvas');
  canvas.width = area?.width ?? image.naturalWidth;
  canvas.height = area?.height ?? image.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (ctx === null) {
    return undefined;
  }
  drawBase<HTMLImageElement>(ctx, image, area);
  renderObjects<HTMLImageElement>(ctx, objects, {
    ...(options.resolveFont !== undefined && {
      resolveFont: options.resolveFont,
    }),
    imageAsset: resolveAsset,
  });
  if (mimeType === 'image/bmp') {
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const out = encodeBmp(canvas.width, canvas.height, pixels);
    return out.byteLength > 0 && out.byteLength <= maxImageSize
      ? out
      : undefined;
  }
  const quality =
    mimeType === 'image/jpeg' || mimeType === 'image/webp' ? 0.92 : undefined;
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((out) => resolve(out), mimeType, quality);
  });
  if (blob === null || blob.size === 0 || blob.size > maxImageSize) {
    return undefined;
  }
  return new Uint8Array(await blob.arrayBuffer());
}

export function needsPngTranscode(
  file: string | undefined,
  unsaved: boolean,
): boolean {
  if (unsaved || file === undefined) {
    return false;
  }
  return /\.(?:webp|bmp|jpe?g)$/i.test(file);
}
