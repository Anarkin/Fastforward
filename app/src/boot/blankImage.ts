import { nativeImage, screen } from 'electron';
import type { Rgba } from '../lib/shared/cssColor';
import type { Size } from '../lib/shared/geometry';

function mainScreenSize(): Size {
  const { size, scaleFactor } = screen.getPrimaryDisplay();
  return {
    width: Math.round(size.width * scaleFactor),
    height: Math.round(size.height * scaleFactor),
  };
}

export function blankImage(
  [red, green, blue]: Rgba,
  { width, height }: Size = mainScreenSize(),
): Uint8Array {
  return nativeImage
    .createFromBitmap(
      Buffer.alloc(width * height * 4, Buffer.from([blue, green, red, 0xff])),
      { width, height },
    )
    .toPNG();
}
