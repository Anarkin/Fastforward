import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import {
  exifToolAt,
  exifToolProgram,
  type ExifToolClient,
} from '../../tools/commander/main/exifTool';
import { waitFor } from '../helpers/fixtures';
import { sampleJpeg, sampleQuickTimeVideo } from '../helpers/mediaFiles';
import {
  decodeImagePixels,
  firstExifRecord,
  leftoverTemps,
  makeQuadrantImage,
  openImagesTab,
  returnToOpened,
  twoFrameGif,
} from './changeImagesAppHelpers';
import {
  openFolder,
  opened,
  page,
  sharedCommanderApp,
} from './commanderAppFixtures';

const appFolder = path.join(__dirname, '..', '..', '..');

suite('App commander Change Files — Images', () => {
  sharedCommanderApp();

  let exif: ExifToolClient;

  beforeAll(() => {
    exif = exifToolAt(
      exifToolProgram({
        packaged: false,
        resourcesPath: '',
        appPath: appFolder,
        platform: process.platform,
        arch: process.arch,
      }),
    );
  });

  afterAll(async () => {
    await exif.dispose();
  });

  test('resizes an iPhone-like batch with EXIF Orientation=6 upright pixel verification, preserved metadata/GPS/dates, ICC stripping, and skipped non-images', async () => {
    const root = path.join(opened, 'change-images-iphone');
    fs.mkdirSync(root, { recursive: true });
    const landscapePath = path.join(root, 'a-landscape.jpg');
    const portraitPath = path.join(root, 'b-portrait-rot6.jpg');
    const alreadyFitPath = path.join(root, 'c-already-fit.jpg');
    const unchangedPngPath = path.join(root, 'd-unchanged.png');
    const animGifPath = path.join(root, 'e-anim.gif');
    const videoPath = path.join(root, 'f-clip.mp4');
    const thumbPath = path.join(root, '.thumb.jpg');
    const iccPath = path.join(
      appFolder,
      'node_modules',
      'pdfjs-dist',
      'iccs',
      'CGATS001Compat-v2-micro.icc',
    );

    const view = page.locator('.change-popup');
    try {
      fs.writeFileSync(
        landscapePath,
        await makeQuadrantImage(1600, 1200, 'image/jpeg', { quality: 0.98 }),
      );
      fs.writeFileSync(
        portraitPath,
        await makeQuadrantImage(1600, 1200, 'image/jpeg', { quality: 0.98 }),
      );
      fs.writeFileSync(
        alreadyFitPath,
        await makeQuadrantImage(800, 600, 'image/jpeg', {
          quality: 0.98,
          noisy: true,
        }),
      );
      const pngBytes = await makeQuadrantImage(400, 300, 'image/png');
      fs.writeFileSync(unchangedPngPath, pngBytes);
      const gifBytes = twoFrameGif();
      fs.writeFileSync(animGifPath, gifBytes);
      const videoBytes = sampleQuickTimeVideo('isom');
      fs.writeFileSync(videoPath, videoBytes);
      fs.writeFileSync(thumbPath, sampleJpeg());

      await exif.run([
        '-overwrite_original',
        '-EXIF:DateTimeOriginal=2026:10:23 10:46:15',
        '-EXIF:OffsetTimeOriginal=+02:00',
        '-EXIF:Make=Apple',
        '-EXIF:Model=iPhone 16 Pro',
        '-EXIF:GPSLatitude=47.4979',
        '-EXIF:GPSLatitudeRef=N',
        '-EXIF:GPSLongitude=19.0402',
        '-EXIF:GPSLongitudeRef=E',
        '-EXIF:Orientation#=6',
        '-EXIF:ExifImageWidth=1600',
        '-EXIF:ExifImageHeight=1200',
        `-ThumbnailImage<=${thumbPath}`,
        `-ICC_Profile<=${iccPath}`,
        portraitPath,
      ]);
      fs.rmSync(thumbPath, { force: true });

      const oldTime = new Date('2025-06-15T10:20:30.000Z');
      fs.utimesSync(portraitPath, oldTime, oldTime);
      const beforeFitSize = fs.statSync(alreadyFitPath).size;

      await openFolder('change-images-iphone', root);
      await page.keyboard.press('ControlOrMeta+a');
      await openImagesTab(true);

      await waitFor(
        async () => (await view.locator('.change-cell-changed').count()) === 3,
        'all 3 JPEGs loaded and planned after ExifTool inspection',
      );

      await view
        .locator(
          `input[aria-label="${strings.commander.changeImageWidthLabel}"]`,
        )
        .fill('800');
      await view
        .locator(
          `input[aria-label="${strings.commander.changeImageHeightLabel}"]`,
        )
        .fill('800');
      await view
        .locator(`input[aria-label="${strings.commander.changeImageQuality}"]`)
        .fill('66');

      await waitFor(async () => {
        const texts = await view
          .locator('.change-cell-changed')
          .allTextContents();
        return (
          texts.includes('800 × 600 · JPEG 66%') &&
          texts.includes('600 × 800 · JPEG 66%')
        );
      }, 'portrait Orientation=6 photo planned as 600 x 800 and landscape as 800 x 600');

      const layout = await view.evaluate((dialog) => {
        const box = (sel: string) =>
          dialog.querySelector(sel)?.getBoundingClientRect();
        const dlg = dialog.getBoundingClientRect();
        const sizeH = box('.change-header-meta .change-image-size-col');
        const dimsH = box('.change-header-meta .change-image-dims-col');
        const resH = box(
          '.change-split-header > .change-header-cell:last-child',
        );
        const sizeC = box('.change-cell .change-image-size-col');
        const dimsC = box('.change-cell .change-image-dims-col');
        const sub = box('button[type="submit"]');
        return {
          inside:
            dlg.left >= 0 &&
            dlg.top >= 0 &&
            dlg.right <= window.innerWidth + 1 &&
            dlg.bottom <= window.innerHeight + 1,
          ordered:
            sizeH !== undefined &&
            dimsH !== undefined &&
            resH !== undefined &&
            sizeH.right <= dimsH.left + 1 &&
            dimsH.right <= resH.left + 1,
          aligned:
            sizeH !== undefined &&
            sizeC !== undefined &&
            dimsH !== undefined &&
            dimsC !== undefined &&
            Math.abs(sizeH.right - sizeC.right) <= 2 &&
            Math.abs(dimsH.right - dimsC.right) <= 2,
          submitVisible:
            sub !== undefined &&
            sub.right <= dlg.right + 1 &&
            sub.bottom <= dlg.bottom + 1,
        };
      });
      assert.deepStrictEqual(layout, {
        inside: true,
        ordered: true,
        aligned: true,
        submitVisible: true,
      });

      await view.locator('button[type="submit"]').click();

      await waitFor(async () => {
        if (!(await view.locator('button[type="submit"]').isVisible())) {
          return false;
        }
        const dims = await view
          .locator('.change-cell .change-image-dims-col')
          .allTextContents();
        return (
          dims.includes('600 × 800') &&
          dims.filter((d) => d === '800 × 600').length === 2
        );
      }, 'resized images refreshed in Change Files list');

      const portraitDecoded = await decodeImagePixels(
        portraitPath,
        'image/jpeg',
      );
      assert.strictEqual(portraitDecoded.width, 600);
      assert.strictEqual(portraitDecoded.height, 800);
      const tl = portraitDecoded.sample(0.25, 0.25);
      const tr = portraitDecoded.sample(0.75, 0.25);
      const bl = portraitDecoded.sample(0.25, 0.75);
      const br = portraitDecoded.sample(0.75, 0.75);
      assert.ok(
        tl[2] > 200 && tl[0] < 60,
        `top-left should be blue, got ${tl.join(',')}`,
      );
      assert.ok(
        tr[0] > 200 && tr[1] < 60,
        `top-right should be red, got ${tr.join(',')}`,
      );
      assert.ok(
        bl[0] > 200 && bl[1] > 200 && bl[2] < 60,
        `bottom-left should be yellow, got ${bl.join(',')}`,
      );
      assert.ok(
        br[1] > 200 && br[0] < 60,
        `bottom-right should be green, got ${br.join(',')}`,
      );

      const { output } = await exif.run([
        '-json',
        '-n',
        '-File:ImageWidth',
        '-File:ImageHeight',
        '-DateTimeOriginal',
        '-OffsetTimeOriginal',
        '-Make',
        '-Model',
        '-GPSLatitude',
        '-GPSLongitude',
        '-Orientation',
        '-ExifImageWidth',
        '-ExifImageHeight',
        '-ColorSpace',
        '-ThumbnailImage',
        '-ProfileClass',
        portraitPath,
      ]);
      const meta = firstExifRecord(output);
      assert.strictEqual(meta.ImageWidth, 600);
      assert.strictEqual(meta.ImageHeight, 800);
      assert.strictEqual(meta.DateTimeOriginal, '2026:10:23 10:46:15');
      assert.strictEqual(meta.OffsetTimeOriginal, '+02:00');
      assert.strictEqual(meta.Make, 'Apple');
      assert.strictEqual(meta.Model, 'iPhone 16 Pro');
      assert.ok(Math.abs(Number(meta.GPSLatitude) - 47.4979) < 0.001);
      assert.ok(Math.abs(Number(meta.GPSLongitude) - 19.0402) < 0.001);
      assert.strictEqual(meta.Orientation, 1);
      assert.strictEqual(meta.ExifImageWidth, 600);
      assert.strictEqual(meta.ExifImageHeight, 800);
      assert.strictEqual(meta.ColorSpace, 1);
      assert.strictEqual(meta.ThumbnailImage, undefined);
      assert.strictEqual(meta.ProfileClass, undefined);

      assert.ok(
        Math.abs(fs.statSync(portraitPath).mtimeMs - oldTime.getTime()) < 2000,
      );
      assert.ok(fs.statSync(alreadyFitPath).size < beforeFitSize);
      assert.deepStrictEqual(fs.readFileSync(unchangedPngPath), pngBytes);
      assert.deepStrictEqual(
        new Uint8Array(fs.readFileSync(animGifPath)),
        gifBytes,
      );
      assert.deepStrictEqual(fs.readFileSync(videoPath), videoBytes);
      assert.deepStrictEqual(leftoverTemps(root), []);
    } finally {
      await returnToOpened();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('composites transparent PNG onto white for JPEG, preserves alpha for WebP, strips metadata when unchecked, and handles Save copy collisions and presets', async () => {
    const root = path.join(opened, 'change-images-formats');
    fs.mkdirSync(root, { recursive: true });
    const alphaPngPath = path.join(root, 'alpha.png');
    const metaJpgPath = path.join(root, 'tagged.jpg');

    const view = page.locator('.change-popup');
    try {
      const alphaPngBytes = await makeQuadrantImage(200, 100, 'image/png', {
        transparentRight: true,
      });
      fs.writeFileSync(alphaPngPath, alphaPngBytes);
      fs.writeFileSync(
        metaJpgPath,
        await makeQuadrantImage(300, 200, 'image/jpeg', { quality: 0.95 }),
      );
      await exif.run([
        '-overwrite_original',
        '-EXIF:DateTimeOriginal=2026:10:23 12:00:00',
        '-EXIF:Make=Apple',
        '-EXIF:GPSLatitude=47.4979',
        '-EXIF:GPSLatitudeRef=N',
        metaJpgPath,
      ]);

      await openFolder('change-images-formats', root);
      await page.keyboard.press('ControlOrMeta+a');
      await openImagesTab(true);

      await waitFor(
        async () =>
          (await view
            .locator('.change-cell .change-image-dims-col')
            .count()) === 2,
        'both images inspected',
      );

      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageModes.keepSize,
        })
        .click();
      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageFormats.jpeg,
        })
        .click();
      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageOutputs.copy,
        })
        .click();
      await view.locator('.change-suffix-input').fill('-copy');
      await view
        .locator('label', {
          hasText: strings.commander.changeImageKeepMetadata,
        })
        .locator('input[type="checkbox"]')
        .uncheck();

      await view.locator('button[type="submit"]').click();

      const alphaJpgCopy = path.join(root, 'alpha-copy.jpg');
      const taggedJpgCopy = path.join(root, 'tagged-copy.jpg');
      await waitFor(
        async () =>
          fs.existsSync(alphaJpgCopy) &&
          fs.existsSync(taggedJpgCopy) &&
          (await view.locator('button[type="submit"]').isVisible()) &&
          (await view.locator('button[type="submit"]').isDisabled()) &&
          (await view.locator('.change-status-error').count()) === 2,
        'JPEG copies created and re-run blocked by target-exists detection',
      );

      assert.deepStrictEqual(fs.readFileSync(alphaPngPath), alphaPngBytes);
      const jpegPixels = await decodeImagePixels(alphaJpgCopy, 'image/jpeg');
      assert.strictEqual(jpegPixels.width, 200);
      assert.strictEqual(jpegPixels.height, 100);
      const jpegLeft = jpegPixels.sample(0.25, 0.25);
      assert.ok(jpegLeft[0] > 200 && jpegLeft[1] < 60 && jpegLeft[2] < 60);
      const rightPixel = jpegPixels.sample(0.75, 0.5);
      assert.ok(
        rightPixel[0] > 245 && rightPixel[1] > 245 && rightPixel[2] > 245,
        `transparent area should composite to white in JPEG, got ${rightPixel.join(',')}`,
      );

      const { output: strippedOut } = await exif.run([
        '-json',
        '-Make',
        '-GPSLatitude',
        '-DateTimeOriginal',
        taggedJpgCopy,
      ]);
      const stripped = firstExifRecord(strippedOut);
      assert.strictEqual(stripped.Make, undefined);
      assert.strictEqual(stripped.GPSLatitude, undefined);
      assert.strictEqual(stripped.DateTimeOriginal, undefined);

      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageFormats.webp,
        })
        .click();
      await view.locator('button[type="submit"]').click();

      const alphaWebpCopy = path.join(root, 'alpha-copy.webp');
      const taggedWebpCopy = path.join(root, 'tagged-copy.webp');
      await waitFor(
        async () =>
          fs.existsSync(alphaWebpCopy) &&
          fs.existsSync(taggedWebpCopy) &&
          (await view.locator('button[type="submit"]').isVisible()) &&
          (await view.locator('button[type="submit"]').isDisabled()) &&
          (await view.locator('.change-status-error').count()) === 2,
        'both WebP copies created and dialog refresh settled',
      );
      const webpPixels = await decodeImagePixels(alphaWebpCopy, 'image/webp');
      const webpLeft = webpPixels.sample(0.25, 0.25);
      assert.ok(webpLeft[0] > 200 && webpLeft[1] < 60 && webpLeft[3] === 255);
      assert.strictEqual(webpPixels.sample(0.75, 0.5)[3], 0);

      await page.keyboard.press('Escape');
      await view.waitFor({ state: 'detached' });

      await openImagesTab(false);
      await waitFor(
        async () =>
          (await view
            .locator('[role="radio"][aria-checked="true"]', {
              hasText: strings.commander.changeImageFormats.webp,
            })
            .count()) === 1,
        'lastImageConfig restored automatically on reopen',
      );
      assert.deepStrictEqual(leftoverTemps(root), []);
    } finally {
      await returnToOpened();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('supports ignoreOrientation on non-square Fit, Percent mode, format-changing Overwrite, and saving/loading/removing image presets', async () => {
    const root = path.join(opened, 'change-images-modes');
    fs.mkdirSync(root, { recursive: true });
    const portraitPng = path.join(root, 'tall.png');

    const view = page.locator('.change-popup');
    try {
      fs.writeFileSync(
        portraitPng,
        await makeQuadrantImage(1200, 1600, 'image/png'),
      );

      await openFolder('change-images-modes', root);
      await page.keyboard.press('ControlOrMeta+a');
      await openImagesTab(true);

      await waitFor(
        async () =>
          (await view
            .locator('.change-cell .change-image-dims-col')
            .textContent()) === '1200 × 1600',
        'tall portrait PNG inspected',
      );

      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageModes.fit,
        })
        .click();
      await view
        .locator(
          `input[aria-label="${strings.commander.changeImageWidthLabel}"]`,
        )
        .fill('800');
      await view
        .locator(
          `input[aria-label="${strings.commander.changeImageHeightLabel}"]`,
        )
        .fill('600');
      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageFormats.jpeg,
        })
        .click();
      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageOutputs.overwrite,
        })
        .click();

      await waitFor(
        async () =>
          (await view.locator('.change-cell-changed').textContent())?.includes(
            '600 × 800 · JPEG',
          ) === true,
        'ignoreOrientation swaps 800x600 to 600x800 for portrait image',
      );

      await view
        .locator('label', {
          hasText: strings.commander.changeImageIgnoreOrientation,
        })
        .locator('input[type="checkbox"]')
        .uncheck();
      await waitFor(
        async () =>
          (await view.locator('.change-cell-changed').textContent())?.includes(
            '450 × 600 · JPEG',
          ) === true,
        'unchecking ignoreOrientation fits portrait strictly into 800x600 as 450x600',
      );

      const presetsBtn = view.locator('.menu-button-trigger', {
        hasText: strings.commander.changePresetsButton,
      });
      await presetsBtn.click();
      await page
        .locator('.menu button', {
          hasText: strings.commander.changeSavePreset,
        })
        .click();
      const promptDialog = page.locator(
        `[role="dialog"][aria-label="${strings.commander.changePresetPromptTitle}"]`,
      );
      await promptDialog.waitFor();
      await promptDialog.locator('input').fill('Strict Box');
      await promptDialog.locator('button[type="submit"]').click();
      await promptDialog.waitFor({ state: 'detached' });

      await presetsBtn.click();
      await page
        .locator('.menu button', { hasText: strings.commander.changeResetForm })
        .click();
      await waitFor(
        async () =>
          (await view
            .locator(
              `input[aria-label="${strings.commander.changeImageWidthLabel}"]`,
            )
            .inputValue()) === '4032',
        'Reset form restored default width 4032',
      );

      await presetsBtn.click();
      await page.locator('.menu button', { hasText: 'Strict Box' }).click();
      await waitFor(
        async () =>
          (await view
            .locator(
              `input[aria-label="${strings.commander.changeImageWidthLabel}"]`,
            )
            .inputValue()) === '800',
        'Saved preset Strict Box restored width 800',
      );

      await view
        .locator('[role="radio"]', {
          hasText: strings.commander.changeImageModes.percent,
        })
        .click();
      await view
        .locator(
          `input[aria-label="${strings.commander.changeImagePercentLabel}"]`,
        )
        .fill('50');
      await view.locator('button[type="submit"]').click();

      const convertedJpg = path.join(root, 'tall.jpg');
      await waitFor(
        async () =>
          fs.existsSync(convertedJpg) &&
          !fs.existsSync(portraitPng) &&
          (await view.locator('button[type="submit"]').isVisible()) &&
          (await view.locator('.change-cell-name').textContent()) ===
            'tall.jpg' &&
          (await view
            .locator('.change-cell .change-image-dims-col')
            .textContent()) === '600 × 800',
        'PNG overwritten as converted 50% JPEG and Change Files list refreshed',
      );
      const converted = await decodeImagePixels(convertedJpg, 'image/jpeg');
      assert.strictEqual(converted.width, 600);
      assert.strictEqual(converted.height, 800);

      await presetsBtn.click();
      const strictEntry = page.locator('.menu .menu-entry', {
        hasText: 'Strict Box',
      });
      await strictEntry.hover();
      await strictEntry
        .locator(
          `button[aria-label="${strings.commander.changeRemovePresetOf('Strict Box')}"]`,
        )
        .click();
      await waitFor(
        async () => (await strictEntry.count()) === 0,
        'Strict Box preset removed from menu',
      );
      assert.deepStrictEqual(leftoverTemps(root), []);
    } finally {
      if (await view.isVisible()) {
        const presetsBtn = view.locator('.menu-button-trigger', {
          hasText: strings.commander.changePresetsButton,
        });
        if (await presetsBtn.isVisible()) {
          await presetsBtn.click().catch(() => undefined);
          const strictEntry = page.locator('.menu .menu-entry', {
            hasText: 'Strict Box',
          });
          if ((await strictEntry.count()) > 0) {
            await strictEntry.hover().catch(() => undefined);
            await strictEntry
              .locator(
                `button[aria-label="${strings.commander.changeRemovePresetOf('Strict Box')}"]`,
              )
              .click()
              .catch(() => undefined);
          }
        }
      }
      await returnToOpened();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('orients PNG and WebP files with EXIF Orientation=6 upright and preserves metadata', async () => {
    const root = path.join(opened, 'change-images-png-webp-rot6');
    fs.mkdirSync(root, { recursive: true });
    const rotPng = path.join(root, 'a-rot6.png');
    const rotWebp = path.join(root, 'b-rot6.webp');
    const view = page.locator('.change-popup');
    try {
      fs.writeFileSync(rotPng, await makeQuadrantImage(400, 200, 'image/png'));
      fs.writeFileSync(
        rotWebp,
        await makeQuadrantImage(400, 200, 'image/webp', { quality: 0.95 }),
      );
      await exif.run([
        '-overwrite_original',
        '-EXIF:Orientation#=6',
        '-EXIF:Make=Apple',
        rotPng,
        rotWebp,
      ]);

      await openFolder('change-images-png-webp-rot6', root);
      await page.keyboard.press('ControlOrMeta+a');
      await openImagesTab(true);

      await view
        .locator(
          `input[aria-label="${strings.commander.changeImageWidthLabel}"]`,
        )
        .fill('200');
      await view
        .locator(
          `input[aria-label="${strings.commander.changeImageHeightLabel}"]`,
        )
        .fill('200');

      await waitFor(
        async () => (await view.locator('.change-cell-changed').count()) === 2,
        'both EXIF-rotated PNG and WebP planned',
      );
      await view.locator('button[type="submit"]').click();

      await waitFor(async () => {
        if (!(await view.locator('button[type="submit"]').isVisible())) {
          return false;
        }
        const dims = await view
          .locator('.change-cell .change-image-dims-col')
          .allTextContents();
        return dims.length === 2 && dims.every((d) => d === '100 × 200');
      }, 'PNG and WebP oriented upright to 100 x 200');

      for (const [file, mime] of [
        [rotPng, 'image/png'],
        [rotWebp, 'image/webp'],
      ] as const) {
        const decoded = await decodeImagePixels(file, mime);
        assert.strictEqual(decoded.width, 100);
        assert.strictEqual(decoded.height, 200);
        const tl = decoded.sample(0.25, 0.25);
        const tr = decoded.sample(0.75, 0.25);
        const bl = decoded.sample(0.25, 0.75);
        const br = decoded.sample(0.75, 0.75);
        assert.ok(tl[2] > 200 && tl[0] < 60, `${file} tl=${tl.join(',')}`);
        assert.ok(tr[0] > 200 && tr[1] < 60, `${file} tr=${tr.join(',')}`);
        assert.ok(
          bl[0] > 200 && bl[1] > 200 && bl[2] < 60,
          `${file} bl=${bl.join(',')}`,
        );
        assert.ok(br[1] > 200 && br[0] < 60, `${file} br=${br.join(',')}`);
        const { output } = await exif.run([
          '-json',
          '-n',
          '-ImageWidth',
          '-ImageHeight',
          '-Orientation',
          '-Make',
          file,
        ]);
        const meta = firstExifRecord(output);
        assert.strictEqual(meta.ImageWidth, 100);
        assert.strictEqual(meta.ImageHeight, 200);
        assert.strictEqual(meta.Orientation, 1);
        assert.strictEqual(meta.Make, 'Apple');
      }
      assert.deepStrictEqual(leftoverTemps(root), []);
    } finally {
      await returnToOpened();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
