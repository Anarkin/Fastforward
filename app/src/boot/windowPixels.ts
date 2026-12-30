import { screen, type BrowserWindow, type Display } from 'electron';
import type { Box, Size } from '../lib/shared/geometry';

export interface WindowPixels {
  moveContent(window: BrowserWindow, x: number, y: number): Promise<void>;
  sizeLike(window: BrowserWindow, source: BrowserWindow): Promise<void>;
  sizeTo(window: BrowserWindow, size: Size): Promise<void>;
  sizeClientTo(window: BrowserWindow, pixels: Size): Promise<void>;
  coverDisplay(window: BrowserWindow, display: Display): Promise<Box>;
  placeBox(window: BrowserWindow, box: Box): Promise<void>;
  clientScreenBox(window: BrowserWindow): Box | undefined;
}

export function copiesPixels(source: {
  readonly maximized: boolean;
  readonly fullScreen: boolean;
  readonly current: Size;
  readonly normal: Size;
  readonly sourceScale: number;
  readonly windowScale: number;
}): boolean {
  return (
    !source.maximized &&
    !source.fullScreen &&
    Math.abs(source.current.width - source.normal.width) <= 1 &&
    Math.abs(source.current.height - source.normal.height) <= 1 &&
    source.sourceScale === source.windowScale
  );
}

export function pixelsToSize(
  pixels: Size,
  seen: Size,
  wanted: Size,
  scale: number,
): Size {
  return {
    width: pixels.width - Math.round((seen.width - wanted.width) * scale),
    height: pixels.height - Math.round((seen.height - wanted.height) * scale),
  };
}

const byElectron: WindowPixels = {
  moveContent: (window, x, y) => {
    const bounds = window.getBounds();
    const content = window.getContentBounds();
    window.setPosition(x - (content.x - bounds.x), y - (content.y - bounds.y));
    return Promise.resolve();
  },
  sizeLike: (window, source) => {
    const { width, height } = source.getNormalBounds();
    window.setSize(width, height);
    return Promise.resolve();
  },
  sizeTo: () => Promise.resolve(),
  sizeClientTo: (window, pixels) => {
    const { scaleFactor } = screen.getDisplayMatching(window.getBounds());
    window.setContentSize(
      Math.round(pixels.width / scaleFactor),
      Math.round(pixels.height / scaleFactor),
    );
    return Promise.resolve();
  },
  coverDisplay: (window, display) => {
    const { bounds, scaleFactor } = display;
    if (!window.isDestroyed()) {
      window.setResizable(true);
      window.setMinimumSize(1, 1);
      window.setMaximumSize(100_000, 100_000);
      window.setBounds(bounds);
      window.setResizable(false);
    }
    return Promise.resolve({
      left: Math.round(bounds.x * scaleFactor),
      top: Math.round(bounds.y * scaleFactor),
      width: Math.max(1, Math.round(bounds.width * scaleFactor)),
      height: Math.max(1, Math.round(bounds.height * scaleFactor)),
    });
  },
  placeBox: (window, box) => {
    if (!window.isDestroyed()) {
      const wasResizable = window.isResizable();
      if (!wasResizable) {
        window.setResizable(true);
      }
      window.setMinimumSize(1, 1);
      window.setMaximumSize(100_000, 100_000);
      window.setBounds({
        x: Math.round(box.left),
        y: Math.round(box.top),
        width: Math.max(1, Math.round(box.width)),
        height: Math.max(1, Math.round(box.height)),
      });
      if (!wasResizable) {
        window.setResizable(false);
      }
    }
    return Promise.resolve();
  },
  clientScreenBox: (window) => {
    if (window.isDestroyed()) {
      return undefined;
    }
    const content = window.getContentBounds();
    const { scaleFactor } = screen.getDisplayMatching(content);
    return {
      left: Math.round(content.x * scaleFactor),
      top: Math.round(content.y * scaleFactor),
      width: Math.max(1, Math.round(content.width * scaleFactor)),
      height: Math.max(1, Math.round(content.height * scaleFactor)),
    };
  },
};

let current = byElectron;

export function prepareWindowPixels(platform: NodeJS.Platform): Promise<void> {
  return platform === 'win32'
    ? import('./windowsPixels').then(
        ({ windowsPixels }) => {
          current = windowsPixels(byElectron);
        },
        () => undefined,
      )
    : Promise.resolve();
}

export function windowPixels(): WindowPixels {
  return current;
}
