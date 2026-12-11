import { clipboard, ClipboardItem, nativeImage } from 'electron';
import { strings } from '../lib/shared/strings';

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10] as const;

function isPngBytes(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= pngSignature.length &&
    pngSignature.every((byte, index) => bytes[index] === byte)
  );
}

export async function writeClipboardImage(
  bytes: Uint8Array,
  options?: { readonly sanitize?: boolean },
): Promise<void> {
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
      'image/png': new Blob([new Uint8Array(png)], { type: 'image/png' }),
    }),
  ]);
}
