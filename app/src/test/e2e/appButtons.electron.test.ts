import { untilDiffLine } from './diffSeen';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { closeOrKill, launchApp } from './appLaunch';
import { waitFor } from '../helpers/fixtures';
import { tempRepository } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { commitRow } from './commitRows';
import { clickLine } from './commanderRows';

interface ButtonLayout {
  readonly gaps: readonly number[];
  readonly widths: readonly number[];
  readonly zoomWidths: readonly number[];
}

const buttonsOf = (page: Page): Promise<ButtonLayout> =>
  page.evaluate(() => {
    const gaps: number[] = [];
    const widths: number[] = [];
    const zoomWidths: number[] = [];
    for (const title of document.querySelectorAll('.column-title')) {
      const buttons = [...title.querySelectorAll('.nav-button')]
        .map((button) => ({
          round: !button.matches('.labelled, .arrowed, .worded, .chip'),
          zoom: button.closest('.zoom-control') !== null,
          box: button.getBoundingClientRect(),
          group: button.closest('.column-start, .column-actions'),
        }))
        .filter(({ box }) => box.width > 0 && box.height > 0)
        .toSorted((one, other) => one.box.left - other.box.left);
      buttons.forEach(({ round, zoom, box, group }, at) => {
        if (round) {
          (zoom ? zoomWidths : widths).push(box.width * devicePixelRatio);
        }
        const next = buttons[at + 1];
        if (
          next !== undefined &&
          next.group === group &&
          !(zoom && next.zoom)
        ) {
          gaps.push((next.box.left - box.right) * devicePixelRatio);
        }
      });
    }
    return { gaps, widths, zoomWidths };
  });

const whole = (values: readonly number[]) =>
  values.every((value) => Math.abs(value - Math.round(value)) < 0.02);

const distinct = (values: readonly number[]) =>
  [...new Set(values.map((value) => Math.round(value)))].toSorted(
    (one, other) => one - other,
  );

suite('App buttons', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('app-buttons');
    const repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('first', { 'a.txt': 'one\n' });
    await repository.commit('second', { 'a.txt': 'two\n' });
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'git', root: repository.root },
          { id: '2', tool: 'commander', root: repository.root },
        ],
        activeTab: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await commitRow(page, 'second').waitFor();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  test('spaces the buttons of every header alike at 125%, each gap and any button of an icon a whole number of screen pixels, every button of an icon but the arrows of a zoom as wide as the others and the arrows of every zoom alike, as Chromium drew a gap of 2.5 pixels as 2 or 3 and a button of 32.5 as 32 or 33', async () => {
    const display = await page.evaluate(() => devicePixelRatio);
    await app.evaluate(
      ({ BrowserWindow }, zoom) =>
        BrowserWindow.getAllWindows()
          .toSorted((a, b) => a.id - b.id)[0]
          ?.webContents.setZoomFactor(zoom),
      1.25 / display,
    );
    await waitFor(
      () =>
        page.evaluate(
          () =>
            devicePixelRatio === 1.25 &&
            getComputedStyle(document.documentElement)
              .getPropertyValue('--device-pixel')
              .trim() === '0.8px',
        ),
      'the window zoomed to 125%',
    );
    await commitRow(page, 'second').click();
    await untilDiffLine(page, () => true, 'a line of the diff');
    const git = await buttonsOf(page);
    await page.locator('.tabs .tab:has(.tool-commander)').click();
    const right = page.locator('.commander-pane').nth(1);
    await clickLine(page, right, /^a\s*txt/);
    await page.keyboard.press('F3');
    await page.locator('.viewer').waitFor();
    const viewer = await buttonsOf(page);
    const all = [git, viewer];
    const gaps = all.flatMap((layout) => layout.gaps);
    const widths = all.flatMap((layout) => layout.widths);
    const zoomWidths = all.flatMap((layout) => layout.zoomWidths);

    assert.ok(git.gaps.length > 7, String(git.gaps.length));
    assert.ok(viewer.gaps.length > 4);
    assert.ok(whole(gaps), gaps.join());
    assert.strictEqual(
      distinct(gaps).filter((gap) => gap < 10).length,
      1,
      JSON.stringify({
        git: git.gaps,
        viewer: viewer.gaps,
      }),
    );
    assert.ok(whole(widths), widths.join());
    assert.ok(distinct(widths).length <= 1, widths.join());
    assert.ok(distinct(zoomWidths).length <= 1, zoomWidths.join());
  });
});
