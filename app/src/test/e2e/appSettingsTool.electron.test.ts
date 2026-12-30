import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor, writeWhole } from '../helpers/fixtures';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';

const { settingsTool: words } = strings;

const oneLine = [
  '.settings-head',
  '.settings-bar .search-box',
  '.settings-page .nav-button',
  '.settings-page .setting-row input:not([type="checkbox"])',
  '.setting-flag',
  '.setting-swatch',
  '.setting-expand',
  '.setting-field-name',
  '.setting-item',
];

const wholeLines = '.setting-row:not(:has(.setting-fields, .setting-items))';

suite('App settings tool', () => {
  let folder: string;
  let settingsFile: string;
  let app: ElectronApplication | undefined;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('app-settings-tool');
    const profile = path.join(folder, 'profile');
    const notes = path.join(folder, 'notes.txt');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(notes, 'notes\n');
    settingsFile = path.join(profile, 'settings.user.json');
    fs.writeFileSync(settingsFile, '{}');
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'viewer', root: notes },
          { id: '2', tool: 'settings' },
        ],
        activeTab: '2',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await row('cursor.width').waitFor();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  beforeEach(async () => {
    if ((await page.locator('.settings-page').count()) === 0) {
      await chooseSettings();
    }
    if (JSON.stringify(saved()) !== '{}') {
      await writeWhole(settingsFile, '{}');
      await waitFor(
        async () =>
          (await page.locator('.setting-row .setting-mark.changed').count()) ===
          0,
        'every setting back at its default',
      );
    }
    await search().fill('');
  });

  const saved = (): unknown =>
    JSON.parse(fs.readFileSync(settingsFile, 'utf8'));

  const row = (setting: string) =>
    page.locator(`.setting-row[data-setting="${setting}"]`);

  const field = (setting: string) => row(setting).locator('input').first();

  const search = () =>
    page.getByRole('textbox', { name: words.search, exact: true });

  async function chooseSettings(): Promise<void> {
    await page.locator('.tabs .tab-add').click();
    await page
      .locator('.context-menu .menu-item', { hasText: strings.tools.settings })
      .click();
    await page.locator('.settings-page').waitFor();
  }

  const savedSoon = (wanted: unknown, what: string) =>
    waitFor(() => JSON.stringify(saved()) === JSON.stringify(wanted), what);

  const markLoad = () =>
    page.evaluate(() => document.body.setAttribute('data-load', 'first'));

  const loadedAgain = async () =>
    (await page.locator('body[data-load]').count()) === 0;

  test('goes to the one tab of the settings from the + menu and from a menu that names a setting, the app menu offering neither settings file', async () => {
    const tabs = page.locator('.tabs [role="tab"]');
    const before = await tabs.count();
    await tabs.first().click();
    await page.locator('.viewer-tab-size button').first().click();
    await page
      .locator('.viewer-tab-size .menu-item', { hasText: 'text.tabSize' })
      .click();
    await field('text.tabSize').waitFor();
    await waitFor(
      () =>
        field('text.tabSize').evaluate(
          (input) => document.activeElement === input,
        ),
      'the tab width focused',
    );
    await tabs.first().click();
    await chooseSettings();
    assert.strictEqual(await tabs.count(), before);

    await page.keyboard.press('F10');
    const items = page.locator('.menu .menu-item');
    await items.first().waitFor();
    assert.deepStrictEqual(
      (await items.allTextContents()).filter((label) =>
        /settings/i.test(label),
      ),
      [],
    );
    await page.keyboard.press('Escape');
  });

  test('saves a switch and applies it without loading the page again, marks it and sets it back', async () => {
    await markLoad();
    await field('text.wordWrap').click();
    await savedSoon({ text: { wordWrap: false } }, 'the switch saved');
    await row('text.wordWrap').locator('.setting-mark.changed').waitFor();
    await row('text.wordWrap').locator('.setting-reset button').click();
    await savedSoon({}, 'the switch set back');
    assert.strictEqual(await loadedAgain(), false);
  });

  test('refuses a value out of bounds, saying why and saving nothing', async () => {
    const width = field('cursor.width');
    await width.fill('99');
    await width.press('Enter');
    await row('cursor.width').locator('.prompt-problem').waitFor();
    assert.match(
      (await row('cursor.width').locator('.setting-value').textContent()) ?? '',
      /between 1 and 10.*Not saved/,
    );
    assert.deepStrictEqual(saved(), {});
    await row('cursor.width').locator('.setting-reset button').click();
    await row('cursor.width')
      .locator('.prompt-problem')
      .waitFor({ state: 'detached' });
    assert.strictEqual(await width.inputValue(), '2');
  });

  test('loads the page again for a font once typing stops, keeping what is typed in the next field and the cursor in it', async () => {
    await markLoad();
    const size = field('fonts.size');
    await size.fill('13px');
    await size.press('Tab');
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.type('1.');
    await waitFor(loadedAgain, 'the page loaded again');
    const height = field('fonts.lineHeight');
    await waitFor(
      () => height.evaluate((input) => document.activeElement === input),
      'the line height focused again',
    );
    assert.strictEqual(await height.inputValue(), '1.');
    await page.keyboard.type('75');
    await page.keyboard.press('Enter');
    await savedSoon(
      { fonts: { size: '13px', lineHeight: 1.75 } },
      'both fonts settings saved',
    );
  });

  test('adds an item to a list, saving it once it is filled in, and removes it', async () => {
    const bookmarks = row('tools.commander.bookmarks');
    await bookmarks.getByRole('button', { name: words.addItem }).click();
    await bookmarks.getByText(words.pending).waitFor();
    assert.deepStrictEqual(saved(), {});
    await page.keyboard.type('/work');
    await page.keyboard.press('Enter');
    await savedSoon(
      { tools: { commander: { bookmarks: ['/work'] } } },
      'the bookmark saved',
    );
    await bookmarks.getByRole('button', { name: words.removeItem }).click();
    await savedSoon({}, 'the bookmark removed');
  });

  test('shows the light and the dark side of a color in one row, changing one alone and setting back only what was changed', async () => {
    const pair = row('tools.terminal.colors.{light|dark}.icon');
    assert.strictEqual(await pair.locator('input').count(), 2);
    const side = (name: 'light' | 'dark') =>
      pair.getByRole('textbox', {
        name: `tools.terminal.colors.${name}.icon`,
        exact: true,
      });
    const light = await side('light').inputValue();
    await side('dark').fill('#123456');
    await side('dark').press('Enter');
    await savedSoon(
      { tools: { terminal: { colors: { dark: { icon: '#123456' } } } } },
      'the dark side saved',
    );
    assert.strictEqual(await side('light').inputValue(), light);
    await pair.locator('.setting-mark.changed').waitFor();
    await pair.locator('.setting-reset button').click();
    await savedSoon({}, 'the dark side set back');
  });

  test('draws every part one line tall and every setting but an open list whole lines tall, as every list of the app does', async () => {
    await row('tools.commander.fileColors')
      .locator('.setting-expand')
      .first()
      .click();
    const heights = await page.evaluate(
      (parts) =>
        Object.fromEntries(
          parts.map((part) => [
            part,
            [...document.querySelectorAll(part)].map(
              (element) => element.getBoundingClientRect().height,
            ),
          ]),
        ),
      ['.settings-section', wholeLines, ...oneLine],
    );
    const line = heights['.settings-section']?.[0] ?? 0;
    assert.ok(line > 0);
    const oddOf = (part: string, linesOf: (lines: number) => number) => {
      const measured = heights[part] ?? [];
      assert.ok(measured.length > 0, part);
      return measured
        .filter((height) => {
          const lines = height / line;
          return Math.abs(lines - linesOf(lines)) >= 0.01;
        })
        .map((height) => `${part} ${height} of ${line}`);
    };
    const odd = [
      ...oneLine.flatMap((part) => oddOf(part, () => 1)),
      ...oddOf(wholeLines, Math.round),
    ];
    assert.deepStrictEqual([...new Set(odd)], []);
  });

  test('says what is wrong with a broken file, changing nothing until it is fixed', async () => {
    await writeWhole(settingsFile, '{ broken');
    await page.getByText(words.broken).waitFor();
    assert.ok(await field('text.wordWrap').isDisabled());
    await writeWhole(settingsFile, '{}');
    await page.getByText(words.broken).waitFor({ state: 'detached' });
    assert.ok(await field('text.wordWrap').isEnabled());
  });

  test('marks a section that has a changed setting right after its name, rather than at the far side of the menu', async () => {
    await writeWhole(settingsFile, '{ "cursor": { "width": 3 } }');
    const section = page.locator('.settings-section', {
      has: page.locator('.setting-mark.changed'),
    });
    await section.waitFor();
    const [name, mark] = await Promise.all(
      ['.settings-section-name', '.setting-mark'].map((part) =>
        section.locator(part).boundingBox(),
      ),
    );
    assert.strictEqual(
      await section.locator('.settings-section-name').textContent(),
      'cursor',
    );
    assert.ok(name && mark);
    assert.ok(Math.abs(mark.x - (name.x + name.width) - 4) < 1);
  });

  test('spans the bottom status bar across the full width aligned with the top search bar', async () => {
    const [topBox, statusBox] = await Promise.all([
      page.locator('.settings-bar').evaluate((bar) => {
        const style = getComputedStyle(bar);
        const rect = bar.getBoundingClientRect();
        return {
          left: rect.left + parseFloat(style.paddingLeft),
          right: rect.right - parseFloat(style.paddingRight),
        };
      }),
      page
        .locator('.settings-columns > .settings-status-bar')
        .evaluate((bar) => {
          const rect = bar.getBoundingClientRect();
          return { left: rect.left, right: rect.right };
        }),
    ]);
    assert.ok(Math.abs(topBox.left - statusBox.left) < 1);
    assert.ok(Math.abs(topBox.right - statusBox.right) < 1);
  });
});
