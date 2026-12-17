import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { waitFor } from '../helpers/fixtures';
import { tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { untilSettled } from './waits';

const tall = Array.from({ length: 30 }, (_, at) =>
  at === 25 ? 'line 25 plan' : `line ${String(at).padStart(2, '0')}`,
);

const node = (
  id: string,
  column: number,
  row: number,
  columns: number,
  rows: number,
  text: string,
) => ({
  id,
  type: 'text',
  text,
  x: column * 7,
  y: row * 18,
  width: columns * 7,
  height: rows * 18,
});

suite('App canvas find', () => {
  let app: ElectronApplication;
  let page: Page;

  const shown = async (): Promise<string> =>
    (
      await page
        .locator('.board-host')
        .first()
        .evaluate((element: HTMLElement) => element.seenBoard?.().rows ?? [])
    ).join('\n');

  const settledBoard = () => untilSettled(shown, 'the canvas drawn');

  const counted = (text: string) =>
    page.locator('.board .search-count', { hasText: text }).waitFor();

  beforeAll(async () => {
    const folder = tempFolder('canvas-find');
    const profile = path.join(folder, 'profile');
    const canvas = path.join(folder, 'opened', 'plans.canvas');
    fs.mkdirSync(path.dirname(canvas), { recursive: true });
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      canvas,
      JSON.stringify({
        nodes: [
          node('near', 0, 0, 20, 4, 'plan here'),
          node('tall', 0, 10, 20, 6, tall.join('\n')),
          node('far', 400, 300, 24, 4, 'the plan far away'),
        ],
        edges: [],
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'canvas', root: canvas }],
        activeTab: '1',
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify({ scrolling: { smooth: false } }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await waitFor(
      async () => (await shown()).includes('plan here'),
      'the canvas drawn',
    );
  });

  afterAll(async () => {
    await closeOrKill(app);
  });

  test('finds across the boxes of a canvas on Ctrl+F, starting from a match in sight, scrolling the rows of a box and panning across and down to the next match on Enter, and closing on Escape with the canvas focused', async () => {
    await page.locator('.board-body').first().focus();
    await page.keyboard.press('ControlOrMeta+F');
    const input = page.locator('.board .search-box-input');
    await input.waitFor();
    await input.fill('plan');
    await counted('1 of 3');
    const before = await settledBoard();
    assert.ok(before.includes('plan here'), before);
    assert.ok(!before.includes('line 25 plan'), before);

    await page.keyboard.press('Enter');
    await counted('2 of 3');
    await waitFor(
      async () => (await shown()).includes('line 25 plan'),
      'the rows of the tall box scrolled to its match',
    );

    await page.keyboard.press('Enter');
    await counted('3 of 3');
    await waitFor(
      async () => (await shown()).includes('the plan far away'),
      'the canvas panned to the far match',
    );
    assert.ok(!(await settledBoard()).includes('plan here'));

    await page.keyboard.press('Shift+Enter');
    await counted('2 of 3');
    await page.keyboard.press('Escape');
    await page
      .locator('.board .search-box-input')
      .waitFor({ state: 'detached' });
    assert.strictEqual(
      await page.evaluate(() =>
        document.activeElement?.classList.contains('board-body'),
      ),
      true,
    );
  });

  test('hides the canvas node cursor while Find is focused and restores it when Find closes', async () => {
    await page.locator('.board-body').first().focus();
    await page.keyboard.press('Home');
    await waitFor(
      async () => (await shown()).includes('plan here'),
      'the near node in sight after Home',
    );
    const host = page.locator('.board-host').first();
    const seen = await host.evaluate((element: HTMLElement) =>
      element.seenBoard?.(),
    );
    const box = await host.boundingBox();
    const ratio = await page.evaluate(() => devicePixelRatio);
    assert.ok(seen !== undefined && box !== null);
    const rowIndex = seen.rows.findIndex((row) => row.includes('plan here'));
    const colIndex = seen.rows[rowIndex]?.indexOf('plan here') ?? -1;
    assert.ok(rowIndex >= 0 && colIndex >= 0, seen.rows.join('\n'));
    await page.mouse.dblclick(
      box.x + ((colIndex + 1) * seen.advance - seen.shift.x) / ratio,
      box.y + ((rowIndex + 0.5) * seen.rowHeight - seen.shift.y) / ratio,
    );
    await page.locator('.board-cursor').waitFor();
    await page.keyboard.press('ControlOrMeta+F');
    await page.locator('.board .search-box-input').waitFor();
    await waitFor(
      async () =>
        (await page.locator('.board-cursor').count()) === 0 &&
        (await page.locator('.text-cursor').count()) === 1,
      'only the Find input draws a cursor while open over a typed canvas node',
    );
    await page.keyboard.press('Escape');
    await page
      .locator('.board .search-box-input')
      .waitFor({ state: 'detached' });
    await page.locator('.board-cursor').waitFor();
    await page.keyboard.press('Escape');
  });
});
