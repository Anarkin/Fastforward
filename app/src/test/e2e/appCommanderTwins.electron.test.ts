import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import {
  clickLine,
  fileName,
  linesShown,
  rowsShown,
  selectedLine,
} from './commanderRows';
import {
  opened,
  page,
  right,
  content,
  select,
  sharedEditorApp,
  backToCommander,
  textShown,
  closeShownTab,
  shownInViewer,
  activeTabName,
} from './editorAppFixtures';

const twins = {
  'wcx_ftp.ini': '',
  'wincmd.ini': '[Configuration]\nfirst=wincmd.ini\n',
  'wincmd.key': 'a key that is not text\n',
  'default.bar': '[Buttonbar]\nbutton1=default.bar\n',
  'default.br2': '[Buttonbar]\nbutton1=default.br2\n',
  'vertical.bar': '[Buttonbar]\nbutton1=vertical.bar\n',
  'vertical.br2': '[Buttonbar]\nbutton1=vertical.br2\n',
};

const rowNames = async () => (await rowsShown(right())).map(fileName);

const selectedName = async () => (await selectedLine(right()))?.key;

const madeFolder = async (name: string) => {
  const made = path.join(opened, name);
  fs.mkdirSync(made);
  for (const [file, text] of Object.entries(twins)) {
    fs.writeFileSync(path.join(made, file), text);
  }
  await backToCommander();
  await select(name);
  await page.keyboard.press('Enter');
  await waitFor(
    async () => (await rowNames()).length === Object.keys(twins).length + 1,
    `${name} to be listed`,
  );
  return made;
};

const folderShown = () => right().locator('.column-name').textContent();

const startFromOpened = async () => {
  await backToCommander();
  if ((await folderShown()) !== opened) {
    const field = page.locator('.prompt-input');
    await right().locator('.virtual-rows').focus();
    await page.keyboard.press('Control+Shift+F6');
    await field.waitFor();
    await page.keyboard.type(opened);
    await page.keyboard.press('Enter');
    await field.waitFor({ state: 'detached' });
    await waitFor(
      async () => (await folderShown()) === opened,
      'the folder the tests start from',
    );
  }
};

const readNow = (folder: string) =>
  Object.fromEntries(
    fs
      .readdirSync(folder)
      .toSorted()
      .map((name) => [name, fs.readFileSync(path.join(folder, name), 'utf8')]),
  );

const changing = new Set(['EBUSY', 'ENOENT']);

async function untilHolding(
  folder: string,
  expected: Record<string, string>,
  what: string,
): Promise<void> {
  await waitFor(() => {
    try {
      return isDeepStrictEqual(readNow(folder), expected);
    } catch (error) {
      if (changing.has(String(Reflect.get(Object(error), 'code')))) {
        return false;
      }
      throw error;
    }
  }, what).catch(() => {
    assert.deepStrictEqual(readNow(folder), expected);
  });
}

const popup = () => page.locator('.confirm-popup');

const namesAsked = () => popup().locator('.name-value').allTextContents();

const asked = () =>
  popup().evaluate((element) =>
    [...element.querySelectorAll('.name-label')].map((label) => [
      label.textContent,
      label.nextElementSibling?.textContent,
    ]),
  );

suite(
  'App commander on files whose names differ only in their extension',
  () => {
    sharedEditorApp();
    beforeEach(startFromOpened);

    test('renames the file selected alone, leaving the file of the same name with another extension as it was', async () => {
      const folder = await madeFolder('renaming');
      await select('default.br2');
      await page.keyboard.press('Shift+F6');
      const field = page.locator('.prompt-input');
      await field.waitFor();
      assert.strictEqual(await field.inputValue(), 'default.br2');
      await field.fill('renamed.br2');
      await page.keyboard.press('Enter');
      await field.waitFor({ state: 'detached' });
      const { 'default.br2': renamed, ...others } = twins;
      await untilHolding(
        folder,
        { ...others, 'renamed.br2': renamed },
        'the file to be renamed',
      );
      await waitFor(
        async () => (await selectedName()) === 'renamed.br2',
        'the renamed file to be selected',
      );
    });

    test('copies the file selected alone into the folder of the other side, and the marked files rather than the one selected once some are marked', async () => {
      const target = path.join(opened, 'copied-into');
      fs.mkdirSync(target);
      await backToCommander();
      await select('copied-into');
      await page.keyboard.press('ControlOrMeta+ArrowLeft');
      const left = page.locator('.commander-pane').nth(0);
      await waitFor(
        async () =>
          (await left.locator('.column-name').textContent()) === target,
        'the left side to open the target',
      );
      const copying = await madeFolder('copying');

      await select('vertical.br2');
      await page.keyboard.press('F5');
      await popup().waitFor();
      assert.deepStrictEqual(await asked(), [
        ['', path.join(copying, 'vertical.br2')],
        ['To', target],
      ]);
      await page.keyboard.press('Enter');
      await untilHolding(
        target,
        { 'vertical.br2': twins['vertical.br2'] },
        'the selected file to be copied',
      );
      await page.locator('.transfer-popup').waitFor({ state: 'detached' });

      for (const name of ['default.bar', 'wincmd.ini']) {
        await clickLine(
          page,
          right(),
          { key: name },
          {
            modifiers: ['ControlOrMeta'],
          },
        );
      }
      await waitFor(
        async () =>
          (await linesShown(right())).filter((line) =>
            line.classes.includes('marked'),
          ).length === 2,
        'two files to be marked',
      );
      await select('default.br2');
      await page.keyboard.press('F5');
      await popup().waitFor();
      assert.deepStrictEqual(await asked(), [
        ['', strings.commander.items(2)],
        ['To', target],
      ]);
      await page.keyboard.press('Enter');
      await untilHolding(
        target,
        {
          'default.bar': twins['default.bar'],
          'vertical.br2': twins['vertical.br2'],
          'wincmd.ini': twins['wincmd.ini'],
        },
        'the marked files to be copied',
      );
      await page.locator('.transfer-popup').waitFor({ state: 'detached' });
    });

    test('deletes the file selected alone for good, and the marked files rather than the one selected once some are marked', async () => {
      const folder = await madeFolder('deleting');
      await select('vertical.bar');
      await page.keyboard.press('Shift+Delete');
      await popup().waitFor();
      assert.deepStrictEqual(await namesAsked(), [
        path.join(folder, 'vertical.bar'),
      ]);
      await page.keyboard.press('Enter');
      const { 'vertical.bar': _deleted, ...left } = twins;
      await untilHolding(folder, left, 'the selected file to be deleted');

      for (const name of ['wcx_ftp.ini', 'wincmd.key']) {
        await clickLine(
          page,
          right(),
          { key: name },
          {
            modifiers: ['ControlOrMeta'],
          },
        );
      }
      await select('wincmd.ini');
      await page.keyboard.press('Shift+Delete');
      await popup().waitFor();
      assert.strictEqual(
        await popup().locator('.confirm-question').textContent(),
        strings.commander.items(2),
      );
      await page.keyboard.press('Enter');
      const { 'wcx_ftp.ini': _empty, 'wincmd.key': _key, ...kept } = left;
      await untilHolding(folder, kept, 'the marked files to be deleted');
    });

    test('views and edits the file selected in the order the side shows, while a filter keeps files of one name and the sort is reversed', async () => {
      await madeFolder('filtering');
      await page.keyboard.press('ControlOrMeta+F');
      await page.keyboard.type('default');
      await waitFor(
        async () =>
          (await rowNames()).filter((name) => name.startsWith('default'))
            .length === 2 && (await rowNames()).length === 3,
        'the filter to keep the two default files',
      );
      await right()
        .locator('.commander-heading.commander-extension button')
        .click();
      await waitFor(
        async () => (await rowNames()).join() === '..,default.br2,default.bar',
        'the sort to be reversed',
      ).catch(async (error: unknown) => {
        throw new Error(`${String(error)}: ${(await rowNames()).join()}`);
      });
      await select('default.bar');
      await page.keyboard.press('F3');
      await shownInViewer('default.bar', twins['default.bar']);
      await page.keyboard.press('F4');
      await content().waitFor();
      assert.strictEqual(await activeTabName(), 'default.bar');
      await textShown(twins['default.bar'], 'the text of default.bar');
      await closeShownTab();
      await backToCommander();
      await select('default.br2');
      await page.keyboard.press('F4');
      await content().waitFor();
      assert.strictEqual(await activeTabName(), 'default.br2');
      await textShown(twins['default.br2'], 'the text of default.br2');
      await closeShownTab();
      await backToCommander();
      await right()
        .locator('.commander-heading.commander-extension button')
        .click();
    });
  },
);
