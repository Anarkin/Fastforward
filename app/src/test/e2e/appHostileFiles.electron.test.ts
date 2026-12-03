import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { closeOrKill, launchApp } from './appLaunch';
import { waitFor } from '../helpers/fixtures';
import { untilSettled } from './waits';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

const outside = 'outside.invalid';

const markdown = [
  '# Hostile',
  '',
  '<script>window.pwned = "script"</script>',
  '',
  `<img src="https://${outside}/x.png" onerror="window.pwned = 'onerror'">`,
  '',
  '[a link that runs](javascript:window.pwned="link")',
  '',
  `<iframe src="https://${outside}/"></iframe>`,
  '',
  '<a href="#" onclick="window.pwned = \'onclick\'">click me</a>',
  '',
  'The end.',
  '',
].join('\n');

const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" onload="top.pwned = \'svg onload\'">',
  '<script>top.pwned = "svg script"</script>',
  `<image href="https://${outside}/y.png" width="10" height="10"/>`,
  '<circle cx="20" cy="20" r="10"/>',
  '</svg>',
].join('');

suite('App showing hostile files', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;
  const asked: string[] = [];

  const askedOutside = () =>
    asked.filter(
      (each) => URL.canParse(each) && new URL(each).hostname === outside,
    );

  const pwned = () =>
    app.evaluate(({ BrowserWindow }) =>
      Promise.all(
        BrowserWindow.getAllWindows().map((window) =>
          window.webContents.executeJavaScript('String(window.pwned ?? "")'),
        ),
      ),
    );

  beforeAll(async () => {
    folder = tempFolder('hostile');
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(path.join(folder, 'hostile.md'), markdown);
    fs.writeFileSync(path.join(folder, 'hostile.svg'), svg);
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'viewer', root: path.join(folder, 'hostile.md') },
          { id: '2', tool: 'viewer', root: path.join(folder, 'hostile.svg') },
        ],
        activeTab: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    page.on('request', (request) => {
      asked.push(request.url());
    });
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('renders the Markdown of a document without running its scripts, its handlers or its javascript links, loading no frame and the page asking no host of the web for anything itself, as it asks the app for an image of the web', async () => {
    await page.locator('.viewer .column-body').first().focus();
    await page.keyboard.press('3');
    await page.locator('.viewer .markdown', { hasText: 'The end.' }).waitFor();
    const url = page.url();
    assert.strictEqual(
      await page.locator('.viewer .markdown a[href^="javascript:"]').count(),
      0,
    );
    await page
      .locator('.viewer .markdown', { hasText: 'click me' })
      .getByText('click me')
      .click();
    await untilSettled(
      async () => (await pwned()).join(),
      'the page to settle',
    );
    assert.deepStrictEqual(new Set(await pwned()), new Set(['']));
    assert.strictEqual(page.url(), url);
    assert.strictEqual(
      await page
        .locator('.viewer .markdown iframe, .viewer .markdown script')
        .count(),
      0,
    );
    assert.deepStrictEqual(askedOutside(), []);
  });

  test('previews an SVG as a picture, running none of its scripts nor its handlers and asking no host of the web for what it links', async () => {
    await page.locator('.tabs .tab').nth(1).click();
    await page.locator('.viewer .column-body').first().focus();
    await page.keyboard.press('3');
    await waitFor(
      async () => (await page.locator('.viewer img').count()) > 0,
      'the SVG previewed',
    );
    await untilSettled(
      async () => (await pwned()).join(),
      'the page to settle',
    );
    assert.deepStrictEqual(new Set(await pwned()), new Set(['']));
    assert.deepStrictEqual(askedOutside(), []);
  });
});
