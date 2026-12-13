import type { Page } from 'playwright-core';
import { waitFor } from '../helpers/fixtures';
import { screenshotPixels } from './screenshotPixels';

export type Axis = 'vertical' | 'horizontal';

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

function barBoxIn(scroller: Element, axis: string): Box {
  const { left, top, width, height } = scroller.getBoundingClientRect();
  const style = getComputedStyle(scroller);
  const edge = (side: string) =>
    parseFloat(style.getPropertyValue(`border-${side}-width`)) || 0;
  const probe = document.createElement('div');
  probe.style.cssText =
    'position: fixed; left: 0; top: 0; width: 200px; height: 200px; overflow: scroll; visibility: hidden';
  const inside = document.createElement('div');
  inside.style.cssText = 'width: 100%; height: 100%';
  probe.append(inside);
  (scroller.parentElement ?? document.body).append(probe);
  const drawn = inside.getBoundingClientRect();
  probe.remove();
  const roomDown = width - edge('left') - edge('right') - scroller.clientWidth;
  const roomAcross =
    height - edge('top') - edge('bottom') - scroller.clientHeight;
  const down = roomDown < 1 ? 0 : 200 - drawn.width;
  const across = roomAcross < 1 ? 0 : 200 - drawn.height;
  return axis === 'vertical'
    ? {
        left: left + width - edge('right') - down,
        top: top + edge('top'),
        width: down,
        height: height - edge('top') - edge('bottom') - across,
      }
    : {
        left: left + edge('left'),
        top: top + height - edge('bottom') - across,
        width: width - edge('left') - edge('right') - down,
        height: across,
      };
}

export function drawnBarWidth(setting: number, ratio: number): number {
  return Math.floor(setting * ratio + 1e-6) / ratio;
}

export async function barOf(
  page: Page,
  selector: string,
  axis: Axis,
): Promise<{ readonly box: Box }> {
  const scroller = page.locator(selector).first();
  await scroller.waitFor();
  return { box: await scroller.evaluate(barBoxIn, axis) };
}

interface Parts {
  readonly start: Box;
  readonly end: Box;
  readonly thumb: Box | undefined;
}

function coverParts(axis: string): (Parts & { readonly cover: Box }) | null {
  const cover = document.querySelector(`.scrollbar-cover.${axis}.shown`);
  if (cover === null) {
    return null;
  }
  const part = (name: string): Box | undefined => {
    const element =
      name === 'cover'
        ? cover
        : cover.querySelector<HTMLElement>(`.scrollbar-${name}`);
    if (
      element === null ||
      (element instanceof HTMLElement && element.hidden)
    ) {
      return undefined;
    }
    const { left, top, width, height } = element.getBoundingClientRect();
    return { left, top, width, height };
  };
  const whole = part('cover');
  const start = part('start');
  const end = part('end');
  return whole && start && end
    ? { cover: whole, start, end, thumb: part('thumb') }
    : null;
}

export async function barParts(
  page: Page,
  box: Box,
  axis: Axis,
): Promise<Parts & { readonly cover: Box }> {
  const at = { x: box.left + box.width / 2, y: box.top + box.height / 2 };
  let found: (Parts & { readonly cover: Box }) | undefined;
  let last: unknown;
  let nudge = 0;
  await waitFor(async () => {
    nudge = 1 - nudge;
    await page.mouse.move(at.x + nudge, at.y + nudge);
    await page.evaluate(
      () =>
        new Promise((resolve) => {
          requestAnimationFrame(() => setTimeout(resolve));
        }),
    );
    const parts = await page.evaluate(coverParts, axis);
    last = parts;
    if (
      parts === null ||
      parts.thumb === undefined ||
      Math.abs(parts.cover.left - box.left) > 1 ||
      Math.abs(parts.cover.top - box.top) > 1
    ) {
      return false;
    }
    found = parts;
    return true;
  }, `the ${axis} scrollbar to take the pointer`).catch(() => undefined);
  if (found === undefined) {
    last = await page.evaluate(
      ({ x, y }) => {
        const under = document.elementFromPoint(x, y);
        return `${String(under?.tagName)}.${String(under?.className)} in ${String(under?.parentElement?.className)}; covers ${[...document.querySelectorAll('.scrollbar-cover')].map((cover) => cover.className).join(', ')}`;
      },
      { x: box.left + box.width / 2, y: box.top + box.height / 2 },
    );
    throw new Error(
      `The ${axis} scrollbar at ${JSON.stringify(box)} took no pointer: ${JSON.stringify(last)}`,
    );
  }
  return found;
}

export async function paintedAt(
  page: Page,
  points: readonly { readonly x: number; readonly y: number }[],
): Promise<string[]> {
  const { width, bgra } = screenshotPixels(await page.screenshot());
  const scale = width / (await page.evaluate(() => window.innerWidth));
  return points.map(({ x, y }) => {
    const from = (Math.round(y * scale) * width + Math.round(x * scale)) * 4;
    return [bgra[from + 2], bgra[from + 1], bgra[from]]
      .map((part) => (part ?? 0).toString(16).padStart(2, '0'))
      .join('');
  });
}

function mostCommonColor(colors: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const color of colors) {
    counts.set(color, (counts.get(color) ?? 0) + 1);
  }
  return [...counts.entries()].toSorted((a, b) => b[1] - a[1])[0]?.[0] ?? '';
}

export async function paintedBarParts(
  page: Page,
  box: Box,
  parts: { readonly start: Box; readonly end: Box; readonly thumb: Box },
): Promise<readonly [string, string, string, string, string]> {
  const center = (part: Box) => ({
    x: part.left + part.width / 2,
    y: part.top + part.height / 2,
  });
  const trackY = parts.thumb.top + parts.thumb.height + 8;
  const fromY = Math.max(box.top + 2, Math.min(trackY - 6, parts.end.top - 22));
  const [arrowUp, arrowDown, thumb, plain, ...beside] = await paintedAt(page, [
    center(parts.start),
    center(parts.end),
    center(parts.thumb),
    { x: box.left + box.width / 2, y: trackY },
    ...[-9, -8, -7, -6, -5, -4, -3].flatMap((offset) =>
      Array.from({ length: 20 }, (_, step) => ({
        x: box.left + offset,
        y: fromY + step,
      })),
    ),
  ]);
  return [arrowUp, arrowDown, thumb, plain, mostCommonColor(beside)];
}

export function barsShown(
  page: Page,
): Promise<{ readonly of: string; readonly wide: number }[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll('body *')].flatMap((element) => {
      const style = getComputedStyle(element);
      const { width, height } = element.getBoundingClientRect();
      if (width === 0 || height === 0 || style.visibility === 'hidden') {
        return [];
      }
      const down = ['auto', 'scroll'].includes(style.overflowY)
        ? width -
          element.clientLeft -
          element.clientWidth -
          (parseFloat(style.borderRightWidth) || 0)
        : 0;
      const across = ['auto', 'scroll'].includes(style.overflowX)
        ? height -
          element.clientTop -
          element.clientHeight -
          (parseFloat(style.borderBottomWidth) || 0)
        : 0;
      return [down, across]
        .filter((wide) => wide >= 1)
        .map((wide) => ({
          of: element.classList.item(0) ?? element.tagName,
          wide: Math.round(wide * 100) / 100,
        }));
    }),
  );
}

export function stripsShown(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('body *')].flatMap((element) => {
      const style = getComputedStyle(element);
      const { width, height } = element.getBoundingClientRect();
      if (width === 0 || height === 0) {
        return [];
      }
      const of = element.classList.item(0) ?? element.tagName;
      const down = ['auto', 'scroll'].includes(style.overflowY)
        ? element.offsetWidth - element.clientWidth
        : 0;
      const across = ['auto', 'scroll'].includes(style.overflowX)
        ? element.offsetHeight - element.clientHeight
        : 0;
      return [
        ...(down >= 1 ? [`${of} beside ${Math.round(down)}`] : []),
        ...(across >= 1 ? [`${of} below ${Math.round(across)}`] : []),
        ...(of === 'scrollbar-marks' ? [`marks ${Math.round(width)}`] : []),
      ];
    }),
  );
}
