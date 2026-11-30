import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { closeOrKill, launchApp } from './appLaunch';
import { waitFor } from '../helpers/fixtures';
import {
  colorsOf,
  rowTexts,
  runInTerminal,
  sameColor,
  terminalCanvas,
  terminalDrawn,
  terminalShot,
  waitForRow,
} from './terminalSeen';
import { untilSettled } from './waits';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

const shell =
  process.platform === 'win32'
    ? { shell: '', shellArgs: ['-NoLogo', '-NoProfile'] }
    : { shell: '/bin/bash', shellArgs: ['--norc', '--noprofile'] };

const hundredLines =
  process.platform === 'win32'
    ? '1..100 | % { "webgl-line$_" }'
    : 'for i in $(seq 1 100); do echo webgl-line$i; done';

const printed = (row: string) => row === 'drawn-again';

suite('Terminal under the WebGL renderer', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;

  const found = async (sought: string): Promise<string> => {
    await page.keyboard.press('ControlOrMeta+Shift+F');
    const box = page.locator('.terminal .floating-search .search-box-input');
    await box.waitFor();
    await box.fill(sought);
    const count = await untilSettled(
      async () =>
        (await page
          .locator('.terminal .floating-search .search-count')
          .first()
          .textContent()) ?? '',
      `${sought} counted`,
    );
    await box.press('Escape');
    await page
      .locator('.terminal .floating-search')
      .waitFor({ state: 'detached' });
    return count;
  };

  beforeAll(async () => {
    folder = tempFolder('terminal-webgl');
    const profile = path.join(folder, 'profile');
    const work = path.join(folder, 'work');
    fs.mkdirSync(profile, { recursive: true });
    fs.mkdirSync(work);
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'terminal', root: work }],
        activeTab: '1',
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify({
        scrolling: { wheelRows: 3, smooth: false },
        tools: { terminal: shell },
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await terminalDrawn(page);
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('runs a shell drawn by the WebGL renderer, its output found and scrolled back by the wheel, rather than by the DOM renderer xterm.js starts with', async () => {
    await runInTerminal(page, hundredLines);
    await waitFor(
      async () => (await found('webgl-line100')).endsWith('of 1'),
      'the last line printed',
    );
    const scrolled = () =>
      page
        .locator('.terminal-panel .scroll-proxy.vertical')
        .first()
        .evaluate((element) => element.scrollTop);
    const bottom = await untilSettled(scrolled, 'the screen at its end');
    await page.locator('.terminal-screen').hover();
    await page.mouse.wheel(0, -300);
    await waitFor(
      async () => (await scrolled()) < bottom,
      'the screen scrolled back',
    );
    assert.strictEqual(
      await page.locator('.terminal-screen .xterm-rows').count(),
      0,
    );
    assert.ok(
      await page
        .locator(terminalCanvas)
        .first()
        .evaluate(
          (canvas) =>
            canvas instanceof HTMLCanvasElement &&
            canvas.getContext('webgl2') !== null,
        ),
    );
  });

  test('shows each canvas of the WebGL renderer at its own size in device pixels, as xterm.js rounds that to whole CSS pixels, so the browser stretched it by a fraction of a pixel, blurring what it shows further from its left edge', async () => {
    const stretched = await page
      .locator('.terminal-screen canvas')
      .evaluateAll((canvases) =>
        canvases.flatMap((canvas) => {
          const box = canvas.getBoundingClientRect();
          if (!(canvas instanceof HTMLCanvasElement) || box.width === 0) {
            return [];
          }
          const across = box.width * devicePixelRatio - canvas.width;
          const down = box.height * devicePixelRatio - canvas.height;
          return Math.abs(across) > 0.05 || Math.abs(down) > 0.05
            ? [{ across, down }]
            : [];
        }),
      );
    assert.deepStrictEqual(stretched, []);
  });

  test('draws by the WebGL renderer again once its context is lost and not given back, showing what the shell prints after, rather than staying with the DOM renderer', async () => {
    const before = await page.locator(terminalCanvas).first().elementHandle();
    assert.ok(before);
    await before.evaluate((canvas) => {
      if (canvas instanceof HTMLCanvasElement) {
        canvas
          .getContext('webgl2')
          ?.getExtension('WEBGL_lose_context')
          ?.loseContext();
      }
    });
    await waitFor(
      async () => !(await before.evaluate((canvas) => canvas.isConnected)),
      'the canvas of the lost context to go',
      15_000,
    );
    await terminalDrawn(page);
    await runInTerminal(page, 'echo drawn-again');
    await waitForRow(page, printed, 'the echo');
    await waitFor(async () => {
      const shot = await terminalShot(page);
      const row = rowTexts(shot.seen).findIndex(printed);
      const [first, ...others] = colorsOf(shot, shot.cell(row, 0));
      return (
        first !== undefined && others.some((color) => !sameColor(color, first))
      );
    }, 'the echo drawn');
    assert.strictEqual(
      await page.locator('.terminal-screen .xterm-rows').count(),
      0,
    );
  });
});
