import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import {
  everyTab,
  kinds,
  page as everyToolPage,
  settingsFile,
  sharedEveryToolApp,
} from './everyToolAppFixtures';
import { writeSettings } from './settingsWritten';
import { settledLooks, showTab } from './tabReturns';
import { untilSettled } from './waits';

const problem = {
  notices: { error: { leastSeconds: 600, mostSeconds: 600 } },
  notASetting: 1,
};

const gap = 16;

async function placeOfNotice(page: Page) {
  await page.locator('.notice').first().waitFor({ state: 'attached' });
  return untilSettled(
    () =>
      page.evaluate(() => {
        const notice = document.querySelector('.notice');
        const row = document.querySelector('nav.tabs');
        if (notice === null || row === null) {
          return undefined;
        }
        const card = notice.getBoundingClientRect();
        const bars = [...document.querySelectorAll('.columns .column-title')]
          .map((bar) => bar.getBoundingClientRect())
          .filter((bar) => bar.height > 0);
        const onTop = [card.top + 3, card.bottom - 3].flatMap((y) =>
          [card.left + 3, card.right - 3].map((x) =>
            notice.contains(document.elementFromPoint(x, y)),
          ),
        );
        return {
          bars: bars.length,
          aboveBars:
            Math.min(innerHeight, ...bars.map((bar) => bar.top)) - card.bottom,
          belowTabs: card.top - row.getBoundingClientRect().bottom,
          fromLeft: card.left,
          fromRight: innerWidth - card.right,
          onTop,
        };
      }),
    'the notice to rest',
  );
}

async function assertInCorner(
  page: Page,
  what: string,
  hasBars: boolean,
): Promise<void> {
  const place = await placeOfNotice(page);
  const said = `${what}: ${JSON.stringify(place)}`;
  assert.ok(place, said);
  assert.strictEqual(place.bars > 0, hasBars, said);
  assert.ok(Math.abs(place.aboveBars - gap) <= 1, said);
  assert.ok(place.belowTabs >= 0 && place.fromLeft >= 0, said);
  assert.ok(place.fromRight >= 0 && place.fromRight < 100, said);
  assert.deepStrictEqual(place.onTop, [true, true, true, true], said);
}

suite('Notices over every tool', () => {
  sharedEveryToolApp();

  test(
    'shows a notice whole in the bottom right corner of the window, right above the bars of every tool, as it was laid out below the bars and so below the window once they moved under their views, where no one saw it',
    { timeout: everyTab },
    async () => {
      await writeSettings(everyToolPage, path.dirname(settingsFile), {
        text: { wordWrap: false },
        ...problem,
      });
      for (const [index, kind] of kinds.entries()) {
        await showTab(everyToolPage, index);
        await settledLooks(everyToolPage);
        await assertInCorner(everyToolPage, `${index} ${kind}`, true);
      }
    },
  );
});

suite('Notices of a window with no tab', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('notices-no-tab');
    fs.writeFileSync(
      path.join(folder, 'state.json'),
      JSON.stringify({ tabs: [] }),
    );
    fs.writeFileSync(
      path.join(folder, 'settings.user.json'),
      JSON.stringify(problem),
    );
    app = await launchApp(folder);
    page = await app.firstWindow();
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('shows a notice whole in the bottom right corner of the window, as the bar of the hidden probe of the cells was taken for one to keep clear of', async () => {
    await assertInCorner(page, 'no tab', false);
  });
});
