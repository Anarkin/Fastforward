import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor, writeWhole } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { grayPng } from './images';
import { pathMenuItem } from './pathMenuItems';

suite(
  'App Paint, Viewer image dimensions, video preview, and Capture shortcuts',
  () => {
    let folder: string;
    let profile: string;
    let saveDir: string;
    let pngFile: string;
    let bmpFile: string;
    let svgFile: string;
    let videoFile: string;
    let pngBytes: Buffer;
    let app: ElectronApplication | undefined;
    let page: Page;

    beforeAll(async () => {
      folder = tempFolder('app-paint');
      profile = path.join(folder, 'profile');
      saveDir = path.join(folder, 'saves');
      fs.mkdirSync(profile, { recursive: true });
      fs.mkdirSync(saveDir, { recursive: true });

      pngBytes = grayPng(40, 30);
      pngFile = path.join(folder, 'sample.png');
      bmpFile = path.join(folder, 'sample.bmp');
      svgFile = path.join(folder, 'vector.svg');
      videoFile = path.join(folder, 'clip.webm');

      const bmpBytes = Buffer.alloc(70, 0x80);
      bmpBytes.fill(0, 0, 54);
      bmpBytes.write('BM', 0, 'ascii');
      bmpBytes.writeUInt32LE(70, 2);
      bmpBytes.writeUInt32LE(54, 10);
      bmpBytes.writeUInt32LE(40, 14);
      bmpBytes.writeInt32LE(6, 18);
      bmpBytes.writeInt32LE(2, 22);
      bmpBytes.writeUInt16LE(1, 26);
      bmpBytes.writeUInt16LE(24, 28);
      bmpBytes.writeUInt32LE(40, 34);
      const fullBmp = Buffer.concat([
        bmpBytes.subarray(0, 54),
        Buffer.alloc(40, 0x60),
      ]);
      fullBmp.writeUInt32LE(fullBmp.byteLength, 2);

      fs.writeFileSync(pngFile, pngBytes);
      fs.writeFileSync(bmpFile, fullBmp);
      fs.writeFileSync(
        svgFile,
        '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12"><rect width="16" height="12"/></svg>',
      );
      fs.writeFileSync(
        videoFile,
        Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x93, 0x42, 0x82, 0x84]),
      );

      fs.writeFileSync(
        path.join(profile, 'settings.user.json'),
        JSON.stringify({
          saveFolder: saveDir,
        }),
      );

      fs.writeFileSync(
        path.join(profile, 'state.json'),
        JSON.stringify({
          tabs: [
            { id: '1', tool: 'viewer', root: pngFile },
            { id: '2', tool: 'viewer', root: svgFile },
            { id: '3', tool: 'viewer', root: videoFile },
            { id: '4', tool: 'viewer', root: bmpFile },
          ],
          activeTab: '1',
        }),
      );

      app = await launchApp(profile);
      page = await app.firstWindow();
      await page.locator('.viewer-image img').waitFor();
    });

    afterAll(async () => {
      if (app !== undefined) {
        await closeOrKill(app);
      }
      removeFolder(folder);
    });

    beforeEach(async () => {
      for (const entry of fs.readdirSync(saveDir)) {
        fs.rmSync(path.join(saveDir, entry), { force: true, recursive: true });
      }
      while ((await page.locator('.backdrop, .context-menu').count()) > 0) {
        await page.keyboard.press('Escape');
      }
      const paintTabs = page.locator('.tabs [role="tab"]', {
        has: page.locator('.tool-paint'),
      });
      while ((await paintTabs.count()) > 0) {
        await paintTabs.first().locator('.tab-close').click();
      }
      await page.locator('.tabs [role="tab"]').first().click();
      await waitFor(
        () =>
          page
            .locator('.viewer-image img')
            .evaluate((img: HTMLImageElement) => img.naturalWidth === 40)
            .catch(() => false),
        'sample.png loaded in Viewer',
      );
    });

    test('shows byte size and pixel dimensions without an image hover tooltip in Viewer and Paint, gates Open with Paint to raster formats, and saves to saveFolder on Mod+Shift+S', async () => {
      assert.strictEqual(
        await page.locator('.viewer-image img').getAttribute('data-tip'),
        null,
      );
      const expectedChips = [
        strings.common.fileSize(pngBytes.byteLength),
        strings.common.dimensions(40, 30),
      ];
      await waitFor(
        async () =>
          JSON.stringify(
            await page
              .locator('.viewer .column-status .chip')
              .allTextContents(),
          ) === JSON.stringify(expectedChips),
        'Viewer image status chips with bytes and dimensions',
      );

      await page.locator('.tabs [role="tab"]').nth(1).click();
      await waitFor(
        () =>
          page
            .locator('.viewer-image img')
            .evaluate((img: HTMLImageElement) => img.naturalWidth === 16)
            .catch(() => false),
        'vector.svg loaded in Viewer',
      );
      await page.keyboard.press('ControlOrMeta+Shift+O');
      const svgPaintItem = pathMenuItem(
        page.locator('.backdrop'),
        strings.commander.openWithPaint,
      );
      await svgPaintItem.waitFor();
      assert.strictEqual(await svgPaintItem.isDisabled(), true);
      await page.keyboard.press('Escape');
      await page.locator('.backdrop').waitFor({ state: 'detached' });

      await page.locator('.tabs [role="tab"]').first().click();
      await waitFor(
        () =>
          page
            .locator('.viewer-image img')
            .evaluate((img: HTMLImageElement) => img.naturalWidth === 40)
            .catch(() => false),
        'sample.png active again',
      );
      await page.keyboard.press('ControlOrMeta+Shift+O');
      const pngPaintItem = pathMenuItem(
        page.locator('.backdrop'),
        strings.commander.openWithPaint,
      );
      await pngPaintItem.waitFor();
      assert.strictEqual(await pngPaintItem.isDisabled(), false);
      await pngPaintItem.click();

      const paintRoot = page.locator('.paint-columns');
      await paintRoot.waitFor();
      await page.locator('.tabs .tab.active .tool-icon.tool-paint').waitFor();
      await waitFor(
        () =>
          paintRoot
            .locator('.viewer-image img')
            .evaluate((img: HTMLImageElement) => img.naturalWidth === 40)
            .catch(() => false),
        'sample.png loaded in Paint',
      );
      assert.strictEqual(
        await paintRoot.locator('.viewer-image img').getAttribute('data-tip'),
        null,
      );
      assert.deepStrictEqual(
        await paintRoot.locator('.column-status .chip').allTextContents(),
        expectedChips,
      );
      assert.strictEqual(
        await paintRoot
          .locator(`button[data-tip="${strings.viewer.realSize}"]`)
          .getAttribute('aria-pressed'),
        'false',
      );

      const paintZoomIn = paintRoot.locator(
        `button[data-tip="${strings.common.zoomIn}"]`,
      );
      await waitFor(
        async () =>
          !(await paintZoomIn.isDisabled()) &&
          (await paintRoot.locator('.zoom-percent').textContent()) === '100%',
        'Paint initial zoom at 100% and zoom controls enabled',
      );
      await page.keyboard.press('ControlOrMeta+Equal');
      await waitFor(
        async () =>
          (await paintRoot.locator('.zoom-percent').textContent()) !== '100%',
        'Paint zoomed in past 100%',
      );

      assert.ok(app !== undefined);
      const runningApp = app;
      await runningApp.evaluate(({ clipboard }) => clipboard.clear());
      await page.keyboard.press('ControlOrMeta+c');
      await waitFor(async () => {
        const size = await runningApp.evaluate(async ({ clipboard }) => {
          for (const item of await clipboard.read()) {
            if (item.types.includes('image/png')) {
              const blob = await item.getType('image/png');
              const view = new DataView(await blob.arrayBuffer());
              if (view.byteLength >= 24 && view.getUint32(0) === 0x89504e47) {
                return {
                  width: view.getUint32(16),
                  height: view.getUint32(20),
                };
              }
            }
          }
          return { width: 0, height: 0 };
        });
        return size.width === 40 && size.height === 30;
      }, 'Ctrl+C in Paint copied whole image to clipboard');

      await page.keyboard.press('ControlOrMeta+Shift+S');
      let savedName = '';
      await waitFor(() => {
        const files = fs.readdirSync(saveDir);
        savedName = files[0] ?? '';
        return /^\d{4}-\d{2}-\d{2}--\d{2}-\d{2}-\d{2}\.png$/.test(savedName);
      }, 'timestamped PNG saved in saveFolder');

      const savedPath = path.join(saveDir, savedName);
      assert.strictEqual(fs.statSync(savedPath).size, pngBytes.byteLength);
      await waitFor(
        async () =>
          (await paintRoot.locator('.path-name').textContent()) === savedName,
        'Paint path row updated to saved file',
      );

      await page
        .locator('.tabs [role="tab"]', { hasText: 'sample.bmp' })
        .click();
      await waitFor(
        () =>
          page
            .locator('.viewer-image img')
            .evaluate((img: HTMLImageElement) => img.naturalWidth === 6)
            .catch(() => false),
        'sample.bmp loaded in Viewer',
      );
      await page.keyboard.press('ControlOrMeta+Shift+O');
      const bmpPaintItem = pathMenuItem(
        page.locator('.backdrop'),
        strings.commander.openWithPaint,
      );
      await bmpPaintItem.waitFor();
      assert.strictEqual(await bmpPaintItem.isDisabled(), false);
      await bmpPaintItem.click();
      await waitFor(
        () =>
          paintRoot
            .locator('.viewer-image img')
            .evaluate((img: HTMLImageElement) => img.naturalWidth === 6)
            .catch(() => false),
        'sample.bmp loaded in Paint',
      );
      await runningApp.evaluate(({ clipboard }) => clipboard.clear());
      await page.keyboard.press('ControlOrMeta+c');
      await waitFor(async () => {
        const size = await runningApp.evaluate(async ({ clipboard }) => {
          for (const item of await clipboard.read()) {
            if (item.types.includes('image/png')) {
              const blob = await item.getType('image/png');
              const view = new DataView(await blob.arrayBuffer());
              if (view.byteLength >= 24 && view.getUint32(0) === 0x89504e47) {
                return {
                  width: view.getUint32(16),
                  height: view.getUint32(20),
                };
              }
            }
          }
          return { width: 0, height: 0 };
        });
        return size.width === 6 && size.height === 2;
      }, 'Ctrl+C in Paint transcoded BMP image to PNG on clipboard');
    });

    test('previews video files in Viewer and lists Paint and Capture in F1 Shortcuts', async () => {
      const recordedBytes = await page.evaluate(async () => {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        ctx?.fillRect(0, 0, 16, 16);
        const stream = canvas.captureStream(30);
        const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
        const chunks: Blob[] = [];
        let tick = 0;
        const pump = setInterval(() => {
          tick += 1;
          if (ctx !== null) {
            ctx.fillStyle = tick % 2 === 0 ? '#06c' : '#fff';
            ctx.fillRect(0, 0, 16, 16);
          }
        }, 16);
        const done = new Promise<number[]>((resolve) => {
          recorder.addEventListener('dataavailable', (e) => {
            if (e.data.size > 0) {
              chunks.push(e.data);
              if (recorder.state !== 'inactive') {
                clearInterval(pump);
                recorder.stop();
              }
            }
          });
          recorder.addEventListener('stop', () => {
            clearInterval(pump);
            for (const track of stream.getTracks()) {
              track.stop();
            }
            void new Blob(chunks, { type: 'video/webm' })
              .arrayBuffer()
              .then((buf) => resolve([...new Uint8Array(buf)]));
          });
        });
        recorder.start(30);
        return done;
      });
      await writeWhole(videoFile, Buffer.from(recordedBytes));

      await page.locator('.tabs [role="tab"]').nth(2).click();
      const videoPlayer = page.locator('.viewer .viewer-video-player');
      await videoPlayer.waitFor();
      const src = (await videoPlayer.getAttribute('src')) ?? '';
      assert.match(src, /^\/viewer-file\?/);
      await waitFor(
        () =>
          videoPlayer
            .evaluate((v: HTMLVideoElement) => v.videoWidth === 16)
            .catch(() => false),
        'Viewer video metadata loaded over Range streaming',
      );
      await waitFor(
        async () =>
          (
            await page.locator('.viewer .column-status .chip').allTextContents()
          ).includes(strings.common.dimensions(16, 16)),
        'Viewer video statusbar shows 16 × 16 dimensions',
      );
      assert.strictEqual(
        await page
          .locator(`.viewer button[data-tip="${strings.viewer.realSize}"]`)
          .isDisabled(),
        false,
      );
      const zoomIn = page.locator(
        `.viewer button[data-tip="${strings.common.zoomIn}"]`,
      );
      await waitFor(
        async () =>
          !(await zoomIn.isDisabled()) &&
          (await page.locator('.viewer .zoom-percent').textContent()) ===
            '100%',
        'Viewer video initial zoom at 100% and zoom controls enabled',
      );
      try {
        await page.keyboard.press('ControlOrMeta+Equal');
        await waitFor(
          async () =>
            (await page.locator('.viewer .zoom-percent').textContent()) !==
            '100%',
          'Viewer video zoomed past 100%',
        );
      } finally {
        await page.keyboard.press('ControlOrMeta+0');
      }

      await page.keyboard.press('F1');
      const shortcuts = page.getByRole('dialog', {
        name: strings.shortcuts.title,
      });
      await shortcuts.waitFor();
      const toolNames = await shortcuts
        .locator('.shortcuts-tool-name')
        .allTextContents();
      assert.ok(toolNames.includes(strings.tools.paint));
      assert.ok(toolNames.includes(strings.shortcuts.capture));

      await shortcuts
        .locator('.shortcuts-tool', { hasText: strings.shortcuts.capture })
        .click();
      await waitFor(
        async () =>
          (await shortcuts.locator('.shortcuts-pane').textContent())?.includes(
            strings.actions.startOrStopCapture,
          ) === true,
        'Capture shortcuts shown in F1',
      );
      const keyCaps = await shortcuts
        .locator('.shortcuts-pane kbd')
        .allTextContents();
      assert.ok(keyCaps.includes('Í'), JSON.stringify(keyCaps));
      await page.keyboard.press('Escape');
      await shortcuts.waitFor({ state: 'detached' });
    });
  },
);
