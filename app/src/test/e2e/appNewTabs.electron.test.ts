import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor, writeWhole } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { starredAfter } from './starredAfter';

const stamped = (extension: string) =>
  new RegExp(String.raw`^\d{4}-\d{2}-\d{2}--\d{2}-\d{2}-\d{2}\.${extension}$`);

suite('App new tabs of tools that start without a file', () => {
  let folder: string;
  let saveDir: string;
  let settingsFile: string;
  let app: ElectronApplication | undefined;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('app-new-tabs');
    const profile = path.join(folder, 'profile');
    saveDir = path.join(folder, 'saves');
    const notes = path.join(folder, 'notes.txt');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(notes, 'notes\n');
    settingsFile = path.join(profile, 'settings.user.json');
    fs.writeFileSync(settingsFile, JSON.stringify({ saveFolder: saveDir }));
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'viewer', root: notes }],
        activeTab: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await page.locator('.tabs [role="tab"]').first().waitFor();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  function activeName(): Promise<string | null> {
    return page.locator('.tabs .tab.active .tab-name').textContent();
  }

  async function newTabOf(tool: string): Promise<void> {
    await page.locator('.tabs .tab-add').click();
    await page.locator('.context-menu .menu-item', { hasText: tool }).click();
  }

  async function closeActive(): Promise<void> {
    const tabs = page.locator('.tabs [role="tab"]');
    const before = await tabs.count();
    const active = page.locator('.tabs .tab.active');
    await active.hover();
    await active.locator('.tab-close').click();
    const dialog = page.getByRole('dialog');
    await dialog.waitFor();
    await dialog
      .getByRole('button', { name: strings.confirm.dontSave, exact: true })
      .click();
    await waitFor(
      async () => (await tabs.count()) < before,
      'the new tab closed once its saving was declined',
    );
  }

  async function unsavedMarks(): Promise<number> {
    return (
      (await page.locator('.tabs .tab.active .tab-unsaved').count()) +
      (await page.locator('.path-row .editor-mark.unsaved').count())
    );
  }

  async function starredAlike(): Promise<void> {
    await waitFor(async () => (await unsavedMarks()) === 2, 'two stars');
    const pathRow = page.locator('.path-row.editor-path').first();
    await starredAfter(page.locator('.tabs .tab.active'), {
      name: '.tab-name',
      star: '.tab-unsaved',
    });
    await starredAfter(pathRow, { name: '.path-title', star: '.editor-mark' });
    const colorOf = (locator: typeof pathRow) =>
      locator.evaluate((element) => getComputedStyle(element).color);
    assert.strictEqual(
      await colorOf(page.locator('.tabs .tab.active .tab-unsaved')),
      await colorOf(pathRow.locator('.editor-mark.unsaved')),
    );
  }

  test('offers the tools that start without a file in the + menu in the order of the Shortcuts window, and opens Editor and Canvas tabs on files named by the date and time in saveFolder, marked unsaved in the tab and the path row until saved, asking before closing them', async () => {
    await page.locator('.tabs .tab-add').click();
    const items = page.locator('.context-menu .menu-item');
    await items.first().waitFor();
    assert.deepStrictEqual(
      (await items.allTextContents()).map((label) => label.trim()),
      [
        strings.tools.terminal,
        strings.tools.commander,
        strings.tools.git,
        strings.tools.editor,
        strings.tools.canvas,
        strings.tools.http,
        strings.tools.paint,
        strings.tools.settings,
      ],
    );
    await page.keyboard.press('Escape');

    await newTabOf(strings.tools.editor);
    await page.locator('.tabs .tab.active .tool-icon.tool-editor').waitFor();
    assert.match((await activeName()) ?? '', stamped('txt'));
    assert.ok(fs.statSync(saveDir).isDirectory());
    assert.deepStrictEqual(fs.readdirSync(saveDir), []);
    await starredAlike();
    await closeActive();

    await newTabOf(strings.tools.canvas);
    await page.locator('.tabs .tab.active .tool-icon.tool-canvas').waitFor();
    assert.match((await activeName()) ?? '', stamped('canvas'));
    assert.deepStrictEqual(fs.readdirSync(saveDir), []);
    await starredAlike();
    await closeActive();
  });

  test('opens a Paint tab on a blank image that fills the view to the pixel at 100%, its handles around it and nothing to scroll, named by the date and time, and saves it into saveFolder on Ctrl+S though nothing is drawn on it', async () => {
    await newTabOf(strings.tools.paint);
    await page.locator('.paint-canvas').waitFor();
    assert.match((await activeName()) ?? '', stamped('png'));
    await starredAlike();

    const laidOut = () =>
      page.evaluate(() => {
        const ratio = window.devicePixelRatio;
        const view = document.querySelector('.paint-columns .viewer-preview');
        const canvas = document.querySelector<HTMLCanvasElement>(
          '.paint-columns .paint-canvas',
        );
        if (view === null || canvas === null) {
          throw new Error('no Paint view');
        }
        const around = view.getBoundingClientRect();
        const drawn = canvas.getBoundingClientRect();
        return {
          image: [canvas.width, canvas.height],
          drawn: [drawn.width * ratio, drawn.height * ratio],
          room: [
            drawn.left - around.left,
            drawn.top - around.top,
            around.right - drawn.right,
            around.bottom - drawn.bottom,
          ].map((css) => css * ratio),
          expected: 12 * ratio,
          scrolls: [
            view.scrollWidth - view.clientWidth,
            view.scrollHeight - view.clientHeight,
          ],
        };
      });
    const fills = async (when: string) => {
      const { image, drawn, room, expected, scrolls } = await laidOut();
      const said = `${when}: ${JSON.stringify({ image, drawn, room, expected })}`;
      for (const [at, pixels] of image.entries()) {
        assert.ok(Math.abs(drawn[at] - pixels) < 0.05, said);
      }
      for (const side of room) {
        assert.ok(Math.abs(side - expected) < 0.05, said);
      }
      assert.deepStrictEqual(scrolls, [0, 0], said);
      assert.strictEqual(
        await page.locator('.paint-columns .zoom-percent').textContent(),
        '100%',
      );
      return image;
    };
    const image = await fills('fitted');
    const realSize = page.locator(
      `.paint-columns button[data-tip="${strings.viewer.realSize}"]`,
    );
    await realSize.click();
    try {
      await page.locator('.paint-columns .viewer-image.real-size').waitFor();
      await fills('at its real size');
    } finally {
      await realSize.click();
    }

    await page.keyboard.press('ControlOrMeta+S');
    let saved = '';
    await waitFor(() => {
      saved =
        fs.readdirSync(saveDir).find((name) => name.endsWith('.png')) ?? '';
      return stamped('png').test(saved);
    }, 'the blank image saved into saveFolder');
    const header = fs.readFileSync(path.join(saveDir, saved));
    assert.deepStrictEqual(
      [header.readUInt32BE(16), header.readUInt32BE(20)],
      image,
    );
  });

  test('opens a Paint tab on the ground of the theme the app is in, dark in the dark one and white in the light one', async () => {
    for (const [theme, ground] of [
      ['dark', [17, 17, 17, 255]],
      ['light', [255, 255, 255, 255]],
    ] as const) {
      const reloaded = page.waitForEvent('domcontentloaded');
      await writeWhole(
        settingsFile,
        JSON.stringify({ saveFolder: saveDir, theme }),
      );
      await reloaded;
      await page.locator('.tabs .tab-add').waitFor();
      await newTabOf(strings.tools.paint);
      const corners = () =>
        page
          .locator('.paint-columns .paint-canvas')
          .evaluate((canvas: HTMLCanvasElement) => {
            const ctx = canvas.getContext('2d');
            return [
              [0, 0],
              [canvas.width - 1, canvas.height - 1],
            ].map(([x, y]) => [...(ctx?.getImageData(x, y, 1, 1).data ?? [])]);
          })
          .catch(() => []);
      await waitFor(
        async () =>
          JSON.stringify(await corners()) === JSON.stringify([ground, ground]),
        `a blank image in the ground of the ${theme} theme`,
      );
      await closeActive();
    }
  });
});
