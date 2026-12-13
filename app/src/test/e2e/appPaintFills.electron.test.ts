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
import { blue, gray, lime, paintStage } from './paintStage';

suite('App Paint fills', () => {
  let folder: string;
  let settingsFile: string;
  let app: ElectronApplication | undefined;
  let page: Page;

  const { canvas, tool, handlesOf, boxOf, pixelAt, shownScale, clickPixel } =
    paintStage(() => page);

  beforeAll(async () => {
    folder = tempFolder('app-paint-fills');
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    const picture = path.join(folder, 'picture.png');
    fs.writeFileSync(picture, grayPng(240, 180));
    settingsFile = path.join(profile, 'settings.user.json');
    fs.writeFileSync(settingsFile, JSON.stringify({}));
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'paint', root: picture }],
        activeTab: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await canvas().waitFor();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  beforeEach(async () => {
    await tool(strings.paint.tools.pencil).click();
    await tool(strings.paint.tools.select).click();
    while ((await page.locator('.paint-layer').count()) > 1) {
      await page.keyboard.press('ControlOrMeta+z');
    }
  });

  test('picks a fill up as any object: moved, recolored and deleted apart from the outline around it, which a click near to it still takes', async () => {
    const scale = await shownScale();
    const image = await boxOf(canvas());
    const at = (x: number, y: number) =>
      [image.x + (x + 0.5) * scale, image.y + (y + 0.5) * scale] as const;
    const swatch = (tip: string) => page.locator(`button[data-tip="${tip}"]`);
    const turned = (x: number, y: number, color: readonly number[]) =>
      waitFor(
        async () => (await pixelAt(x, y)).join() === color.join(),
        `${x},${y} turned ${color.join()}`,
      );

    await page.keyboard.press('r');
    await swatch(strings.paint.colorTips.blue).click();
    await tool('2px').click();
    await page.mouse.move(...at(20, 20));
    await page.mouse.down();
    await page.mouse.move(...at(100, 100));
    await page.mouse.up();
    await page.keyboard.press('b');
    await swatch(strings.paint.colorTips.lime).click();
    await clickPixel(60, 60);
    await turned(60, 60, lime);

    await page.keyboard.press('s');
    await clickPixel(200, 150);
    await handlesOf('canvas').first().waitFor();
    await page.mouse.move(...at(60, 60));
    await waitFor(
      async () =>
        (await page
          .locator('.paint-stage')
          .evaluate((el) => getComputedStyle(el).cursor)) === 'grab',
      'a hand over the fill',
    );
    await page.mouse.down();
    await page.mouse.move(...at(120, 60));
    await page.mouse.move(...at(160, 110));
    await page.mouse.up();
    await turned(160, 110, lime);
    assert.deepStrictEqual(await pixelAt(60, 60), gray);
    assert.deepStrictEqual(await pixelAt(20, 60), blue);

    await swatch(strings.paint.colorTips.blue).click();
    await turned(160, 110, blue);
    await page.keyboard.press('Delete');
    await turned(160, 110, gray);
    for (let step = 0; step < 3; step += 1) {
      await page.keyboard.press('ControlOrMeta+z');
    }
    await turned(60, 60, lime);

    await page.keyboard.press('Escape');
    await handlesOf('canvas').first().waitFor();
    await clickPixel(23, 60);
    await handlesOf('object').first().waitFor();
    assert.strictEqual(await handlesOf('object').count(), 8);
  });

  test('fills a shape drawn with the pencil up to its line without a fringe of what was there before, whatever its width, and keeps a smooth edge once moved', async () => {
    const scale = await shownScale();
    const image = await boxOf(canvas());
    const at = (x: number, y: number) =>
      [image.x + x * scale, image.y + y * scale] as const;
    const outline = Array.from({ length: 37 }, (_, step) => {
      const turn = (step / 36) * Math.PI * 2;
      const radius = 40 * (1 + 0.18 * Math.sin(3 * turn));
      return [
        Math.round(60 + radius * Math.cos(turn)),
        Math.round(80 + radius * Math.sin(turn)),
      ] as const;
    });
    for (const width of ['2px', '3px', '4px', '5px', '12px']) {
      await page.keyboard.press('p');
      await page
        .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
        .click();
      await tool(width).click();
      await page.mouse.move(...at(...outline[0]));
      await page.mouse.down();
      for (const [x, y] of outline) {
        await page.mouse.move(...at(x, y));
      }
      await page.mouse.up();
      await handlesOf('canvas').first().waitFor({ state: 'detached' });
      await page.keyboard.press('b');
      await page
        .locator(`button[data-tip="${strings.paint.colorTips.lime}"]`)
        .click();
      await clickPixel(60, 80);
      await waitFor(
        async () => (await pixelAt(60, 80)).join() === lime.join(),
        'the inside of the shape filled',
      );
      const fringe = await canvas().evaluate(
        (el: HTMLCanvasElement, corners) => {
          const ctx = el.getContext('2d');
          const shape = new Path2D();
          for (const [x, y] of corners) {
            shape.lineTo(x, y);
          }
          shape.closePath();
          const data = ctx?.getImageData(0, 0, el.width, el.height).data ?? [];
          let before = 0;
          for (let y = 0; y < el.height; y += 1) {
            for (let x = 0; x < el.width; x += 1) {
              if (ctx?.isPointInPath(shape, x + 0.5, y + 0.5) === true) {
                before = Math.max(before, data[(y * el.width + x) * 4]);
              }
            }
          }
          return before;
        },
        outline,
      );
      assert.ok(
        fringe <= 16,
        `gray left inside a line of ${width}: ${String(fringe)}`,
      );

      await page.keyboard.press('s');
      await page.mouse.move(...at(60, 80));
      await page.mouse.down();
      await page.mouse.move(...at(120, 85));
      await page.mouse.move(...at(180, 90));
      await page.mouse.up();
      await waitFor(
        async () => (await pixelAt(180, 90)).join() === lime.join(),
        'the fill moved',
      );
      const blended = await canvas().evaluate((el: HTMLCanvasElement) => {
        const data =
          el.getContext('2d')?.getImageData(125, 0, 115, el.height).data ?? [];
        let found = 0;
        for (let pixel = 0; pixel < data.length; pixel += 4) {
          const [red, green] = [data[pixel], data[pixel + 1]];
          if (red > 10 && red < 118 && green > 138 && green < 245) {
            found += 1;
          }
        }
        return found;
      });
      assert.ok(
        blended > 40,
        `pixels blended along the edge with ${width}: ${String(blended)}`,
      );
      for (let step = 0; step < 3; step += 1) {
        await page.keyboard.press('ControlOrMeta+z');
      }
      await waitFor(
        async () => (await pixelAt(180, 90)).join() === gray.join(),
        'the picture as it was',
      );
    }
  });

  test('fills every area a scribble encloses without a pixel left pale where its lines cross and meet at sharp angles, nor one colored outside of it', async () => {
    await canvas().evaluate((el: HTMLCanvasElement) => {
      for (let read = 0; read < 10; read += 1) {
        el.getContext('2d')?.getImageData(0, 0, 1, 1);
      }
    });
    const scale = await shownScale();
    const image = await boxOf(canvas());
    const at = (x: number, y: number) =>
      [image.x + x * scale, image.y + y * scale] as const;
    const scribble = [
      [20, 30],
      [215, 62],
      [25, 75],
      [210, 100],
      [60, 20],
      [75, 165],
      [120, 25],
      [110, 160],
      [225, 40],
      [30, 150],
      [222, 135],
      [22, 48],
      [62, 88],
      [22, 128],
      [62, 168],
      [102, 128],
      [62, 88],
    ] as const;
    for (const width of ['1px', '2px', '3px', '5px']) {
      await page.keyboard.press('p');
      await page
        .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
        .click();
      await tool(width).click();
      await page.mouse.move(...at(...scribble[0]));
      await page.mouse.down();
      for (const [x, y] of scribble) {
        await page.mouse.move(...at(x, y));
      }
      await page.mouse.up();
      await handlesOf('canvas').first().waitFor({ state: 'detached' });
      await page.keyboard.press('b');
      await page
        .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
        .click();

      const enclosed = () =>
        canvas().evaluate((el: HTMLCanvasElement) => {
          const { width: across, height: down } = el;
          const data =
            el.getContext('2d')?.getImageData(0, 0, across, down).data ?? [];
          const isGray = (pixel: number) =>
            data[pixel * 4] === 128 &&
            data[pixel * 4 + 1] === 128 &&
            data[pixel * 4 + 2] === 128;
          const seen = new Uint8Array(across * down);
          const pending = [0];
          seen[0] = 1;
          for (let pixel = pending.pop(); pixel !== undefined;) {
            const x = pixel % across;
            for (const next of [
              x > 0 ? pixel - 1 : -1,
              x < across - 1 ? pixel + 1 : -1,
              pixel - across,
              pixel + across,
            ]) {
              if (
                next >= 0 &&
                next < seen.length &&
                seen[next] === 0 &&
                isGray(next)
              ) {
                seen[next] = 1;
                pending.push(next);
              }
            }
            pixel = pending.pop();
          }
          const left = seen.findIndex(
            (outside, pixel) => outside === 0 && isGray(pixel),
          );
          return left === -1
            ? undefined
            : ([left % across, Math.floor(left / across)] as const);
        });
      const outside = await canvas().evaluate((el: HTMLCanvasElement) => {
        const { width: across, height: down } = el;
        const data =
          el.getContext('2d')?.getImageData(0, 0, across, down).data ?? [];
        const isGray = (pixel: number) =>
          data[pixel * 4] === 128 && data[pixel * 4 + 1] === 128;
        const touching = (pixel: number) => {
          const x = pixel % across;
          return [
            x > 0 ? pixel - 1 : -1,
            x < across - 1 ? pixel + 1 : -1,
            pixel - across,
            pixel + across,
          ].filter((next) => next >= 0 && next < across * down);
        };
        const seen = new Uint8Array(across * down);
        const pending = [0];
        for (let pixel = pending.pop(); pixel !== undefined;) {
          if (seen[pixel] === 0 && isGray(pixel)) {
            seen[pixel] = 1;
            pending.push(...touching(pixel));
          }
          pixel = pending.pop();
        }
        return Array.from(seen, (isOutside, pixel) => {
          const isRim =
            !isGray(pixel) &&
            touching(pixel).some((next) => seen[next] === 1) &&
            !touching(pixel).some((next) => seen[next] === 0 && isGray(next));
          return isOutside === 1 || isRim ? data[pixel * 4] : -1;
        });
      });
      let filled = 0;
      for (let next = await enclosed(); next !== undefined; filled += 1) {
        const [x, y] = next;
        await clickPixel(x, y);
        await waitFor(
          async () => (await pixelAt(x, y)).join() === blue.join(),
          `the area at ${x},${y} filled`,
        );
        next = await enclosed();
      }
      assert.ok(filled > 8, `areas enclosed: ${String(filled)}`);

      const pale = await canvas().evaluate((el: HTMLCanvasElement) => {
        const { width: across, height: down } = el;
        const data =
          el.getContext('2d')?.getImageData(0, 0, across, down).data ?? [];
        const red = (pixel: number) => data[pixel * 4];
        const around = [-across - 1, -across, -across + 1, -1].flatMap(
          (step) => [step, -step],
        );
        const open = new Uint8Array(across * down);
        const pending: number[] = [];
        for (let pixel = 0; pixel < open.length; pixel += 1) {
          if (red(pixel) === 128) {
            open[pixel] = 1;
            pending.push(pixel);
          }
        }
        for (let from = pending.pop(); from !== undefined;) {
          for (const step of around) {
            const next = from + step;
            if (open[next] === 0 && red(next) > 0) {
              open[next] = 1;
              if (red(next) > 19) {
                pending.push(next);
              }
            }
          }
          from = pending.pop();
        }
        const found: string[] = [];
        for (let pixel = 0; pixel < open.length; pixel += 1) {
          if (open[pixel] === 0 && red(pixel) > 12) {
            const row = Math.floor(pixel / across);
            found.push(`${pixel % across},${row}:${red(pixel)}`);
          }
        }
        return found;
      });
      assert.deepStrictEqual(pale, [], `pale pixels inside with ${width}`);
      const spilt = await canvas().evaluate((el: HTMLCanvasElement, before) => {
        const data =
          el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data ??
          [];
        return before.filter(
          (red, pixel) => red !== -1 && Math.abs(data[pixel * 4] - red) > 40,
        ).length;
      }, outside);
      assert.strictEqual(spilt, 0, `pixels colored outside with ${width}`);
      for (let step = 0; step <= filled; step += 1) {
        await page.keyboard.press('ControlOrMeta+z');
      }
      await waitFor(
        async () => (await pixelAt(117, 46)).join() === gray.join(),
        'the picture as it was',
      );
    }
  });

  test('keeps a fill through a reload of the page, as a saved setting makes one, its pixels handed back by the main process, and never reads the canvas shown, which Chromium then draws its strokes on another way than into the file', async () => {
    const scale = await shownScale();
    const image = await boxOf(canvas());
    await canvas().evaluate((el: HTMLCanvasElement) => {
      const ctx = el.getContext('2d');
      if (ctx !== null) {
        const read = ctx.getImageData.bind(ctx);
        ctx.getImageData = (...of: Parameters<typeof read>) => {
          document.documentElement.dataset.canvasRead = 'yes';
          return read(...of);
        };
      }
    });
    await page.keyboard.press('p');
    await page
      .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
      .click();
    await tool('3px').click();
    await page.mouse.move(image.x + 20 * scale, image.y + 20 * scale);
    await page.mouse.down();
    for (const [x, y] of [
      [150, 40],
      [60, 140],
      [20, 20],
    ]) {
      await page.mouse.move(image.x + x * scale, image.y + y * scale);
    }
    await page.mouse.up();
    const layers = page.locator('.paint-layer');
    await page.keyboard.press('b');
    for (const [at, tip] of [
      strings.paint.colorTips.yellow,
      strings.paint.colorTips.red,
      strings.paint.colorTips.lime,
    ].entries()) {
      await page.locator(`button[data-tip="${tip}"]`).click();
      await clickPixel(75, 65);
      await waitFor(
        async () => (await layers.count()) === at + 3,
        `fill ${at + 1} listed`,
      );
      await page.keyboard.press('p');
      await page.keyboard.press('b');
    }
    assert.strictEqual(
      await page.locator('html').getAttribute('data-canvas-read'),
      null,
    );
    assert.deepStrictEqual(await pixelAt(75, 65), lime);

    const reloaded = page.waitForEvent('domcontentloaded');
    await writeWhole(settingsFile, JSON.stringify({ saveFolder: folder }));
    await reloaded;
    await canvas().waitFor();
    await waitFor(
      async () => (await pixelAt(75, 65)).join() === lime.join(),
      'the fill drawn again',
    );
    assert.strictEqual(await layers.count(), 5);
    assert.deepStrictEqual(await pixelAt(10, 100), gray);
    for (let step = 0; step < 4; step += 1) {
      await layers.first().hover();
      await layers.first().locator('.paint-layer-delete').click();
    }
    await waitFor(async () => (await layers.count()) === 1, 'the layers gone');
  });
});
