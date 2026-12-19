import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Page } from 'playwright-core';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { closeOrKill, expectExit, launchApp } from './appLaunch';
import { clickToClose } from './waits';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

const typeIn = async (page: Page, name: string, typed: string) => {
  await page.locator('.tabs .tab', { hasText: name }).first().click();
  await page.locator('.editor .editor-content').focus();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type(typed);
  await page.locator('.tabs .tab.active .tab-unsaved').waitFor();
};

suite('App quitting with unsaved files', () => {
  test('asks before quitting while files have unsaved changes, naming each, staying open with them unsaved on Cancel and saving every one of them before it quits on Save All', async () => {
    const folder = tempFolder('quit-unsaved');
    const profile = path.join(folder, 'profile');
    const files = ['first.txt', 'second.txt'].map((name) =>
      path.join(folder, name),
    );
    fs.mkdirSync(profile, { recursive: true });
    for (const file of files) {
      fs.writeFileSync(file, `${path.basename(file)}\n`);
    }
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: files.map((root, index) => ({
          id: String(index + 1),
          tool: 'editor',
          root,
        })),
        activeTab: '1',
      }),
    );
    const app = await launchApp(profile);
    const child = app.process();
    try {
      const page = await app.firstWindow();
      await typeIn(page, 'first.txt', 'one ');
      await typeIn(page, 'second.txt', 'two ');
      const asked = page.locator('.confirm-popup', {
        hasText: strings.confirm.quitTitle,
      });

      void app.evaluate(({ app: running }) => running.quit());
      await asked.waitFor();
      const text = (await asked.textContent()) ?? '';
      assert.ok(
        text.includes('first.txt') && text.includes('second.txt'),
        text,
      );
      await asked
        .locator('.confirm-button', { hasText: strings.confirm.cancel })
        .click();
      await asked.waitFor({ state: 'detached' });
      assert.strictEqual(
        await page.locator('.tabs .tab .tab-unsaved').count(),
        2,
      );
      assert.deepStrictEqual(
        files.map((file) => fs.readFileSync(file, 'utf8')),
        ['first.txt\n', 'second.txt\n'],
      );

      const exited = expectExit(app);
      void app.evaluate(({ app: running }) => running.quit());
      await asked.waitFor();
      await clickToClose(
        asked.getByRole('button', {
          name: strings.confirm.saveAll,
          exact: true,
        }),
      );
      await exited;
      assert.deepStrictEqual(
        files.map((file) => fs.readFileSync(file, 'utf8')),
        ['one first.txt\n', 'two second.txt\n'],
      );
    } finally {
      if (child.exitCode === null && child.signalCode === null) {
        await closeOrKill(app);
      }
      removeFolder(folder);
    }
  });
});
