import * as assert from 'node:assert';
import type { Locator, Page } from 'playwright-core';

export const gray = [128, 128, 128, 255];
export const lime = [0, 255, 0, 255];
export const blue = [0, 0, 255, 255];

const boxOf = async (locator: Locator) => {
  const box = await locator.boundingBox();
  assert.ok(box !== null);
  return box;
};

export function paintStage(page: () => Page) {
  const canvas = () => page().locator('.paint-canvas');

  const tool = (name: string) =>
    page().locator('.paint-sidebar').getByRole('button', { name, exact: true });

  const handlesOf = (frame: 'canvas' | 'object') =>
    page().locator(
      `${frame === 'canvas' ? '.paint-canvas-frame' : '.paint-selection'} .paint-handle`,
    );

  const sizeOf = () =>
    canvas().evaluate((el: HTMLCanvasElement) => [el.width, el.height]);

  const pixelAt = (x: number, y: number) =>
    canvas().evaluate(
      (el: HTMLCanvasElement, [left, top]) => [
        ...(el.getContext('2d')?.getImageData(left, top, 1, 1).data ?? []),
      ],
      [x, y] as const,
    );

  const shownScale = async () => {
    const [width] = await sizeOf();
    return (await boxOf(canvas())).width / width;
  };

  const clickPixel = async (x: number, y: number) => {
    const scale = await shownScale();
    const box = await boxOf(canvas());
    await page().mouse.click(
      box.x + (x + 0.5) * scale,
      box.y + (y + 0.5) * scale,
    );
  };

  return {
    canvas,
    tool,
    handlesOf,
    boxOf,
    sizeOf,
    pixelAt,
    shownScale,
    clickPixel,
  };
}
