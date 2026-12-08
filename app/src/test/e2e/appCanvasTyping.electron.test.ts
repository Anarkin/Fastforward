import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { writeSettings } from './settingsWritten';
import { untilSettled, waitForFocus } from './waits';

const lines = Array.from(
  { length: 30 },
  (_, at) => `line ${String(at).padStart(2, '0')}`,
);

suite('App canvas typing', () => {
  let profile: string;
  let app: ElectronApplication;
  let page: Page;

  const shownLines = async (): Promise<string[]> => {
    const rows = await page
      .locator('.board-host')
      .first()
      .evaluate((element: HTMLElement) => element.seenBoard?.().rows ?? []);
    return rows.flatMap((row) => row.match(/line \d\d/g) ?? []);
  };

  const settledLines = () =>
    untilSettled(async () => (await shownLines()).join(','), 'the box drawn');

  const firstShown = async () => (await settledLines()).split(',')[0];

  beforeAll(async () => {
    const folder = tempFolder('canvas-typing');
    profile = path.join(folder, 'profile');
    const canvas = path.join(folder, 'opened', 'notes.canvas');
    fs.mkdirSync(path.dirname(canvas), { recursive: true });
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      canvas,
      JSON.stringify({
        nodes: [
          {
            id: 'notes',
            type: 'text',
            text: lines.join('\n'),
            x: 0,
            y: 0,
            width: 30 * 7,
            height: 10 * 18,
          },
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
      JSON.stringify({ scrolling: { smooth: false, wheelRows: 3 } }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await waitFor(
      async () => (await shownLines()).includes('line 00'),
      'the box drawn',
    );
  });

  afterAll(async () => {
    await closeOrKill(app);
  });

  test('scrolls the rows of a box typed in only as far as the caret needs, pages its caret on Page Up and Page Down, and lets the wheel over it scroll its rows', async () => {
    const box = await page.locator('.board-host').first().boundingBox();
    assert.ok(box);
    const shown = (await settledLines()).split(',');
    assert.ok(shown.length >= 4 && shown.length < lines.length, String(shown));
    const rows = shown.length;
    const inBox = { x: box.x + 40, y: box.y + 40 };
    await page.mouse.dblclick(inBox.x, inBox.y);
    await page.keyboard.press('ControlOrMeta+End');
    assert.strictEqual(await firstShown(), lines[lines.length - rows]);
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowUp');
    assert.strictEqual(await firstShown(), lines[lines.length - rows]);
    await page.keyboard.press('PageUp');
    await page.keyboard.press('PageUp');
    const paged = await firstShown();
    assert.ok(
      paged !== undefined && paged < (lines[lines.length - rows] ?? ''),
      paged,
    );
    await page.keyboard.press('ControlOrMeta+Home');
    assert.strictEqual(await firstShown(), 'line 00');
    await page.mouse.move(inBox.x, inBox.y);
    await page.mouse.wheel(0, 100);
    assert.strictEqual(await firstShown(), 'line 03');
    await page.mouse.wheel(0, -100);
    assert.strictEqual(await firstShown(), 'line 00');
    await page.keyboard.press('Escape');
  });

  test('scrolls the rows of a box not typed in under the wheel, and to its end when its thumb is dragged down its right border, starting to type in it from where it was scrolled', async () => {
    const box = await page.locator('.board-host').first().boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 40, box.y + 40);
    await page.mouse.wheel(0, 100);
    assert.strictEqual(await firstShown(), 'line 03');
    const seen = await page
      .locator('.board-host')
      .first()
      .evaluate((element: HTMLElement) => element.seenBoard?.());
    const ratio = await page.evaluate(() => devicePixelRatio);
    assert.ok(seen);
    const cell = (column: number, row: number) => ({
      x:
        box.x +
        ((column - seen.column + 0.5) * seen.advance - seen.shift.x) / ratio,
      y:
        box.y +
        ((row - seen.row + 0.5) * seen.rowHeight - seen.shift.y) / ratio,
    });
    const top = cell(29, 2);
    const bottom = cell(29, 8);
    const cursorAt = async (at: { x: number; y: number }) => {
      await page.mouse.move(at.x, at.y);
      return page.locator('.board-body').getAttribute('data-cursor');
    };
    await page.mouse.click(box.x + 40, box.y + 40);
    assert.notStrictEqual(await cursorAt(cell(29, 0)), '');
    assert.notStrictEqual(await cursorAt(cell(29, 1)), '');
    assert.strictEqual(await cursorAt(top), '');
    await page.mouse.dblclick(top.x, top.y);
    assert.notStrictEqual(await cursorAt(cell(10, 4)), 'text');
    assert.strictEqual(await firstShown(), 'line 03');
    await page.mouse.move(top.x, top.y);
    await page.mouse.down();
    await page.mouse.move(bottom.x, bottom.y, { steps: 4 });
    await page.mouse.up();
    const shown = (await settledLines()).split(',');
    assert.strictEqual(shown.at(-1), 'line 29');
    await page.mouse.dblclick(box.x + 40, box.y + 40);
    assert.strictEqual(await firstShown(), shown[0]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });

  test('selects the word or the line a double or triple click falls on in a box scrolled, rather than the one as many rows from its top', async () => {
    const box = await page.locator('.board-host').first().boundingBox();
    assert.ok(box);
    await page.mouse.move(box.x + 40, box.y + 40);
    for (
      let notch = 0;
      notch < 20 && (await firstShown()) !== 'line 00';
      notch++
    ) {
      await page.mouse.wheel(0, -100);
    }
    await page.mouse.wheel(0, 100);
    assert.strictEqual(await firstShown(), 'line 03');
    const seen = await page
      .locator('.board-host')
      .first()
      .evaluate((element: HTMLElement) => element.seenBoard?.());
    const ratio = await page.evaluate(() => devicePixelRatio);
    assert.ok(seen);
    const cell = (column: number, row: number) => ({
      x:
        box.x +
        ((column - seen.column + 0.5) * seen.advance - seen.shift.x) / ratio,
      y:
        box.y +
        ((row - seen.row + 0.5) * seen.rowHeight - seen.shift.y) / ratio,
    });
    const copied = async () => {
      await app.evaluate(({ clipboard }) => clipboard.clear());
      await page.keyboard.press('ControlOrMeta+C');
      return untilSettled(
        () => app.evaluate(({ clipboard }) => clipboard.readText()),
        'the copy',
        { accepted: (text) => text !== '' },
      );
    };
    const word = cell(8, 2);
    await page.mouse.dblclick(word.x, word.y);
    assert.strictEqual(await copied(), '04');
    await page.mouse.click(word.x, word.y, { clickCount: 3 });
    assert.strictEqual(await copied(), 'line 04');
    const lower = cell(8, 4);
    await page.mouse.dblclick(lower.x, lower.y);
    assert.strictEqual(await copied(), '06');
    const caret = cell(3, 3);
    await page.mouse.click(caret.x, caret.y);
    await page.keyboard.press('Shift+End');
    assert.strictEqual(await copied(), 'ine 05');
    assert.strictEqual(await firstShown(), 'line 03');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  });

  test('toggles the grid from the Grid button, Ctrl+G while typing and user settings without stealing focus or typing into the node', async () => {
    const box = await page.locator('.board-host').first().boundingBox();
    assert.ok(box);
    const gridButton = page.locator(
      `.board .column-title .column-start button[data-tip="${strings.canvas.showGrid}"]`,
    );
    const settingsFile = path.join(profile, 'settings.user.json');
    const savedGrid = () => {
      try {
        const parsed: unknown = JSON.parse(
          fs.readFileSync(settingsFile, 'utf8'),
        );
        const tools = Reflect.get(Object(parsed), 'tools');
        const canvas = Reflect.get(Object(tools), 'canvas');
        return Reflect.get(Object(canvas), 'showGrid');
      } catch {
        return undefined;
      }
    };
    const pressed = () => gridButton.getAttribute('aria-pressed');

    assert.strictEqual(await gridButton.textContent(), strings.canvas.gridFace);
    assert.strictEqual(await pressed(), 'false');
    await page.locator('.board-body').focus();
    await waitForFocus(page.locator('.board-body'), 'the canvas');
    await gridButton.click();
    await waitFor(async () => (await pressed()) === 'true', 'grid turned on');
    assert.strictEqual(
      await page.evaluate(() =>
        document.activeElement?.classList.contains('board-body'),
      ),
      true,
      'clicking Grid keeps focus on the canvas',
    );
    await waitFor(() => savedGrid() === true, 'showGrid true saved');

    await page.mouse.dblclick(box.x + 40, box.y + 40);
    await page.locator('.board-cursor').waitFor();
    const beforeRows = await shownLines();
    await page.keyboard.press('Control+g');
    await waitFor(
      async () => (await pressed()) === 'false',
      'grid turned off while typing',
    );
    await waitFor(() => savedGrid() === undefined, 'default showGrid cleared');
    assert.strictEqual(await page.locator('.board-cursor').count(), 1);
    assert.deepStrictEqual(await shownLines(), beforeRows);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await writeSettings(page, profile, {
      scrolling: { smooth: false, wheelRows: 3 },
      tools: { canvas: { showGrid: true } },
    });
    await waitFor(
      async () => (await shownLines()).length > 0,
      'the box drawn after reload',
    );
    await waitFor(
      async () => (await pressed()) === 'true',
      'grid turned on from settings',
    );

    await writeSettings(page, profile, {
      scrolling: { smooth: false, wheelRows: 3 },
    });
    await waitFor(
      async () => (await shownLines()).length > 0,
      'the box drawn after restore',
    );
    await waitFor(
      async () => (await pressed()) === 'false',
      'grid restored to default off',
    );
  });

  test('closes the canvas on Escape once it has nothing typed in or selected left, each Escape before taking one of them away, as Escape closes the viewer, the editor and the diff', async () => {
    const box = await page.locator('.board-host').first().boundingBox();
    assert.ok(box);
    const canvasTabs = page.locator(
      '.tabs .tab:not(.closing):has(.tool-canvas)',
    );
    await page.mouse.dblclick(box.x + 40, box.y + 40);
    for (let at = 0; at < 3; at++) {
      await page.keyboard.press('Escape');
      assert.strictEqual(
        await untilSettled(() => canvasTabs.count(), 'the canvas tabs'),
        1,
        String(at),
      );
    }
    await page.keyboard.press('Escape');
    await canvasTabs.waitFor({ state: 'detached' });
  });
});
