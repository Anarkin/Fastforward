import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import {
  opened,
  page,
  right,
  select,
  sortedRows,
  statusShown,
  openFolder,
  sharedCommanderApp,
} from './commanderAppFixtures';

suite('App commander', () => {
  sharedCommanderApp();

  test('searches files and folders on Alt+F7 by name and by text, shows matches in the active side, returns to the search folder on Backspace, and prefills Viewer Find on F3 with F3 stepping to the next match', async () => {
    const root = path.join(opened, 'searching');
    fs.mkdirSync(path.join(root, 'nested'), { recursive: true });
    fs.writeFileSync(path.join(root, 'notes.txt'), 'plain notes\n');
    fs.writeFileSync(
      path.join(root, 'nested', 'target.txt'),
      'first needle here\nsecond line\nthird needle here\n',
    );
    fs.writeFileSync(path.join(root, 'nested', 'other.md'), 'nothing here\n');
    const popup = page.locator('.search-popup');
    const nameInput = popup.locator('.search-box-input').nth(0);
    const textInput = popup.locator('.search-box-input').nth(1);
    const textToggle = popup
      .locator('label', { hasText: strings.commander.searchContents })
      .locator('input[type="checkbox"]');
    try {
      await openFolder('searching', root);

      await page.keyboard.press('Alt+F7');
      await popup.waitFor();
      await nameInput.fill('target');
      await page.keyboard.press('Enter');
      await popup.waitFor({ state: 'detached' });

      await waitFor(
        async () => (await sortedRows()) === '..,target.txt',
        'the file matching by name',
      );
      assert.match(
        (await right().locator('.path-title').textContent()) ?? '',
        new RegExp(`${strings.commander.searchTag}$`),
      );
      await select('target');
      await waitFor(
        async () =>
          (await statusShown()) === path.join(root, 'nested', 'target.txt'),
        'the full path of the found file in the status',
      );

      await page.keyboard.press('Backspace');
      await waitFor(
        async () => (await sortedRows()) === '..,nested,notes.txt',
        'returning to the search root folder',
      );

      await page.keyboard.press('Alt+F7');
      await popup.waitFor();
      assert.strictEqual(await nameInput.inputValue(), 'target');
      await nameInput.fill('');
      assert.strictEqual(await textInput.isDisabled(), true);
      await textToggle.click();
      assert.strictEqual(await textInput.isDisabled(), false);
      await textInput.fill('needle');
      await page.keyboard.press('Enter');
      await popup.waitFor({ state: 'detached' });

      await waitFor(
        async () => (await sortedRows()) === '..,target.txt',
        'the file matching by text content',
      );

      await select('target');
      await page.keyboard.press('F3');
      const viewer = page.locator('.viewer');
      await viewer.waitFor();
      await waitFor(
        async () => (await viewer.locator('.search-box-input').count()) === 0,
        'viewer find stays closed until asked',
      );

      await page.keyboard.press('F3');
      const viewerFind = viewer.locator('.search-box-input');
      await viewerFind.waitFor();
      assert.strictEqual(await viewerFind.inputValue(), 'needle');
      await waitFor(
        async () =>
          (await viewer.locator('.search-count').textContent()) === '1 of 2',
        'first match selected on F3',
      );

      await page.keyboard.press('F3');
      await waitFor(
        async () =>
          (await viewer.locator('.search-count').textContent()) === '2 of 2',
        'next match on second F3',
      );

      await page.keyboard.press('Escape');
      await viewerFind.waitFor({ state: 'detached' });
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
      await waitFor(
        async () => (await sortedRows()) === '..,target.txt',
        'returning to Commander search results',
      );
    } finally {
      if (await popup.isVisible().catch(() => false)) {
        await page.keyboard.press('Escape');
        await popup.waitFor({ state: 'detached' }).catch(() => undefined);
      }
      const viewer = page.locator('.viewer');
      if (await viewer.isVisible().catch(() => false)) {
        if (
          await viewer
            .locator('.search-box-input')
            .isVisible()
            .catch(() => false)
        ) {
          await page.keyboard.press('Escape');
        }
        await page.keyboard.press('Escape');
        await viewer.waitFor({ state: 'detached' }).catch(() => undefined);
      }
      const searchTag = right().locator('.path-search');
      if (await searchTag.isVisible().catch(() => false)) {
        await page.keyboard.press('Backspace');
        await searchTag.waitFor({ state: 'detached' }).catch(() => undefined);
      }
      if (
        (await right()
          .locator('.column-name')
          .textContent()
          .catch(() => '')) === root
      ) {
        await page.keyboard.press('Backspace');
      }
      fs.rmSync(root, { recursive: true, force: true });
      await waitFor(
        async () =>
          (await right().locator('.column-name').textContent()) === opened,
        'the folder opened',
      );
    }
  });
});
