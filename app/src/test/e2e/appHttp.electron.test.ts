import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { isRecord } from '../../lib/shared/objects';
import { strings } from '../../lib/shared/strings';
import { defaultSettings, waitFor } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { cellsOf, viewerShows, viewerTexts } from './cellsSeen';
import { editorLinesSeen } from './editorSeen';
import { pathMenuItem } from './pathMenuItems';
import { writeSettings } from './settingsWritten';

const tinyPng = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

suite('App HTTP', () => {
  let folder: string;
  let profile: string;
  let sampleFile: string;
  let server: http.Server;
  let baseUrl = '';
  let app: ElectronApplication | undefined;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('app-http');
    profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });

    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk: Buffer) => chunks.push(chunk));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');

        if (url.pathname === '/api/orders') {
          res.setHeader('Content-Type', 'application/json');
          res.setHeader('X-Server-Tag', 'orders-v1');
          res.end(
            JSON.stringify({
              ok: true,
              method: req.method,
              path: `${url.pathname}${url.search}`,
              auth: req.headers.authorization ?? '',
              trace: req.headers['x-trace'] ?? '',
              body,
            }),
          );
          return;
        }
        if (url.pathname === '/avatar.png') {
          res.setHeader('Content-Type', 'image/png');
          res.end(tinyPng);
          return;
        }
        if (url.pathname === '/slow') {
          const timer = setTimeout(() => {
            res.setHeader('Content-Type', 'text/plain');
            res.end('done');
          }, 15_000);
          req.on('close', () => clearTimeout(timer));
          return;
        }
        res.statusCode = 404;
        res.end('not found');
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    baseUrl = `http://127.0.0.1:${address.port}`;

    sampleFile = path.join(folder, 'sample.http');
    fs.writeFileSync(
      sampleFile,
      [
        `@baseUrl = ${baseUrl}`,
        '@token = secret-token',
        '',
        '### Health Check With An Extra Long Request Title That Overflows The Tab',
        'GET {{baseUrl}}/health',
        '',
        '### Create Order',
        'POST {{baseUrl}}/api/orders?draft=true',
        'Content-Type: application/json',
        'Authorization: Bearer {{token}}',
        'X-Trace: trace-42',
        '',
        '{"item":"keyboard","qty":2}',
        '',
      ].join('\n'),
      'utf8',
    );

    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'editor', root: sampleFile }],
        activeTab: '1',
      }),
    );

    app = await launchApp(profile);
    page = await app.firstWindow();
    await page.locator('.editor .editor-content').waitFor();
    await waitFor(
      async () =>
        (await editorLinesSeen(page)).some((line) =>
          line.text.includes('Create Order'),
        ),
      'sample.http lines drawn in the editor',
    );
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    await new Promise<void>((resolve) => server.close(() => resolve()));
    removeFolder(folder);
  });

  beforeEach(async () => {
    while ((await page.locator('.backdrop, .context-menu').count()) > 0) {
      await page.keyboard.press('Escape');
    }
    const allTabs = page.locator('.tabs [role="tab"]');
    while ((await allTabs.count()) > 1) {
      await allTabs.last().hover();
      await allTabs.last().locator('.tab-close').click();
    }
    await allTabs.first().click();
    await page.locator('.editor .editor-content').waitFor();
  });

  test('opens a blank HTTP tab from the + menu right after Canvas, offers Open with HTTP right after Canvas in the Path Menu, previews image responses, and cancels in-flight requests on Escape', async () => {
    await page
      .getByRole('button', { name: strings.tabs.newTab, exact: true })
      .click();
    const menuItems = page.locator('.context-menu .menu-item');
    await menuItems.first().waitFor();
    const labels = await menuItems.allTextContents();
    const canvasIndex = labels.findIndex((text) =>
      text.includes(strings.tools.canvas),
    );
    const httpIndex = labels.findIndex((text) =>
      text.includes(strings.tools.http),
    );
    assert.ok(
      canvasIndex >= 0 && httpIndex === canvasIndex + 1,
      JSON.stringify(labels),
    );

    await menuItems.nth(httpIndex).click();
    await page.locator('.http-workbench').waitFor();
    const activeTab = page.locator('.tabs .tab.active');
    await activeTab.locator('.tool-icon.tool-http').waitFor();
    assert.strictEqual(
      await activeTab.locator('.tab-name').textContent(),
      strings.http.newRequest,
    );

    const urlInput = page.getByRole('textbox', { name: strings.http.urlLabel });
    await urlInput.fill(`${baseUrl}/avatar.png`);
    await urlInput.press('Enter');

    await waitFor(
      async () =>
        (await page
          .locator('.http-right-column .chip')
          .first()
          .textContent()) === '200 OK',
      '200 OK status chip for image response',
    );
    const previewImg = page.locator('.http-image-scroller img');
    await previewImg.waitFor();
    await waitFor(
      () =>
        previewImg.evaluate((img: HTMLImageElement) => img.naturalWidth === 1),
      'the response PNG preview to load',
    );
    await waitFor(
      async () =>
        (
          (await page
            .locator('.http-right-column .column-title .column-status')
            .textContent()) ?? ''
        ).includes('1 × 1'),
      'image dimensions chip in Response status bar',
    );

    await page
      .locator('.http-left-column [role="tab"]', {
        hasText: strings.http.tabs.body,
      })
      .click();
    await page
      .locator('.http-left-column .http-subbar button', {
        hasText: strings.http.bodyKinds.raw,
      })
      .click();
    const rawContent = page.locator('.http-raw-editor .editor-content');
    await rawContent.click();
    await page.keyboard.type('{"probe":1}');
    await waitFor(async () => {
      const text =
        (await page
          .locator('.http-left-column .column-title .column-status')
          .textContent()) ?? '';
      return /\d+/.test(text) && /Col \d+/.test(text);
    }, 'Editor-aligned byte size and column chips in Request status bar');

    await urlInput.fill(`${baseUrl}/slow`);
    await urlInput.press('Enter');
    const cancelBtn = page.getByRole('button', {
      name: strings.http.cancel,
      exact: true,
    });
    await cancelBtn.waitFor();

    await rawContent.click();
    await page.keyboard.press('ControlOrMeta+f');
    const bodyFindInput = page.locator(
      '.http-left-column .floating-search input',
    );
    await bodyFindInput.waitFor();
    await bodyFindInput.fill('probe');
    await page.keyboard.press('Escape');
    await waitFor(
      async () => (await bodyFindInput.count()) === 0,
      'body find bar closes on Escape without cancelling in-flight request',
    );
    assert.strictEqual(await cancelBtn.isVisible(), true);

    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Escape');
    assert.strictEqual(await cancelBtn.isVisible(), true);

    await page.keyboard.press('Escape');
    await waitFor(
      async () =>
        (await page
          .locator('.http-right-column .error-message')
          .textContent()) === strings.http.errors.cancelled,
      'cancelled error message after Find and selection are dismissed',
    );

    await activeTab.hover();
    await activeTab.locator('.tab-close').click();
    await page.locator('.editor .editor-content').waitFor();

    await page.keyboard.press('ControlOrMeta+Shift+O');
    const popup = page.locator('.open-with-popup');
    const pathItems = popup.locator('.open-with-menu .menu-item');
    await pathItems.first().waitFor();
    const pathLabels = await pathItems.allTextContents();
    const canvasIdx = pathLabels.findIndex((text) =>
      text.includes(strings.commander.openWithCanvas),
    );
    const openHttpIdx = pathLabels.findIndex((text) =>
      text.includes(strings.commander.openWithHttp),
    );
    assert.ok(
      canvasIdx >= 0 && openHttpIdx === canvasIdx + 1,
      JSON.stringify(pathLabels),
    );
    await pathMenuItem(popup, strings.commander.openWithHttp).click();
    await page.locator('.http-workbench').waitFor();
    await waitFor(
      async () =>
        (
          await page.locator('.tabs .tab.active .tab-name').textContent()
        )?.startsWith('GET Health Check') === true,
      'Open with HTTP opens first request block from sample.http',
    );
  });

  test('opens a request from Editor on Alt+Enter without selecting text, sends it, switches Pretty and Raw in the response viewer, survives settings reloads, and omits HTTP tabs from state.json across restarts', async () => {
    const editorContent = page.locator('.editor .editor-content');
    await editorContent.focus();
    await page.keyboard.press('ControlOrMeta+Home');
    for (let step = 0; step < 8; step += 1) {
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Alt+Enter');

    await page.locator('.http-workbench').waitFor();
    await waitFor(
      async () =>
        (await page.locator('.tabs .tab.active .tab-name').textContent()) ===
        'POST Create Order',
      'tab titled POST Create Order',
    );

    const urlInput = page.getByRole('textbox', { name: strings.http.urlLabel });
    assert.strictEqual(
      await urlInput.inputValue(),
      '{{baseUrl}}/api/orders?draft=true',
    );

    const rawBodyCells = cellsOf(page, '.http-raw-editor .editor-cells');
    await waitFor(
      async () =>
        (await rawBodyCells.rows()).some((row) =>
          row.text.includes('"keyboard"'),
        ),
      'raw JSON body drawn on the EditorSurface WebGPU canvas',
    );

    await page.keyboard.press('ControlOrMeta+Enter');
    await waitFor(
      async () =>
        (await page
          .locator('.http-right-column .chip')
          .first()
          .textContent()) === '200 OK',
      '200 OK status chip immediately after Alt+Enter and Ctrl+Enter',
    );

    await page
      .locator('.http-left-column [role="tab"]', {
        hasText: strings.http.tabs.auth,
      })
      .click();
    assert.strictEqual(
      await page
        .getByRole('textbox', { name: strings.http.auth.token })
        .inputValue(),
      '{{token}}',
    );

    await page
      .locator('.http-left-column [role="tab"]', {
        hasText: strings.http.tabs.body,
      })
      .click();
    await waitFor(
      async () =>
        (await rawBodyCells.rows()).some((row) =>
          row.text.includes('"keyboard"'),
        ),
      'raw JSON body restored after switching away from Body and back',
    );

    await page.keyboard.press('ControlOrMeta+l');
    await waitFor(
      () =>
        page.evaluate(
          () =>
            document.activeElement?.classList.contains('http-url-input') ===
            true,
        ),
      'Ctrl+L focuses request URL bar',
    );
    await waitFor(
      async () =>
        (await page.locator('.text-cursor').count()) === 1 &&
        (await page.locator('.http-raw-editor .editor-cursor').count()) === 0,
      'only the URL input draws a cursor while focused',
    );
    const httpLayout = await page.evaluate(() => {
      const left = document.querySelector('.http-left-column');
      const right = document.querySelector('.http-right-column');
      const requestBar = left?.querySelector('.http-request-bar');
      const leftHead = left?.querySelector('.http-pane-head');
      const rightHead = right?.querySelector('.http-pane-head');
      const rightStatus = right?.querySelector('.column-title .column-status');
      const rightBar = right?.querySelector('.column-title');
      return {
        barInLeft: requestBar != null,
        leftTitle: leftHead?.textContent,
        rightTitle: rightHead?.textContent,
        hasStatusInBar:
          rightStatus != null &&
          rightBar != null &&
          (rightStatus.textContent ?? '').includes('200 OK') &&
          Math.abs(
            rightStatus.getBoundingClientRect().left -
              rightBar.getBoundingClientRect().left,
          ) < 2,
        headsAligned:
          leftHead != null &&
          rightHead != null &&
          Math.abs(
            leftHead.getBoundingClientRect().top -
              rightHead.getBoundingClientRect().top,
          ) < 1,
      };
    });
    assert.deepStrictEqual(httpLayout, {
      barInLeft: true,
      leftTitle: strings.http.tabs.request,
      rightTitle: strings.http.tabs.response,
      hasStatusInBar: true,
      headsAligned: true,
    });
    await page.locator('.http-raw-editor .editor-content').click();
    await waitFor(
      async () =>
        (await page
          .locator('.http-raw-editor .editor-cursor-primary')
          .count()) === 1 && (await page.locator('.text-cursor').count()) === 0,
      'only the raw body editor draws a cursor once focused',
    );

    await viewerShows(page, '"auth": "Bearer secret-token"');
    await viewerShows(page, '"trace": "trace-42"');
    assert.ok((await viewerTexts(page)).length > 1);

    await page.locator('.http-right-column .viewer-body').click();
    await page.keyboard.press('ControlOrMeta+f');
    const responseFindInput = page.locator(
      '.http-right-column .floating-search input',
    );
    await responseFindInput.waitFor();
    await responseFindInput.fill('secret-token');
    await waitFor(
      async () =>
        (
          await page
            .locator('.http-right-column .floating-search')
            .textContent()
        )?.includes('1 of 1') === true,
      'response find bar locates match in response buffer',
    );
    await page.keyboard.press('Escape');
    await waitFor(
      async () => (await responseFindInput.count()) === 0,
      'response find bar closes on Escape',
    );

    const prettyButton = page.locator(
      '.http-right-column .column-start button',
      {
        hasText: strings.http.response.prettyFace,
      },
    );
    await prettyButton.click();
    assert.strictEqual((await prettyButton.textContent())?.trim(), 'Pretty');
    await waitFor(
      async () =>
        (await viewerTexts(page)).some((row) =>
          row.includes('{"ok":true,"method":"POST"'),
        ),
      'raw minified JSON row in viewer',
    );

    await page
      .locator('.http-right-column .column-start .language-button button')
      .click();
    await page.locator('.http-right-column .filtered-menu').waitFor();
    await page.keyboard.press('Escape');

    await page
      .locator('.http-right-column .column-start button', {
        hasText: strings.http.response.modes.hex,
      })
      .click();
    await waitFor(
      async () =>
        (await viewerTexts(page)).some((row) => row.includes('00000000')),
      'hex view row in response viewer',
    );
    await page
      .locator('.http-right-column .column-start button', {
        hasText: strings.http.response.modes.text,
      })
      .click();

    await page
      .locator('.http-right-column [role="tab"]', {
        hasText: strings.http.tabs.headers,
      })
      .click();
    await waitFor(
      async () =>
        (await page.locator('.http-resp-headers').textContent())?.includes(
          'orders-v1',
        ) === true,
      'response header X-Server-Tag shown',
    );

    await writeSettings(page, profile, defaultSettings());
    await page.locator('.http-workbench').waitFor();
    assert.strictEqual(
      await page.locator('.tabs .tab.active .tab-name').textContent(),
      'POST Create Order',
    );
    assert.strictEqual(
      await page.locator('.http-right-column .chip').first().textContent(),
      '200 OK',
    );
    await waitFor(
      async () =>
        (await page.locator('.http-resp-headers').textContent())?.includes(
          'orders-v1',
        ) === true,
      'TabLife rightSection=headers survives settings reload',
    );

    await page.locator('.tabs [role="tab"]').first().click();
    await page.locator('.editor .editor-content').focus();
    await page.keyboard.press('ControlOrMeta+Home');
    for (let step = 0; step < 4; step += 1) {
      await page.keyboard.press('ArrowDown');
    }
    await page.keyboard.press('Alt+Enter');
    const longTitle =
      'GET Health Check With An Extra Long Request Title That Overflows The Tab';
    await waitFor(
      async () =>
        (await page.locator('.tabs .tab.active .tab-name').textContent()) ===
        longTitle,
      'long HTTP tab opened',
    );
    await waitFor(
      () =>
        page.evaluate(() => document.querySelector('.tab.opening') === null),
      'tab opening animation settled',
    );
    await page.locator('.tabs .tab.active .tab-name').hover();
    await waitFor(
      async () =>
        (await page.locator('[role="tooltip"]').textContent()) === longTitle,
      'full title tooltip on truncated tab',
    );

    const persistedRaw: unknown = JSON.parse(
      fs.readFileSync(path.join(profile, 'state.json'), 'utf8'),
    );
    assert.ok(isRecord(persistedRaw) && Array.isArray(persistedRaw.tabs));
    assert.ok(
      !JSON.stringify(persistedRaw.tabs).includes('"tool":"http"'),
      JSON.stringify(persistedRaw),
    );

    assert.ok(app !== undefined);
    await closeOrKill(app);
    app = await launchApp(profile);
    page = await app.firstWindow();
    await page.locator('.editor .editor-content').waitFor();
    assert.strictEqual(await page.locator('.tabs [role="tab"]').count(), 1);
    assert.strictEqual(
      await page.locator('.tabs .tab.active .tab-name').textContent(),
      'sample.http',
    );
  });
});
