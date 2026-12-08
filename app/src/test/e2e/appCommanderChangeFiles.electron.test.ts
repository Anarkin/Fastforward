import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { sampleJpeg, sampleQuickTimeVideo } from '../helpers/mediaFiles';
import {
  openFolder,
  opened,
  page,
  sharedCommanderApp,
  sortedRows,
} from './commanderAppFixtures';

suite('App commander Change Files', () => {
  sharedCommanderApp();

  test('opens Change Files on Ctrl+M, writes media dates with ExifTool, renames by unified photo+video media date, undoes, and returns to panes on Escape', async () => {
    const root = path.join(opened, 'change-files-e2e');
    fs.mkdirSync(root, { recursive: true });
    const jpg = path.join(root, 'wa-photo.jpg');
    const mp4 = path.join(root, 'wa-video.mp4');
    fs.writeFileSync(jpg, sampleJpeg());
    fs.writeFileSync(mp4, sampleQuickTimeVideo('isom'));

    const view = page.locator('.change-popup');
    try {
      await openFolder('change-files-e2e', root);
      await page.keyboard.press('ControlOrMeta+a');
      await page.keyboard.press('Control+m');
      await view.waitFor();

      await view
        .locator('[role="tab"]', {
          hasText: strings.commander.changeTabs.dates,
        })
        .click();
      await view.locator('.change-date-input').fill('2026-10-23');
      await view.locator('.change-time-input').fill('07:02:45');
      await view.locator('button[type="submit"]').click();

      await waitFor(
        async () =>
          (
            await view.locator('.change-cell-meta').first().textContent()
          )?.includes('2026-10-23') === true,
        'written EXIF date shown in Change Files list',
      );

      await view
        .locator('[role="tab"]', {
          hasText: strings.commander.changeTabs.rename,
        })
        .click();
      await view
        .locator('.change-template-input')
        .fill('[media.date]--[media.time][.ext]');
      await view.locator('button[type="submit"]').click();

      await waitFor(
        () =>
          fs.existsSync(path.join(root, '2026-10-23--07-02-45.jpg')) &&
          fs.existsSync(path.join(root, '2026-10-23--07-02-46.mp4')),
        'both photo and video renamed by their unified written media dates',
      );

      await view
        .locator('button', { hasText: strings.commander.changeUndo })
        .click();
      await waitFor(
        () => fs.existsSync(jpg) && fs.existsSync(mp4),
        'undo restored original filenames',
      );

      await page.keyboard.press('Escape');
      await view.waitFor({ state: 'detached' });
      await waitFor(
        async () => (await sortedRows()) === '..,wa-photo.jpg,wa-video.mp4',
        'returned to commander pane listing',
      );
    } finally {
      if (await view.isVisible()) {
        await page.keyboard.press('Escape');
        await view.waitFor({ state: 'detached' }).catch(() => undefined);
      }
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
