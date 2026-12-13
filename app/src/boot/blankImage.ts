import { nativeImage, screen } from 'electron';

export function blankScreenImage(): Uint8Array {
  const { size, scaleFactor } = screen.getPrimaryDisplay();
  const width = Math.round(size.width * scaleFactor);
  const height = Math.round(size.height * scaleFactor);
  return nativeImage
    .createFromBitmap(Buffer.alloc(width * height * 4, 0xff), {
      width,
      height,
    })
    .toPNG();
}
