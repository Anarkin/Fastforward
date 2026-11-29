import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { closeOrKill, launchApp } from './appLaunch';
import { waitFor } from '../helpers/fixtures';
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
        tools: { terminal: { ...shell, renderer: 'webgl' } },
      }),
    );
    app = await launchApp(profile, {
      before:
        process.platform === 'linux' ? ['--enable-unsafe-swiftshader'] : [],
    });
    page = await app.firstWindow();
    await page
      .locator('.terminal-screen canvas:not(.xterm-link-layer)')
      .first()
      .waitFor();
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('runs a shell drawn by the WebGL renderer, its output found and scrolled back by the wheel, without falling back to the DOM renderer', async () => {
    await page.locator('.terminal-screen').click();
    await page.keyboard.type(hundredLines);
    await page.keyboard.press('Enter');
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
        .locator('.terminal-screen canvas:not(.xterm-link-layer)')
        .first()
        .evaluate(
          (canvas) =>
            canvas instanceof HTMLCanvasElement &&
            canvas.getContext('webgl2') !== null,
        ),
    );
  });
});
