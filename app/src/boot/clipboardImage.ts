import { clipboard, ClipboardItem, nativeImage } from 'electron';
import { maxImageSize } from '../lib/shared/images';
import { strings } from '../lib/shared/strings';

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10] as const;

const clipboardImageTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/bmp',
] as const;

export interface ClipboardImageData {
  readonly bytes: Uint8Array;
  readonly width: number;
  readonly height: number;
}

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= pngSignature.length &&
    pngSignature.every((byte, index) => bytes[index] === byte)
  );
}

function blobPartOf(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  if (bytes.buffer instanceof ArrayBuffer) {
    return new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  return new Uint8Array(bytes);
}

export async function readClipboardImage(): Promise<
  ClipboardImageData | undefined
> {
  const items = await clipboard.read();
  for (const item of items) {
    for (const type of clipboardImageTypes) {
      if (!item.types.includes(type)) {
        continue;
      }
      const blob = await item.getType(type);
      if (blob.size === 0 || blob.size > maxImageSize) {
        continue;
      }
      const raw = new Uint8Array(await blob.arrayBuffer());
      const decoded = nativeImage.createFromBuffer(Buffer.from(raw));
      if (decoded.isEmpty()) {
        continue;
      }
      const { width, height } = decoded.getSize();
      if (width <= 0 || height <= 0) {
        continue;
      }
      const png =
        type === 'image/png' && isPngBytes(raw) ? raw : decoded.toPNG();
      if (png.byteLength === 0 || png.byteLength > maxImageSize) {
        continue;
      }
      return { bytes: new Uint8Array(png), width, height };
    }
  }
  return undefined;
}

export async function writeClipboardImage(
  bytes: Uint8Array,
  options?: { readonly sanitize?: boolean; readonly trustedPng?: boolean },
): Promise<void> {
  if (
    options?.trustedPng === true &&
    options.sanitize !== true &&
    isPngBytes(bytes)
  ) {
    await clipboard.write([
      new ClipboardItem({
        'image/png': new Blob([blobPartOf(bytes)], { type: 'image/png' }),
      }),
    ]);
    return;
  }
  const decoded = nativeImage.createFromBuffer(Buffer.from(bytes));
  if (decoded.isEmpty()) {
    throw new Error(strings.paint.clipboardDecodeFailed);
  }
  const png =
    options?.sanitize !== true && isPngBytes(bytes) ? bytes : decoded.toPNG();
  if (png.byteLength === 0) {
    throw new Error(strings.paint.clipboardEncodeFailed);
  }
  await clipboard.write([
    new ClipboardItem({
      'image/png': new Blob([blobPartOf(png)], { type: 'image/png' }),
    }),
  ]);
}
