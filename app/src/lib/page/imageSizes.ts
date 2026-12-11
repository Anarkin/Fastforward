import { useSyncExternalStore } from 'react';
import type { Size } from '../shared/geometry';
import { onDevicePixels, watchDevicePixels } from './devicePixels';

export function realSizeOf(
  natural: Size,
  pixelRatio: number,
  vector: boolean,
): Size {
  return vector
    ? natural
    : {
        width: natural.width / pixelRatio,
        height: natural.height / pixelRatio,
      };
}

export function scaledSize(
  real: Size,
  scale: number,
  pixelRatio: number,
): Size {
  return {
    width: onDevicePixels(real.width * scale, pixelRatio),
    height: onDevicePixels(real.height * scale, pixelRatio),
  };
}

const subscribeToPixelRatio = (onChange: () => void) =>
  watchDevicePixels(onChange);

export function usePixelRatio(): number {
  return useSyncExternalStore(
    subscribeToPixelRatio,
    () => window.devicePixelRatio,
    () => 1,
  );
}

export interface ImageSizing {
  readonly vector: boolean;
  readonly realSize: boolean;
  readonly onRealSize: () => void;
  readonly scale?: number | undefined;
  readonly onShown?: (scale: number) => void;
  readonly onLoadedSize?: (size: Size) => void;
}
