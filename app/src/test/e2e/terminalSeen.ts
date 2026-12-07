import type { Page } from 'playwright-core';
import type { Box } from '../../lib/shared/geometry';
import { pixelBox } from '../../lib/page/pixelBoxes';
import type { SeenScreen } from '../../tools/terminal/page/seen';
import { waitFor } from '../helpers/fixtures';
import { screenshotPixels, type ScreenshotPixels } from './screenshotPixels';

export const terminalCanvas = '.terminal-screen canvas:not(.xterm-link-layer)';

export const seenTerminal = (page: Page): Promise<SeenScreen | undefined> =>
  page.evaluate(() =>
    document
      .querySelector<HTMLElement>('.terminal-screen:has(canvas)')
      ?.seenScreen?.(),
  );

export const terminalDrawn = (page: Page): Promise<void> =>
  waitFor(
    async () => (await seenTerminal(page)) !== undefined,
    'the terminal drawn on its canvas',
  );

export const rowTexts = (seen: SeenScreen | undefined): string[] =>
  (seen?.rows ?? []).map((cells) => cells.join('').trimEnd());

export const terminalRows = async (page: Page): Promise<string[]> =>
  rowTexts(await seenTerminal(page));

export const waitForRow = (
  page: Page,
  matches: (row: string) => boolean,
  what: string,
): Promise<void> =>
  waitFor(async () => (await terminalRows(page)).some(matches), what, 30_000);

export async function runInTerminal(
  page: Page,
  command: string,
): Promise<void> {
  await page.locator('.terminal-screen').click();
  await page.keyboard.type(command);
  await page.keyboard.press('Enter');
}

export type Color = readonly [red: number, green: number, blue: number];

export const sameColor = (one: Color, other: Color): boolean =>
  one.every((value, channel) => value === other[channel]);

export interface TerminalShot {
  readonly seen: SeenScreen;
  readonly cell: (row: number, column: number) => Box;
  readonly colorAt: (x: number, y: number) => Color;
}

const colorIn =
  ({ bgra, width }: ScreenshotPixels) =>
  (x: number, y: number): Color => {
    const at = (y * width + x) * 4;
    return [bgra[at + 2] ?? 0, bgra[at + 1] ?? 0, bgra[at] ?? 0];
  };

export async function terminalShot(page: Page): Promise<TerminalShot> {
  const taken = screenshotPixels(await page.screenshot());
  const seen = await seenTerminal(page);
  if (seen === undefined) {
    throw new Error('The terminal draws no canvas');
  }
  const ratio = await page.evaluate(() => devicePixelRatio);
  return {
    seen,
    cell: (row, column) =>
      pixelBox(
        {
          left: seen.left + column * seen.advance,
          top: seen.top + row * seen.rowHeight,
          width: seen.advance,
          height: seen.rowHeight,
        },
        ratio,
      ),
    colorAt: colorIn(taken),
  };
}

export function colorsOf({ colorAt }: TerminalShot, box: Box): Color[] {
  return Array.from({ length: box.width * box.height }, (_, at) =>
    colorAt(box.left + (at % box.width), box.top + Math.floor(at / box.width)),
  );
}

export function textOn(
  shot: TerminalShot,
  ground: Color,
): { readonly text: string; readonly colors: readonly Color[] } {
  const { seen, cell, colorAt } = shot;
  const found = seen.rows.flatMap((cells, row) =>
    cells.flatMap((text, column) => {
      const box = cell(row, column);
      return text.trim() === '' ||
        (row === seen.cursor?.row && column === seen.cursor.column) ||
        !sameColor(colorAt(box.left, box.top), ground)
        ? []
        : [{ text, box }];
    }),
  );
  return {
    text: found.map(({ text }) => text).join(''),
    colors: found.flatMap(({ box }) => colorsOf(shot, box)),
  };
}

export function cursorDrawn({
  seen,
  cell,
  colorAt,
}: TerminalShot): 'block' | 'bar' | null {
  if (seen.cursor === undefined) {
    return null;
  }
  const { row, column } = seen.cursor;
  const box = cell(row, column);
  const beside = cell(row, column + 1);
  const middle = box.top + Math.floor(box.height / 2);
  const ground = colorAt(beside.left + 1, middle);
  const filled = (x: number) => !sameColor(colorAt(x, middle), ground);
  if (!filled(box.left)) {
    return null;
  }
  return filled(box.left + box.width - 1) ? 'block' : 'bar';
}
