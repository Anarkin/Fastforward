import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor, writeWhole } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { grayPng, solidRgbPng } from './images';
import { pathMenuItem } from './pathMenuItems';

async function decodePixelsOnDisk(
  targetPage: Page,
  filePath: string,
  mimeType: string,
): Promise<{
  readonly width: number;
  readonly height: number;
  readonly rgba: number[];
}> {
  const raw = [...fs.readFileSync(filePath)];
  return targetPage.evaluate(
    async ({ bytes, type }) => {
      const blob = new Blob([new Uint8Array(bytes)], { type });
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(bitmap, 0, 0);
      const rgba =
        ctx === null
          ? []
          : [...ctx.getImageData(0, 0, canvas.width, canvas.height).data];
      bitmap.close();
      return { width: canvas.width, height: canvas.height, rgba };
    },
    { bytes: raw, type: mimeType },
  );
}

async function clipboardPngSize(
  runningApp: ElectronApplication,
): Promise<{ readonly width: number; readonly height: number }> {
  return runningApp.evaluate(async ({ clipboard }) => {
    for (const item of await clipboard.read()) {
      if (item.types.includes('image/png')) {
        const blob = await item.getType('image/png');
        const view = new DataView(await blob.arrayBuffer());
        if (view.byteLength >= 24 && view.getUint32(0) === 0x89504e47) {
          return { width: view.getUint32(16), height: view.getUint32(20) };
        }
      }
    }
    return { width: 0, height: 0 };
  });
}

async function openActiveInPaint(
  targetPage: Page,
  expectedWidth: number,
): Promise<void> {
  await targetPage.keyboard.press('ControlOrMeta+Shift+O');
  const item = pathMenuItem(
    targetPage.locator('.backdrop'),
    strings.commander.openWithPaint,
  );
  await item.waitFor();
  assert.strictEqual(await item.isDisabled(), false);
  await item.click();
  await targetPage.locator('.paint-columns').waitFor();
  await waitFor(
    () =>
      targetPage
        .locator('.paint-columns .viewer-image canvas')
        .evaluate(
          (el: HTMLCanvasElement, width: number) => el.width === width,
          expectedWidth,
        )
        .catch(() => false),
    `Paint loaded image with width ${expectedWidth}`,
  );
}

function hasRgbMatch(
  rgba: readonly number[],
  match: (r: number, g: number, b: number) => boolean,
): boolean {
  for (let i = 0; i < rgba.length; i += 4) {
    if (match(rgba[i], rgba[i + 1], rgba[i + 2])) {
      return true;
    }
  }
  return false;
}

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
        const before = await paintTabs.count();
        await paintTabs.first().hover();
        await paintTabs.first().locator('.tab-close').click();
        await waitFor(
          async () =>
            (await paintTabs.count()) < before ||
            (await page.getByRole('dialog').count()) > 0,
          'Paint tab closed or unsaved dialog appeared',
        );
        const dialog = page.getByRole('dialog');
        if ((await dialog.count()) > 0) {
          await dialog
            .getByRole('button', {
              name: strings.confirm.dontSave,
              exact: true,
            })
            .click();
          await waitFor(
            async () => (await paintTabs.count()) < before,
            'dirty Paint tab discarded in beforeEach',
          );
        }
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
      await openActiveInPaint(page, 40);
      const paintRoot = page.locator('.paint-columns');
      await page.locator('.tabs .tab.active .tool-icon.tool-paint').waitFor();
      assert.strictEqual(
        await paintRoot
          .locator('.viewer-image canvas')
          .getAttribute('data-tip'),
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
        const size = await clipboardPngSize(runningApp);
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
      await openActiveInPaint(page, 6);
      await runningApp.evaluate(({ clipboard }) => clipboard.clear());
      await page.keyboard.press('ControlOrMeta+c');
      await waitFor(async () => {
        const size = await clipboardPngSize(runningApp);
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

    test('keeps the Paint sidebar width fixed across tools, renders and saves pencil, rectangle, text, and pasted images accurately without double-baking, saves BMPs, and saves dirty background tabs on close', async () => {
      assert.ok(app !== undefined);
      const runningApp = app;

      const writeClipboardPng = async (buf: Buffer) => {
        await runningApp.evaluate(
          async ({ clipboard, ClipboardItem }, raw: number[]) => {
            await clipboard.write([
              new ClipboardItem({
                'image/png': new Blob([new Uint8Array(raw)], {
                  type: 'image/png',
                }),
              }),
            ]);
          },
          [...buf],
        );
      };

      await page.locator('.tabs [role="tab"]').first().click();
      await openActiveInPaint(page, 40);
      const paintRoot = page.locator('.paint-columns');

      const sidebar = paintRoot.locator('.paint-sidebar');
      const selectWidth = (await sidebar.boundingBox())?.width ?? 0;
      assert.ok(selectWidth > 60);
      for (const toolName of [
        strings.paint.tools.pencil,
        strings.paint.tools.text,
        strings.paint.tools.rectangle,
        strings.paint.tools.select,
      ]) {
        await sidebar.getByRole('button', { name: toolName }).click();
        const currentWidth = (await sidebar.boundingBox())?.width ?? 0;
        assert.strictEqual(currentWidth, selectWidth);
      }
      await sidebar
        .getByRole('button', { name: strings.paint.tools.pencil })
        .click();
      assert.strictEqual(
        await sidebar
          .getByRole('button', { name: '12px', exact: true })
          .count(),
        1,
      );
      await sidebar
        .getByRole('button', { name: strings.paint.tools.text })
        .click();
      assert.strictEqual(
        await sidebar
          .getByRole('button', { name: '15em', exact: true })
          .count(),
        1,
      );

      const canvas = paintRoot.locator('.paint-canvas');
      const waitForSavedPaint = (name: string, width: number) =>
        waitFor(
          async () =>
            (await paintRoot.locator('.editor-mark.unsaved').count()) === 0 &&
            (await paintRoot.locator('.path-name').textContent()) === name &&
            (await canvas
              .evaluate(
                (el: HTMLCanvasElement, expected: number) =>
                  el.width === expected,
                width,
              )
              .catch(() => false)),
          `saved ${name} loaded cleanly`,
        );
      const box = await canvas.boundingBox();
      assert.ok(box !== null);

      await page.keyboard.press('p');
      await sidebar
        .locator(`button[data-tip="${strings.paint.colorTips.red}"]`)
        .click();
      await sidebar.getByRole('button', { name: '2px', exact: true }).click();
      await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.85);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.85);
      await page.mouse.up();

      await page.keyboard.press('r');
      await sidebar
        .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
        .click();
      await sidebar.getByRole('button', { name: '2px', exact: true }).click();
      await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.1);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.45);
      await page.mouse.up();
      await paintRoot.locator('.paint-selection').waitFor();

      await page.keyboard.press('s');
      await page.mouse.dblclick(
        box.x + box.width * 0.72,
        box.y + box.height * 0.27,
      );
      const textInput = paintRoot.locator('.paint-text-input');
      await textInput.waitFor();
      await textInput.fill('B');
      await page.keyboard.press('Escape');
      await textInput.waitFor({ state: 'detached' });

      await page.keyboard.press('t');
      await sidebar
        .locator(`button[data-tip="${strings.paint.colorTips.green}"]`)
        .click();
      await sidebar.getByRole('button', { name: '1em', exact: true }).click();
      await page.mouse.click(
        box.x + box.width * 0.55,
        box.y + box.height * 0.55,
      );
      await textInput.waitFor();
      await textInput.fill('X');
      await page.keyboard.press('Escape');
      await textInput.waitFor({ state: 'detached' });

      await writeClipboardPng(solidRgbPng(8, 8, 255, 0, 255));
      await page.keyboard.press('ControlOrMeta+v');
      await waitFor(
        async () => (await paintRoot.locator('.paint-handle').count()) === 8,
        'pasted Magenta image selected with 8 resize handles',
      );
      await waitFor(
        () =>
          canvas.evaluate((el: HTMLCanvasElement) => {
            const ctx = el.getContext('2d');
            if (ctx === null) {
              return false;
            }
            const d = ctx.getImageData(0, 0, 8, 8).data;
            return d[0] > 200 && d[1] < 40 && d[2] > 200;
          }),
        'pasted Magenta image rendered onto live Paint canvas',
      );

      const livePixels = await canvas.evaluate((el: HTMLCanvasElement) => {
        const ctx = el.getContext('2d');
        return ctx === null
          ? []
          : [...ctx.getImageData(0, 0, el.width, el.height).data];
      });

      await page.keyboard.press('ControlOrMeta+Shift+S');
      let savedPngName = '';
      await waitFor(() => {
        const files = fs
          .readdirSync(saveDir)
          .filter((name) => name.endsWith('.png'));
        savedPngName = files[0] ?? '';
        return /^\d{4}-\d{2}-\d{2}--\d{2}-\d{2}-\d{2}\.png$/.test(savedPngName);
      }, 'composited PNG saved into saveFolder');
      await waitForSavedPaint(savedPngName, 40);

      const savedPngPath = path.join(saveDir, savedPngName);
      const savedDecoded = await decodePixelsOnDisk(
        page,
        savedPngPath,
        'image/png',
      );
      assert.strictEqual(savedDecoded.width, 40);
      assert.strictEqual(savedDecoded.height, 30);
      assert.deepStrictEqual(savedDecoded.rgba, livePixels);
      assert.strictEqual(
        hasRgbMatch(
          savedDecoded.rgba,
          (r, g, b) => r > 200 && g < 40 && b < 40,
        ),
        true,
        'saved PNG contains Red pencil stroke',
      );
      assert.strictEqual(
        hasRgbMatch(
          savedDecoded.rgba,
          (r, g, b) => r < 40 && g < 40 && b > 200,
        ),
        true,
        'saved PNG contains Blue rectangle',
      );
      assert.strictEqual(
        hasRgbMatch(savedDecoded.rgba, (r, g, b) => r < 40 && g > 80 && b < 40),
        true,
        'saved PNG contains Green text',
      );
      assert.strictEqual(
        hasRgbMatch(
          savedDecoded.rgba,
          (r, g, b) => r > 200 && g < 40 && b > 200,
        ),
        true,
        'saved PNG contains Magenta pasted image',
      );

      await page.keyboard.press('Shift+ArrowRight');
      await waitFor(
        async () =>
          (await paintRoot.locator('.editor-mark.unsaved').count()) === 1,
        'nudging pasted image marks tab dirty',
      );
      await page.keyboard.press('ControlOrMeta+s');
      await waitFor(
        async () =>
          (await paintRoot.locator('.editor-mark.unsaved').count()) === 0,
        'in-place Mod+S saves moved object',
      );
      const movedDecoded = await decodePixelsOnDisk(
        page,
        savedPngPath,
        'image/png',
      );
      const oldOrigin = movedDecoded.rgba.slice(0, 3);
      assert.deepStrictEqual(
        oldOrigin,
        [128, 128, 128],
        'previous pasted image position restored to original base pixel (no double-baking)',
      );
      const shiftedIdx = (2 * 40 + 12) * 4;
      assert.ok(
        movedDecoded.rgba[shiftedIdx] > 200 &&
          movedDecoded.rgba[shiftedIdx + 1] < 40 &&
          movedDecoded.rgba[shiftedIdx + 2] > 200,
        'shifted pasted image appears at new x=10..17 position on disk',
      );

      await writeClipboardPng(solidRgbPng(6, 6, 0, 255, 0));
      await page.keyboard.press('ControlOrMeta+v');
      await waitFor(
        async () =>
          (await paintRoot.locator('.editor-mark.unsaved').count()) === 1,
        'pasting Lime image marks Paint tab dirty before backgrounding',
      );

      await page.locator('.tabs [role="tab"]').first().click();
      const paintTab = page.locator('.tabs [role="tab"]', {
        has: page.locator('.tool-paint'),
      });
      await paintTab.hover();
      await paintTab.locator('.tab-close').click();
      const saveDialog = page.getByRole('dialog');
      await saveDialog.waitFor();
      await saveDialog
        .getByRole('button', { name: strings.confirm.save, exact: true })
        .click();
      await waitFor(
        async () => (await paintTab.count()) === 0,
        'dirty background Paint tab saved and closed',
      );
      const bgDecoded = await decodePixelsOnDisk(
        page,
        savedPngPath,
        'image/png',
      );
      assert.strictEqual(
        hasRgbMatch(bgDecoded.rgba, (r, g, b) => r < 40 && g > 200 && b < 40),
        true,
        'background Paint tab Save rendered and wrote Lime pasted image to disk',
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
        'sample.bmp active in Viewer',
      );
      await openActiveInPaint(page, 6);
      await page.keyboard.press('ControlOrMeta+Shift+S');
      let savedBmpName = '';
      await waitFor(() => {
        const files = fs
          .readdirSync(saveDir)
          .filter((name) => name.endsWith('.bmp'));
        savedBmpName = files[0] ?? '';
        return /^\d{4}-\d{2}-\d{2}--\d{2}-\d{2}-\d{2}\.bmp$/.test(savedBmpName);
      }, 'BMP copied into saveFolder');

      await waitForSavedPaint(savedBmpName, 6);
      const bmpBox = await canvas.boundingBox();
      assert.ok(bmpBox !== null);
      await page.keyboard.press('p');
      await sidebar
        .locator(`button[data-tip="${strings.paint.colorTips.red}"]`)
        .click();
      await sidebar.getByRole('button', { name: '2px', exact: true }).click();
      await page.mouse.click(
        bmpBox.x + bmpBox.width / 2,
        bmpBox.y + bmpBox.height / 2,
      );
      await waitFor(
        async () =>
          (await paintRoot.locator('.editor-mark.unsaved').count()) === 1,
        'BMP Paint tab dirty after pencil dot',
      );
      await page.keyboard.press('ControlOrMeta+s');
      await waitFor(
        async () =>
          (await paintRoot.locator('.editor-mark.unsaved').count()) === 0,
        'BMP saved in place cleanly',
      );
      const savedBmpPath = path.join(saveDir, savedBmpName);
      const rawBmp = fs.readFileSync(savedBmpPath);
      assert.strictEqual(rawBmp[0], 0x42);
      assert.strictEqual(rawBmp[1], 0x4d);
      const bmpDecoded = await decodePixelsOnDisk(
        page,
        savedBmpPath,
        'image/bmp',
      );
      assert.strictEqual(bmpDecoded.width, 6);
      assert.strictEqual(bmpDecoded.height, 2);
      assert.strictEqual(
        hasRgbMatch(bmpDecoded.rgba, (r, g, b) => r > 200 && g < 40 && b < 40),
        true,
        'saved BMP contains Red pencil dot',
      );
    });
  },
);
