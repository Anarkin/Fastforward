import { nativeImage, screen } from 'electron';
import type { Rgba } from '../lib/shared/cssColor';
import type { Size } from '../lib/shared/geometry';
import { clampedBlankSize } from '../tools/paint/shared/canvas';

function mainScreenSize(): Size {
  const { size, scaleFactor } = screen.getPrimaryDisplay();
  return clampedBlankSize({
    width: Math.round(size.width * scaleFactor),
    height: Math.round(size.height * scaleFactor),
  });
}

export function blankImage(
  [red, green, blue]: Rgba,
  size: Size = mainScreenSize(),
): Uint8Array {
  const { width, height } = clampedBlankSize(size);
  return nativeImage
    .createFromBitmap(
      Buffer.alloc(width * height * 4, Buffer.from([blue, green, red, 0xff])),
      { width, height },
    )
    .toPNG();
}
