import { encodeBmp } from '../../../lib/page/bmp';
import { maxImageSize } from '../../../lib/shared/images';
import type { PixelSize } from '../shared/imageHeader';
import {
  bmpOutputTooLarge,
  maxImageCanvasPixels,
  maxImageCanvasSide,
  type ImageOutputMime,
} from '../shared/imagePlan';

export interface ToImageResizeWorker {
  readonly id: number;
  readonly url: string;
  readonly expectedSourceWidth: number;
  readonly expectedSourceHeight: number;
  readonly sourceOrientation?: number | undefined;
  readonly targetWidth: number;
  readonly targetHeight: number;
  readonly mimeType: ImageOutputMime;
  readonly quality?: number | undefined;
}

export interface FromImageResizeWorker {
  readonly id: number;
  readonly ok: boolean;
  readonly bytes?: Uint8Array | undefined;
  readonly width?: number | undefined;
  readonly height?: number | undefined;
  readonly error?: string | undefined;
}

interface ResizeCanvasContext<TSource> {
  fillStyle: string | CanvasGradient | CanvasPattern;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: ImageSmoothingQuality;
  setTransform(
    a: number,
    b: number,
    c: number,
    d: number,
    e: number,
    f: number,
  ): void;
  fillRect(x: number, y: number, width: number, height: number): void;
  drawImage(
    source: TSource,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
  getImageData(
    sx: number,
    sy: number,
    sw: number,
    sh: number,
  ): { readonly data: Uint8ClampedArray };
}

export interface ResizeCanvasLike<TSource = unknown> {
  width: number;
  height: number;
  getContext(type: '2d'): ResizeCanvasContext<TSource> | null;
  convertToBlob(options?: {
    readonly type?: string;
    readonly quality?: number;
  }): Promise<Blob>;
}

interface ResizeBitmapLike {
  readonly width: number;
  readonly height: number;
  close(): void;
}

export interface ResizeEnv<
  TBitmap extends ResizeBitmapLike = ResizeBitmapLike,
  TCanvas extends ResizeCanvasLike<TBitmap | TCanvas> = ResizeCanvasLike,
> {
  readonly fetchBlob: (url: string) => Promise<Blob>;
  readonly decodeBitmap: (blob: Blob) => Promise<TBitmap>;
  readonly createCanvas: (width: number, height: number) => TCanvas;
}

function fitsIntermediateLimit(width: number, height: number): boolean {
  return (
    width >= 1 &&
    height >= 1 &&
    width <= maxImageCanvasSide &&
    height <= maxImageCanvasSide &&
    width * height <= maxImageCanvasPixels
  );
}

export function halvingSteps(
  source: PixelSize,
  target: PixelSize,
): PixelSize[] {
  const steps: PixelSize[] = [];
  let width = source.width;
  let height = source.height;
  while (width > target.width * 2 && height > target.height * 2) {
    width = Math.max(target.width, Math.round(width / 2));
    height = Math.max(target.height, Math.round(height / 2));
    if (width === target.width && height === target.height) {
      break;
    }
    if (fitsIntermediateLimit(width, height)) {
      steps.push({ width, height });
    }
  }
  return steps;
}

function isWebpHeader(bytes: Uint8Array): boolean {
  return (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  );
}

function applyOrientationTransform<TSource>(
  ctx: ResizeCanvasContext<TSource>,
  orientation: number,
  w: number,
  h: number,
): void {
  switch (orientation) {
    case 2:
      ctx.setTransform(-1, 0, 0, 1, w, 0);
      break;
    case 3:
      ctx.setTransform(-1, 0, 0, -1, w, h);
      break;
    case 4:
      ctx.setTransform(1, 0, 0, -1, 0, h);
      break;
    case 5:
      ctx.setTransform(0, 1, 1, 0, 0, 0);
      break;
    case 6:
      ctx.setTransform(0, 1, -1, 0, h, 0);
      break;
    case 7:
      ctx.setTransform(0, -1, -1, 0, h, w);
      break;
    case 8:
      ctx.setTransform(0, -1, 1, 0, 0, w);
      break;
    default:
      break;
  }
}

const defaultResizeEnv: ResizeEnv<ImageBitmap, OffscreenCanvas> = {
  fetchBlob: async (url) => {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Could not load source image (${response.status}).`);
    }
    return response.blob();
  },
  decodeBitmap: (blob) => createImageBitmap(blob),
  createCanvas: (width, height) => new OffscreenCanvas(width, height),
};

function releaseCanvas(canvas: ResizeCanvasLike): void {
  canvas.width = 0;
  canvas.height = 0;
}

async function runResizeJob<
  TBitmap extends ResizeBitmapLike,
  TCanvas extends ResizeCanvasLike<TBitmap | TCanvas>,
>(
  job: ToImageResizeWorker,
  env: ResizeEnv<TBitmap, TCanvas>,
): Promise<Omit<FromImageResizeWorker, 'id'>> {
  if (
    job.mimeType === 'image/bmp' &&
    bmpOutputTooLarge(job.targetWidth, job.targetHeight)
  ) {
    return { ok: false, error: 'Encoded image size is out of bounds.' };
  }
  const blob = await env.fetchBlob(job.url);
  if (blob.size === 0 || blob.size > maxImageSize) {
    return { ok: false, error: 'Source image size is out of bounds.' };
  }
  const header = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
  const manualOrientation =
    job.sourceOrientation !== undefined &&
    job.sourceOrientation >= 2 &&
    job.sourceOrientation <= 8 &&
    isWebpHeader(header)
      ? job.sourceOrientation
      : undefined;

  const bitmap = await env.decodeBitmap(blob);
  let bitmapClosed = false;
  const closeBitmap = () => {
    if (!bitmapClosed) {
      bitmapClosed = true;
      bitmap.close();
    }
  };
  let liveCanvas: TCanvas | undefined;
  const swapCanvas = (next: TCanvas) => {
    if (liveCanvas !== undefined) {
      releaseCanvas(liveCanvas);
    }
    liveCanvas = next;
  };

  try {
    if (bitmap.width < 1 || bitmap.height < 1) {
      return { ok: false, error: 'Decoded image has invalid dimensions.' };
    }

    let current: TBitmap | TCanvas = bitmap;
    let currentSize: PixelSize = { width: bitmap.width, height: bitmap.height };

    if (manualOrientation !== undefined) {
      const swaps = manualOrientation >= 5;
      const orientedW = swaps ? bitmap.height : bitmap.width;
      const orientedH = swaps ? bitmap.width : bitmap.height;
      if (!fitsIntermediateLimit(orientedW, orientedH)) {
        return {
          ok: false,
          error: 'Source image dimensions exceed canvas limit.',
        };
      }
      const oriented = env.createCanvas(orientedW, orientedH);
      liveCanvas = oriented;
      const octx = oriented.getContext('2d');
      if (octx === null) {
        return { ok: false, error: 'Could not initialize 2D canvas context.' };
      }
      applyOrientationTransform(
        octx,
        manualOrientation,
        bitmap.width,
        bitmap.height,
      );
      octx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height);
      closeBitmap();
      current = oriented;
      currentSize = { width: orientedW, height: orientedH };
    }

    if (
      currentSize.width !== job.expectedSourceWidth ||
      currentSize.height !== job.expectedSourceHeight
    ) {
      return {
        ok: false,
        error: 'Source image dimensions do not match planned size.',
      };
    }

    const target: PixelSize = {
      width: job.targetWidth,
      height: job.targetHeight,
    };
    for (const step of halvingSteps(currentSize, target)) {
      const stage = env.createCanvas(step.width, step.height);
      const ctx = stage.getContext('2d');
      if (ctx === null) {
        releaseCanvas(stage);
        return { ok: false, error: 'Could not initialize 2D canvas context.' };
      }
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'low';
      ctx.drawImage(current, 0, 0, step.width, step.height);
      closeBitmap();
      swapCanvas(stage);
      current = stage;
    }

    const finalCanvas = env.createCanvas(target.width, target.height);
    const ctx = finalCanvas.getContext('2d');
    if (ctx === null) {
      releaseCanvas(finalCanvas);
      return { ok: false, error: 'Could not initialize 2D canvas context.' };
    }
    if (job.mimeType === 'image/jpeg') {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, target.width, target.height);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(current, 0, 0, target.width, target.height);
    closeBitmap();
    swapCanvas(finalCanvas);

    let bytes: Uint8Array;
    if (job.mimeType === 'image/bmp') {
      const pixels = ctx.getImageData(0, 0, target.width, target.height).data;
      bytes = encodeBmp(target.width, target.height, pixels);
    } else {
      const encoded = await finalCanvas.convertToBlob({
        type: job.mimeType,
        ...(job.quality !== undefined && {
          quality: Math.max(0.01, Math.min(1, job.quality / 100)),
        }),
      });
      if (encoded.size === 0 || encoded.size > maxImageSize) {
        return { ok: false, error: 'Encoded image size is out of bounds.' };
      }
      bytes = new Uint8Array(await encoded.arrayBuffer());
    }

    if (bytes.byteLength === 0 || bytes.byteLength > maxImageSize) {
      return { ok: false, error: 'Encoded image size is out of bounds.' };
    }
    return {
      ok: true,
      bytes,
      width: target.width,
      height: target.height,
    };
  } finally {
    closeBitmap();
    if (liveCanvas !== undefined) {
      releaseCanvas(liveCanvas);
    }
  }
}

export function resizeImageJob<
  TBitmap extends ResizeBitmapLike = ImageBitmap,
  TCanvas extends ResizeCanvasLike<TBitmap | TCanvas> = OffscreenCanvas,
>(
  job: ToImageResizeWorker,
  env?: ResizeEnv<TBitmap, TCanvas>,
): Promise<Omit<FromImageResizeWorker, 'id'>> {
  return env === undefined
    ? runResizeJob(job, defaultResizeEnv)
    : runResizeJob(job, env);
}
