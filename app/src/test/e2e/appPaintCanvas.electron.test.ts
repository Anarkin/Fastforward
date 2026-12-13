import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { grayPng } from './images';
import { blue, gray, lime, paintStage } from './paintStage';

suite('App Paint canvas resizing and filling', () => {
  let folder: string;
  let saveDir: string;
  let app: ElectronApplication | undefined;
  let page: Page;

  const {
    canvas,
    tool,
    handlesOf,
    boxOf,
    sizeOf,
    pixelAt,
    shownScale,
    clickPixel,
  } = paintStage(() => page);
  const handle = (name: string, frame: 'canvas' | 'object' = 'canvas') =>
    handlesOf(frame).and(page.locator(`[data-handle="${name}"]`));

  const end = () =>
    canvas().evaluate((el) => {
      const { right, bottom } = el.getBoundingClientRect();
      return { right, bottom };
    });

  const ground = () =>
    page
      .locator('.paint-columns .viewer-preview')
      .evaluate((el) => [
        ...(getComputedStyle(el).backgroundColor.match(/\d+/g) ?? []).map(
          Number,
        ),
        255,
      ]);

  const shownSize = (width: number, height: number) =>
    waitFor(
      async () =>
        (
          await page
            .locator('.paint-columns .column-status .chip')
            .allTextContents()
        ).includes(strings.common.dimensions(width, height)),
      `the status line at ${width} × ${height}`,
    );

  const staysAt = async (
    { right, bottom }: { readonly right: number; readonly bottom: number },
    width: number,
  ) => {
    await waitFor(
      async () => (await sizeOf())[0] === width,
      `the canvas ${width} wide`,
    );
    const now = await end();
    assert.ok(
      Math.abs(now.right - right) < 2 && Math.abs(now.bottom - bottom) < 2,
      JSON.stringify({ now, right, bottom }),
    );
  };

  async function handlesStandOutside(
    around: {
      readonly x: number;
      readonly y: number;
      readonly width: number;
      readonly height: number;
    },
    frame: 'canvas' | 'object',
  ): Promise<void> {
    for (const name of ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']) {
      const box = await boxOf(handle(name, frame));
      const apart =
        box.x + box.width < around.x ||
        box.x > around.x + around.width ||
        box.y + box.height < around.y ||
        box.y > around.y + around.height;
      assert.ok(apart, `${name} stands outside of the ${frame}`);
    }
  }

  async function dragHandle(
    name: string,
    right: number,
    down: number,
    during: () => Promise<void> = () => Promise.resolve(),
    frame: 'canvas' | 'object' = 'canvas',
  ): Promise<void> {
    const scale = await shownScale();
    const box = await boxOf(handle(name, frame));
    const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    try {
      await page.mouse.move(from.x + 1, from.y + 1);
      await page.mouse.move(from.x + right * scale, from.y + down * scale);
      await during();
    } finally {
      await page.mouse.up();
    }
  }

  beforeAll(async () => {
    folder = tempFolder('app-paint-canvas');
    const profile = path.join(folder, 'profile');
    saveDir = path.join(folder, 'saves');
    fs.mkdirSync(profile, { recursive: true });
    fs.mkdirSync(saveDir, { recursive: true });
    const picture = path.join(folder, 'picture.png');
    fs.writeFileSync(picture, grayPng(240, 180));
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify({ saveFolder: saveDir }),
    );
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
    for (let step = 0; step < 20; step += 1) {
      await page.keyboard.press('ControlOrMeta+z');
    }
    await waitFor(
      async () => (await sizeOf()).join() === '240,180',
      'the picture as it was opened',
    );
  });

  test('draws the handles that resize the canvas outside of it while nothing is selected, shows the new size as one is dragged, and extends or cuts the area without stretching the picture', async () => {
    await handlesStandOutside(await boxOf(canvas()), 'canvas');

    await dragHandle('se', 40, 20, async () => {
      await shownSize(280, 200);
      assert.deepStrictEqual(await sizeOf(), [240, 180]);
    });
    await waitFor(
      async () => (await sizeOf()).join() === '280,200',
      'the canvas extended to the bottom right',
    );
    const around = await ground();
    assert.deepStrictEqual(await pixelAt(239, 179), gray);
    assert.deepStrictEqual(await pixelAt(240, 179), around);
    assert.deepStrictEqual(await pixelAt(279, 199), around);

    await dragHandle('w', -30, 0);
    await waitFor(
      async () => (await sizeOf()).join() === '310,200',
      'the canvas extended to the left',
    );
    assert.deepStrictEqual(await pixelAt(29, 0), around);
    assert.deepStrictEqual(await pixelAt(30, 0), gray);
    assert.deepStrictEqual(await pixelAt(269, 179), gray);
    assert.deepStrictEqual(await pixelAt(270, 179), around);

    await dragHandle('n', 0, 50);
    await waitFor(
      async () => (await sizeOf()).join() === '310,150',
      'the canvas cut at the top',
    );
    assert.deepStrictEqual(await pixelAt(30, 129), gray);
    assert.deepStrictEqual(await pixelAt(30, 130), around);

    await page.keyboard.press('ControlOrMeta+Shift+S');
    let saved = '';
    await waitFor(() => {
      saved = fs.readdirSync(saveDir)[0] ?? '';
      return saved.endsWith('.png');
    }, 'the resized picture saved');
    const header = fs.readFileSync(path.join(saveDir, saved));
    assert.deepStrictEqual(
      [header.readUInt32BE(16), header.readUInt32BE(20)],
      [310, 150],
    );
    await waitFor(
      async () => (await page.locator('.editor-mark.unsaved').count()) === 0,
      'the saved picture no longer marked unsaved',
    );

    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(
      async () => (await sizeOf()).join() === '280,200',
      'two resizes undone',
    );
    await page.keyboard.press('ControlOrMeta+y');
    await waitFor(
      async () => (await sizeOf()).join() === '310,200',
      'one resize made again',
    );
  });

  test('keeps the picture where it is on the screen as the canvas is extended to the left or the top of a view it overflows, and back as that is undone', async () => {
    const view = page.locator('.paint-columns .viewer-preview');
    try {
      for (let step = 0; step < 8; step += 1) {
        await page.keyboard.press('ControlOrMeta+Equal');
      }
      await waitFor(
        () =>
          view.evaluate(
            (el) =>
              el.scrollWidth > el.clientWidth + 100 &&
              el.scrollHeight > el.clientHeight + 100,
          ),
        'the picture larger than the view',
      );
      await view.evaluate((el) => el.scrollTo(0, 0));
      const before = await end();
      await dragHandle('nw', -2, -2);
      await staysAt(before, 242);
      await page.keyboard.press('ControlOrMeta+z');
      await staysAt(before, 240);
    } finally {
      await page.keyboard.press('ControlOrMeta+0');
    }
  });

  test('draws the handles of a selected object outside of its whole stroke, as those of the canvas, and resizes it by them', async () => {
    const scale = await shownScale();
    const image = await boxOf(canvas());
    await page.keyboard.press('r');
    await page
      .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
      .click();
    await tool('12px').click();
    await page.mouse.move(image.x + 60 * scale, image.y + 50 * scale);
    await page.mouse.down();
    await page.mouse.move(image.x + 140 * scale, image.y + 110 * scale);
    await page.mouse.up();
    await handlesOf('object').first().waitFor();
    await handlesStandOutside(
      {
        x: image.x + 54 * scale,
        y: image.y + 44 * scale,
        width: 92 * scale,
        height: 72 * scale,
      },
      'object',
    );
    assert.deepStrictEqual(await pixelAt(54, 80), blue);
    assert.deepStrictEqual(await pixelAt(145, 80), blue);

    await dragHandle('e', 30, 0, undefined, 'object');
    await waitFor(
      async () => (await pixelAt(175, 80)).join() === blue.join(),
      'the right side moved',
    );
    assert.deepStrictEqual(await pixelAt(140, 80), gray);
    assert.deepStrictEqual(await pixelAt(54, 80), blue);
    assert.deepStrictEqual(await sizeOf(), [240, 180]);

    await dragHandle('nw', -20, -10, undefined, 'object');
    await waitFor(
      async () => (await pixelAt(34, 34)).join() === blue.join(),
      'the top left moved',
    );
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(
      async () => (await pixelAt(34, 34)).join() === gray.join(),
      'a resize undone',
    );
    assert.deepStrictEqual(await pixelAt(175, 80), blue);
  });

  test('lays the frame of a selected object on whole pixels of the screen right around the pixels drawn, its stroke of an odd width included, at every zoom', async () => {
    const scale = await shownScale();
    const image = await boxOf(canvas());
    await page.keyboard.press('r');
    await page
      .locator(`button[data-tip="${strings.paint.colorTips.lime}"]`)
      .click();
    await tool('3px').click();
    await page.mouse.move(image.x + 60 * scale, image.y + 50 * scale);
    await page.mouse.down();
    await page.mouse.move(image.x + 140 * scale, image.y + 110 * scale);
    await page.mouse.up();
    await handlesOf('object').first().waitFor();
    assert.deepStrictEqual(await pixelAt(58, 80), gray);
    assert.deepStrictEqual(await pixelAt(59, 80), lime);
    assert.deepStrictEqual(await pixelAt(141, 80), lime);
    assert.deepStrictEqual(await pixelAt(142, 80), gray);
    assert.deepStrictEqual(await pixelAt(100, 49), lime);
    assert.deepStrictEqual(await pixelAt(100, 111), lime);
    assert.deepStrictEqual(await pixelAt(100, 112), gray);

    const edges = () =>
      page.evaluate(() => {
        const ratio = window.devicePixelRatio;
        const of = (selector: string) => {
          const rect = document
            .querySelector(selector)
            ?.getBoundingClientRect();
          return rect === undefined
            ? []
            : [rect.left, rect.top, rect.right, rect.bottom].map(
                (edge) => edge * ratio,
              );
        };
        return { canvas: of('.paint-canvas'), frame: of('.paint-selection') };
      });
    const percent = () =>
      page.locator('.paint-columns .zoom-percent').textContent();
    try {
      for (const key of [
        'Minus',
        'Minus',
        'Minus',
        'Minus',
        '0',
        'Equal',
        'Equal',
        'Equal',
      ]) {
        const before = await percent();
        await page.keyboard.press(`ControlOrMeta+${key}`);
        await waitFor(
          async () => (await percent()) !== before,
          `another zoom than ${String(before)}`,
        );
        const at = String(await percent());
        const { canvas: drawn, frame } = await edges();
        const [left, top, right, bottom] = drawn;
        const across = (right - left) / 240;
        const down = (bottom - top) / 180;
        const expected = [
          left + Math.round(59 * across),
          top + Math.round(49 * down),
          left + Math.round(142 * across),
          top + Math.round(112 * down),
        ];
        for (const edge of [...drawn, ...frame]) {
          assert.ok(
            Math.abs(edge - Math.round(edge)) < 0.05,
            `${at}: ${JSON.stringify({ drawn, frame })} on whole pixels`,
          );
        }
        assert.deepStrictEqual(
          frame.map(Math.round),
          expected.map(Math.round),
          at,
        );
      }
    } finally {
      await page.keyboard.press('ControlOrMeta+0');
    }
  });

  test('keeps a dashed border around the picture whatever is selected, gray and without handles while an object is, as a picture of the color around it showed no edge', async () => {
    const border = async () => {
      const frame = page.locator('.paint-canvas-frame');
      const image = await boxOf(canvas());
      const around = await boxOf(frame);
      for (const side of ['x', 'y', 'width', 'height'] as const) {
        assert.ok(Math.abs(around[side] - image[side]) < 0.1, side);
      }
      const look = await frame.evaluate((el) => {
        const { outlineStyle, outlineColor } = getComputedStyle(el);
        const colorOf = (name: string) => {
          const probe = document.createElement('span');
          probe.style.color = `var(${name})`;
          el.append(probe);
          const { color } = getComputedStyle(probe);
          probe.remove();
          return color;
        };
        return {
          outlineStyle,
          gray: outlineColor === colorOf('--muted-foreground'),
          blue: outlineColor === colorOf('--color-focus'),
        };
      });
      return { ...look, handles: await handlesOf('canvas').count() };
    };
    const active = {
      outlineStyle: 'dashed',
      gray: false,
      blue: true,
      handles: 8,
    };
    assert.deepStrictEqual(await border(), active);

    const scale = await shownScale();
    const image = await boxOf(canvas());
    await page.keyboard.press('r');
    await page.mouse.move(image.x + 60 * scale, image.y + 50 * scale);
    await page.mouse.down();
    await page.mouse.move(image.x + 140 * scale, image.y + 110 * scale);
    await page.mouse.up();
    await handlesOf('object').first().waitFor();
    assert.deepStrictEqual(await border(), {
      outlineStyle: 'dashed',
      gray: true,
      blue: false,
      handles: 0,
    });

    await page.keyboard.press('Escape');
    await handlesOf('canvas').first().waitFor();
    assert.deepStrictEqual(await border(), active);
  });

  test('points with a cross in every tool, and fills what is joined to the pixel clicked in the color chosen, leaving the rest', async () => {
    const stage = page.locator('.paint-stage');
    const image = await boxOf(canvas());
    for (const name of Object.values(strings.paint.tools)) {
      await tool(name).click();
      await page.mouse.move(
        image.x + image.width / 2,
        image.y + image.height / 2,
      );
      await waitFor(
        async () =>
          (await stage.evaluate((el) => getComputedStyle(el).cursor)) ===
          'crosshair',
        `a cross in ${name}`,
      );
    }

    const scale = await shownScale();
    await page.keyboard.press('r');
    await page
      .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
      .click();
    await tool('2px').click();
    await page.mouse.move(image.x + 20 * scale, image.y + 20 * scale);
    await page.mouse.down();
    await page.mouse.move(image.x + 80 * scale, image.y + 60 * scale);
    await page.mouse.up();
    await handlesOf('object').first().waitFor();
    assert.strictEqual(await handlesOf('canvas').count(), 0);

    await page.keyboard.press('b');
    await page
      .locator(`button[data-tip="${strings.paint.colorTips.lime}"]`)
      .click();
    assert.strictEqual(await page.locator('.paint-options').count(), 0);
    await clickPixel(50, 40);
    await waitFor(
      async () => (await pixelAt(50, 40)).join() === lime.join(),
      'the inside of the rectangle filled',
    );
    assert.deepStrictEqual(await pixelAt(30, 30), lime);
    assert.deepStrictEqual(await pixelAt(20, 40), blue);
    assert.deepStrictEqual(await pixelAt(10, 40), gray);
    assert.strictEqual(await page.locator('.paint-selection').count(), 1);
    assert.strictEqual(await handlesOf('object').count(), 0);
    await page.keyboard.press('Escape');
    await handlesOf('canvas').first().waitFor();

    await dragHandle('nw', -10, -10);
    await waitFor(
      async () => (await sizeOf()).join() === '250,190',
      'the canvas extended around the fill',
    );
    assert.deepStrictEqual(await pixelAt(60, 50), lime);
    assert.deepStrictEqual(await pixelAt(20, 50), gray);

    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(
      async () => (await pixelAt(50, 40)).join() === gray.join(),
      'the fill undone',
    );
    assert.deepStrictEqual(await pixelAt(20, 40), blue);
  });

  test('ends a resize whose handles go away under the pointer: that of an object is kept as a step to undo, and that of the canvas dropped, its frame and size back as they are', async () => {
    const scale = await shownScale();
    const image = await boxOf(canvas());
    const rectangle = async (left: number, right: number) => {
      await page.keyboard.press('r');
      await page
        .locator(`button[data-tip="${strings.paint.colorTips.blue}"]`)
        .click();
      await tool('2px').click();
      await page.mouse.move(image.x + left * scale, image.y + 40 * scale);
      await page.mouse.down();
      await page.mouse.move(image.x + right * scale, image.y + 90 * scale);
      await page.mouse.up();
      await handlesOf('object').first().waitFor();
    };
    const layers = page.locator('.paint-layer');
    await rectangle(40, 80);
    const grip = await boxOf(handle('e', 'object'));
    await page.mouse.move(grip.x + 5, grip.y + 5);
    await page.mouse.down();
    await page.mouse.move(grip.x + 5 + 30 * scale, grip.y + 5);
    await page.keyboard.press('t');
    await page.mouse.move(grip.x + 5 + 31 * scale, grip.y + 5);
    await page.mouse.up();
    await waitFor(
      async () => (await pixelAt(110, 60)).join() === blue.join(),
      'the rectangle as wide as it was dragged',
    );
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(
      async () => (await pixelAt(80, 60)).join() === blue.join(),
      'the resize undone apart',
    );
    assert.deepStrictEqual(await pixelAt(110, 60), gray);
    assert.strictEqual(await layers.count(), 2);

    await rectangle(120, 160);
    await page.keyboard.press('p');
    await page.keyboard.press('s');
    await handlesOf('canvas').first().waitFor();
    const corner = await boxOf(handle('se'));
    await page.mouse.move(corner.x + 5, corner.y + 5);
    await page.mouse.down();
    await page.mouse.move(corner.x + 5 + 40 * scale, corner.y + 5);
    await shownSize(280, 180);
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(
      async () => (await handlesOf('canvas').count()) === 0,
      'the rectangle left selected by the undo',
    );
    await page.mouse.move(corner.x + 5 + 41 * scale, corner.y + 5);
    await page.mouse.up();
    await shownSize(240, 180);
    assert.deepStrictEqual(await sizeOf(), [240, 180]);
    const frame = await boxOf(page.locator('.paint-canvas-frame'));
    assert.ok(Math.abs(frame.width - image.width) < 1);

    await page.keyboard.press('p');
    await page.keyboard.press('s');
    while ((await layers.count()) > 1) {
      await page.keyboard.press('ControlOrMeta+z');
    }
    await dragHandle('w', -40, 0);
    await shownSize(280, 180);
    const side = await boxOf(handle('w'));
    await page.mouse.move(side.x + 5, side.y + 5);
    await page.mouse.down();
    await page.mouse.move(side.x + 5 - 10 * scale, side.y + 5);
    await page.keyboard.press('ControlOrMeta+z');
    await waitFor(
      async () => (await sizeOf()).join() === '240,180',
      'the canvas as before the resize undone while another is dragged',
    );
    await page.mouse.up();
    await shownSize(240, 180);
    assert.deepStrictEqual(await sizeOf(), [240, 180]);
  });

  test('keeps the edge of the canvas under the pointer though the view is zoomed while it is dragged', async () => {
    const corner = await boxOf(handle('e'));
    const from = { x: corner.x + 5, y: corner.y + 5 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    try {
      await page.mouse.move(from.x - 20, from.y);
      await page.keyboard.press('ControlOrMeta+Equal');
      await waitFor(
        async () =>
          (await page.locator('.paint-columns .zoom-percent').textContent()) ===
          '200%',
        'the view zoomed',
      );
      const to = from.x - 60;
      await page.mouse.move(to, from.y);
      await waitFor(async () => {
        const frame = await boxOf(page.locator('.paint-canvas-frame'));
        const apart = to - (frame.x + frame.width);
        return apart > 0 && apart < 24;
      }, 'the edge dragged beside the pointer');
    } finally {
      await page.mouse.up();
      await page.keyboard.press('ControlOrMeta+0');
    }
  });
});
