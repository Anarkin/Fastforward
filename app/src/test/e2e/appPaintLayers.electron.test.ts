import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { paintPalette } from '../../tools/paint/shared/palette';
import { waitFor } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { grayPng } from './images';

const gray = [128, 128, 128, 255];
const lime = [0, 255, 0, 255];
const blue = [0, 0, 255, 255];
const { layerNames } = strings.paint;

suite('App Paint layers', () => {
  let folder: string;
  let app: ElectronApplication | undefined;
  let page: Page;

  const canvas = () => page.locator('.paint-canvas');
  const panel = () => page.locator('.paint-layers');
  const layers = () => panel().locator('.paint-layer');
  const layer = (at: number) => layers().nth(at).locator('.paint-layer-button');

  const names = () =>
    panel()
      .locator('.paint-layer-button')
      .evaluateAll((buttons) =>
        buttons.map((button) => button.getAttribute('aria-label')),
      );

  const active = () =>
    panel()
      .locator('.paint-layer-button')
      .evaluateAll((buttons) =>
        buttons.findIndex(
          (button) => button.getAttribute('aria-pressed') === 'true',
        ),
      );

  const boxOf = async (locator: ReturnType<typeof canvas>) => {
    const box = await locator.boundingBox();
    assert.ok(box !== null);
    return box;
  };

  const pixelAt = (x: number, y: number) =>
    canvas().evaluate(
      (el: HTMLCanvasElement, [left, top]) => [
        ...(el.getContext('2d')?.getImageData(left, top, 1, 1).data ?? []),
      ],
      [x, y] as const,
    );

  const turned = (x: number, y: number, color: readonly number[]) =>
    waitFor(
      async () => (await pixelAt(x, y)).join() === color.join(),
      `${x},${y} turned ${color.join()}`,
    );

  const stacked = (expected: readonly string[]) =>
    waitFor(
      async () => JSON.stringify(await names()) === JSON.stringify(expected),
      `the layers ${expected.join(', ')}`,
    );

  const drawnIn = (at: number, color: readonly number[]) =>
    layers()
      .nth(at)
      .locator('canvas')
      .evaluate(
        (el: HTMLCanvasElement, wanted) => {
          const data =
            el.getContext('2d')?.getImageData(0, 0, el.width, el.height).data ??
            [];
          let found = 0;
          for (let i = 0; i < data.length; i += 4) {
            if (wanted.every((part, channel) => data[i + channel] === part)) {
              found += 1;
            }
          }
          return found / (el.width * el.height);
        },
        [...color],
      );

  async function drawRectangle(
    tip: string,
    [left, top, right, bottom]: readonly [number, number, number, number],
  ): Promise<void> {
    const image = await boxOf(canvas());
    const scale = image.width / 240;
    await page.keyboard.press('r');
    await page.locator(`button[data-tip="${tip}"]`).click();
    await page
      .locator('.paint-sidebar')
      .getByRole('button', { name: '12px', exact: true })
      .click();
    await page.mouse.move(image.x + left * scale, image.y + top * scale);
    await page.mouse.down();
    await page.mouse.move(image.x + right * scale, image.y + bottom * scale);
    await page.mouse.up();
  }

  beforeAll(async () => {
    folder = tempFolder('app-paint-layers');
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    const picture = path.join(folder, 'picture.png');
    fs.writeFileSync(picture, grayPng(240, 180));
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
    await page.keyboard.press('p');
    await page.keyboard.press('s');
    while ((await layers().count()) > 1) {
      await page.keyboard.press('ControlOrMeta+z');
    }
    await stacked([layerNames.base]);
  });

  test('lists what is drawn over the image, the last on top and the image at the bottom, in a panel as wide as that of the tools, and selects both ways', async () => {
    const left = await boxOf(page.locator('.paint-sidebar'));
    const right = await boxOf(panel());
    assert.ok(Math.abs(right.width - left.width) < 0.01);
    assert.ok(Math.abs(right.height - left.height) < 0.01);
    assert.strictEqual(await active(), 0);

    await drawRectangle(strings.paint.colorTips.lime, [40, 40, 120, 120]);
    await stacked([layerNames.rectangle, layerNames.base]);
    assert.strictEqual(await active(), 0);
    const image = await boxOf(canvas());
    const scale = image.width / 240;
    await page.keyboard.press('b');
    await page.mouse.click(image.x + 80 * scale, image.y + 80 * scale);
    await stacked([layerNames.rectangle, layerNames.fill, layerNames.base]);
    const last = await boxOf(layers().last());
    assert.ok(
      right.y + right.height - (last.y + last.height) < 12,
      'the image at the foot of the panel',
    );

    assert.strictEqual(await active(), 1);

    await layer(0).click();
    await waitFor(async () => (await active()) === 0, 'the rectangle active');
    assert.strictEqual(
      await page.locator('.paint-selection .paint-handle').count(),
      8,
    );
    await layer(2).click();
    await waitFor(async () => (await active()) === 2, 'the image active');
    assert.strictEqual(
      await page.locator('.paint-canvas-frame .paint-handle').count(),
      8,
    );
    await page.keyboard.press('s');
    await page.mouse.click(image.x + 40 * scale, image.y + 80 * scale);
    await waitFor(
      async () => (await active()) === 0,
      'the layer of the rectangle clicked in the image',
    );
  });

  test('puts a layer where its tile is dropped, a line showing where, never under the image, as one step to undo', async () => {
    await drawRectangle(strings.paint.colorTips.lime, [40, 40, 120, 120]);
    await drawRectangle(strings.paint.colorTips.blue, [40, 40, 180, 160]);
    await stacked([
      layerNames.rectangle,
      layerNames.rectangle,
      layerNames.base,
    ]);
    await turned(40, 80, blue);

    const from = await boxOf(layers().nth(1));
    const top = await boxOf(layers().nth(0));
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y + from.height / 2 - 8);
    assert.strictEqual(await panel().locator('[data-drop]').count(), 0);
    await page.mouse.move(top.x + 20, top.y + 2);
    await waitFor(
      async () => (await panel().locator('[data-drop]').count()) === 1,
      'the line where the tile would land',
    );
    assert.strictEqual(
      await layers().nth(0).getAttribute('data-drop'),
      'above',
    );
    await page.mouse.up();
    await turned(40, 80, lime);
    assert.strictEqual(await active(), 0);
    assert.strictEqual(await panel().locator('[data-drop]').count(), 0);

    await page.keyboard.press('ControlOrMeta+z');
    await turned(40, 80, blue);

    const base = await boxOf(layers().nth(2));
    await page.mouse.move(top.x + 20, top.y + top.height / 2);
    await page.mouse.down();
    await page.mouse.move(top.x + 20, top.y + top.height);
    await page.mouse.move(top.x + 20, base.y + base.height + 5);
    await page.mouse.up();
    await turned(40, 80, lime);
    assert.strictEqual((await names()).at(-1), layerNames.base);
    assert.strictEqual(await active(), 1);
  });

  test('deletes a layer by the cross shown on its tile while the pointer is over it, the image having none', async () => {
    await drawRectangle(strings.paint.colorTips.lime, [40, 40, 120, 120]);
    await turned(40, 80, lime);
    const cross = layers().nth(0).locator('.paint-layer-delete');
    const shown = () =>
      cross.evaluate((el) => Number(getComputedStyle(el).opacity));
    await page.mouse.move(5, 5);
    await waitFor(async () => (await shown()) === 0, 'the cross hidden');
    await layers().nth(0).hover();
    await waitFor(async () => (await shown()) === 1, 'the cross shown');
    assert.strictEqual(
      await layers().nth(1).locator('.paint-layer-delete').count(),
      0,
    );
    await cross.click();
    await stacked([layerNames.base]);
    await turned(40, 80, gray);
    await page.keyboard.press('ControlOrMeta+z');
    await stacked([layerNames.rectangle, layerNames.base]);
    await turned(40, 80, lime);
  });

  test('draws each layer in its tile, on a ground no color of the palette is lost on in either theme', async () => {
    await drawRectangle(strings.paint.colorTips.lime, [40, 40, 120, 120]);
    await stacked([layerNames.rectangle, layerNames.base]);
    await waitFor(
      async () => (await drawnIn(0, lime)) > 0.05,
      'the rectangle in its tile',
    );
    assert.ok((await drawnIn(1, gray)) > 0.3, 'the image in its tile');
    assert.strictEqual(await drawnIn(1, lime), 0);

    for (const colorScheme of ['dark', 'light'] as const) {
      await page.emulateMedia({ colorScheme });
      const nearest = await layers()
        .nth(0)
        .locator('.paint-layer-ground')
        .evaluate(
          (el, colors) => {
            const probe = document.createElement('canvas').getContext('2d');
            if (probe === null) {
              return 0;
            }
            probe.fillStyle = getComputedStyle(el).backgroundColor;
            probe.fillRect(0, 0, 1, 1);
            const ground = probe.getImageData(0, 0, 1, 1).data;
            return Math.min(
              ...colors.map((hex) =>
                Math.max(
                  ...[1, 3, 5].map((at, channel) =>
                    Math.abs(
                      Number.parseInt(hex.slice(at, at + 2), 16) -
                        ground[channel],
                    ),
                  ),
                ),
              ),
            );
          },
          paintPalette.map(({ hex }) => hex),
        );
      assert.ok(nearest >= 28, `${colorScheme}: ${String(nearest)}`);
    }
  });

  test('turns the ground of every tile with the theme on the screen, those squeezed by a scrollbar after they were drawn too, as a canvas with a ground of its own kept the one before', async () => {
    const image = await boxOf(canvas());
    await page.keyboard.press('p');
    for (let drawn = 0; drawn < 60; drawn += 1) {
      const overflows = await panel().evaluate(
        (el) => el.scrollHeight > el.clientHeight + 10,
      );
      if (overflows) {
        break;
      }
      const left = image.x + 10 + drawn * 2;
      await page.mouse.move(left, image.y + 10);
      await page.mouse.down();
      await page.mouse.move(left + 30, image.y + 60);
      await page.mouse.up();
    }
    const tileOf = (scheme: 'dark' | 'light') => {
      const ground = scheme === 'dark' ? [78, 78, 78] : [224, 224, 224];
      return waitFor(async () => {
        const shown = [...(await panel().screenshot())];
        const share = await page.evaluate(
          async ({ bytes, color }) => {
            const bitmap = await createImageBitmap(
              new Blob([new Uint8Array(bytes)]),
            );
            const probe = document.createElement('canvas');
            probe.width = bitmap.width;
            probe.height = bitmap.height;
            const ctx = probe.getContext('2d');
            ctx?.drawImage(bitmap, 0, 0);
            const across = Math.round(12 * window.devicePixelRatio);
            const column =
              ctx?.getImageData(across, 0, 1, probe.height).data ?? [];
            let found = 0;
            for (let at = 0; at < column.length; at += 4) {
              if (
                color.every((part, channel) => column[at + channel] === part)
              ) {
                found += 1;
              }
            }
            return found / probe.height;
          },
          { bytes: shown, color: ground },
        );
        return share > 0.7;
      }, `every tile on the ground of the ${scheme} theme`);
    };
    for (const scheme of ['dark', 'light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await tileOf(scheme);
    }
  });
});
