import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { closeOrKill, launchApp } from './appLaunch';
import { writeSettings } from './settingsWritten';
import { onceDrawn, untilSettled } from './waits';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { waitFor } from '../helpers/fixtures';
import { seenRows } from './cellsSeen';

const editorRows = (page: Page): Promise<readonly SeenRow[]> =>
  page.evaluate(() => {
    const host = document.querySelector('.editor-cells');
    return host instanceof HTMLElement && host.querySelector('canvas') !== null
      ? (host.seenRows?.() ?? [])
      : [];
  });
import type { SeenRow } from '../../components/cells/page/seen';

const atOnce = { tooltips: { delayMilliseconds: 0 } };

const never = { tooltips: { delayMilliseconds: 10_000 } };

const charactersAtOnce = {
  tooltips: { delayMilliseconds: 10_000, characterDelayMilliseconds: 0 },
};

suite('App tooltips', () => {
  let folder: string;
  let profile: string;
  let viewed: string;
  let app: ElectronApplication;
  let page: Page;

  const tooltip = () => page.locator('.card.tip');
  const wrapButton = () =>
    page.locator(`.viewer button[data-tip="${strings.common.wrap}"]`);
  const inViewer = async () => {
    await page.locator('.tabs [role="tab"]').nth(1).click();
    await wrapButton().waitFor();
  };
  const away = () => page.mouse.move(400, 400);
  const about = (elevated?: 'administrator') =>
    app.evaluate(({ BrowserWindow }, elevation) => {
      for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send('message', {
          type: 'about',
          version: '0',
          development: true,
          system: 'test',
          ...(elevation !== undefined && { elevated: elevation }),
        });
      }
    }, elevated);

  beforeAll(async () => {
    folder = tempFolder('tooltips');
    profile = path.join(folder, 'profile');
    const opened = path.join(folder, 'opened');
    fs.mkdirSync(profile);
    fs.mkdirSync(opened);
    viewed = path.join(opened, 'viewed.txt');
    fs.writeFileSync(viewed, 'te​xt');
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'commander', root: opened },
          { id: '2', tool: 'viewer', root: viewed },
          { id: '3', tool: 'editor', root: viewed },
        ],
        activeTab: '1',
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify(atOnce),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await page.locator('.commander-pane').first().waitFor();
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('shows the tooltip of a button the pointer rests on as a card of the app, its words alone, without the keys that do the same, which the list of shortcuts names, centered above the button of the bar at the bottom of the window, inside it and on whole device pixels, the browser showing none of its own', async () => {
    const wrap = `.viewer button[data-tip="${strings.viewer.viewHex}"]`;
    await page.locator('.tabs [role="tab"]').nth(1).click();
    await away();
    await page.locator(wrap).hover();
    await tooltip().waitFor();
    assert.deepStrictEqual(
      [
        await tooltip().locator('.card-message').textContent(),
        await tooltip().locator('.shortcut-combo, kbd').count(),
      ],
      [strings.viewer.viewHex, 0],
    );
    const placed = await page.evaluate((selector) => {
      const card = document.querySelector('.card.tip');
      const button = document.querySelector(selector);
      if (card === null || button === null) {
        return undefined;
      }
      const tip = card.getBoundingClientRect();
      const under = button.getBoundingClientRect();
      const ratio = window.devicePixelRatio;
      return {
        centered:
          Math.abs(tip.left + tip.width / 2 - (under.left + under.width / 2)) <=
          1,
        above: tip.bottom <= under.top,
        near: under.top - tip.bottom <= 8,
        inside:
          tip.left >= 0 &&
          tip.right <= window.innerWidth &&
          tip.bottom <= window.innerHeight,
        sharp: [tip.left, tip.top].every(
          (edge) => Math.abs(edge * ratio - Math.round(edge * ratio)) < 0.01,
        ),
        seen: getComputedStyle(card).visibility,
        untouchable: getComputedStyle(card).pointerEvents,
        titled: document.querySelectorAll('[title]').length,
      };
    }, wrap);
    await away();
    await page.locator('.tabs [role="tab"]').first().click();
    assert.deepStrictEqual(placed, {
      centered: true,
      above: true,
      near: true,
      inside: true,
      sharp: true,
      seen: 'visible',
      untouchable: 'none',
      titled: 0,
    });
  });

  test('hides the tooltip once the pointer leaves its button, and at a press, staying hidden over the button pressed until the pointer has left it', async () => {
    await inViewer();
    await away();
    await wrapButton().hover();
    await tooltip().waitFor();
    await away();
    await tooltip().waitFor({ state: 'detached' });
    await wrapButton().hover();
    await tooltip().waitFor();
    await page.mouse.down();
    await tooltip().waitFor({ state: 'detached' });
    await page.mouse.up();
    await onceDrawn(page);
    await onceDrawn(page);
    assert.strictEqual(await tooltip().count(), 0);
    await away();
    await wrapButton().hover();
    await tooltip().waitFor();
    await wrapButton().click();
    await tooltip().waitFor({ state: 'detached' });
    await wrapButton().click();
    await away();
  });

  test('shows no tooltip over a tab whose title fits, and shows the full title when a tab cuts its title off', async () => {
    await away();
    const tab = page.locator('.tabs .tab').nth(1);
    await tab.hover();
    await onceDrawn(page);
    await onceDrawn(page);
    assert.strictEqual(await tooltip().count(), 0);

    const longName = 'a-long-file-name-whose-title-is-cut-off-in-its-tab.txt';
    await page.locator('.tabs .tab').nth(0).click();
    await page.locator('.commander-pane').first().waitFor();
    const win = await app.browserWindow(page);
    await win.evaluate((window, name) => {
      window.webContents.send('message', {
        type: 'tabs',
        tabs: [
          { id: '1', tool: 'commander', name: 'opened' },
          { id: '2', tool: 'viewer', name: 'viewed.txt' },
          { id: '3', tool: 'editor', name: 'viewed.txt' },
          { id: '99', tool: 'viewer', name },
        ],
        active: '1',
      });
    }, longName);
    const cutTab = page.locator('.tabs .tab').nth(3);
    await cutTab.waitFor();
    await away();
    await cutTab.hover();
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      longName,
    );
    await away();
    await win.evaluate((window) => {
      window.webContents.send('message', {
        type: 'tabs',
        tabs: [
          { id: '1', tool: 'commander', name: 'opened' },
          { id: '2', tool: 'viewer', name: 'viewed.txt' },
          { id: '3', tool: 'editor', name: 'viewed.txt' },
        ],
        active: '1',
      });
    });
    await waitFor(
      async () => (await page.locator('.tabs .tab').count()) === 3,
      'three tabs restored',
    );
  });

  test('waits as long as the settings say before it shows a tooltip, showing none for a pointer resting a moment where they say ten seconds, and one at once where they say none', async () => {
    await away();
    await inViewer();
    await writeSettings(page, profile, never);
    await wrapButton().waitFor();
    await wrapButton().hover();
    await onceDrawn(page);
    await onceDrawn(page);
    assert.strictEqual(await tooltip().count(), 0);
    await away();
    await writeSettings(page, profile, atOnce);
    await wrapButton().waitFor();
    await wrapButton().hover();
    await tooltip().waitFor();
  });

  test('names a character drawn as a sign in a text by its code point and its name in a tooltip over its cell, in the viewer and the editor alike, as soon as the pointer is on it where the settings say so, while the buttons still wait as long as they say', async () => {
    await away();
    await writeSettings(page, profile, charactersAtOnce);
    for (const [tab, rows] of [
      [1, seenRows],
      [2, editorRows],
    ] as const) {
      await page.locator('.tabs .tab').nth(tab).click();
      const [row] = await untilSettled(
        () => rows(page),
        `the text of tab ${tab}, laid out to rest`,
        { accepted: ([first]) => first?.text === 'te​xt' },
      );
      assert.ok(row);
      await page.mouse.move(
        row.left + (2 - row.column + 0.5) * row.advance,
        row.top + row.height / 2,
      );
      await tooltip().waitFor();
      assert.strictEqual(
        await tooltip().locator('.card-message').textContent(),
        'U+200B ZERO WIDTH SPACE',
        `tab ${tab}`,
      );
      await page.mouse.move(
        row.left + (0 - row.column + 0.5) * row.advance,
        row.top + row.height / 2,
      );
      await tooltip().waitFor({ state: 'detached' });
      await away();
    }
    await page.locator('.tabs .tab').nth(0).click();
    await writeSettings(page, profile, atOnce);
    await page.locator('.commander-pane').first().waitFor();
  });

  test('marks a window of an app run as administrator by a shield beside the app icon, saying what that means in its tooltip, hidden while the opening plays and faded in with the + once it is done, and none in an app run as a user, as the machines of CI run elevated', async () => {
    await away();
    const shield = page.locator('.tabs .app-elevated');
    await about();
    await shield.waitFor({ state: 'detached' });
    await about('administrator');
    await shield.hover();
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      strings.tabs.elevated.administrator,
    );
    await away();
    const looks = () =>
      page.evaluate(() =>
        ['.tabs .app-elevated', '.tabs .tab-add'].map((selector) => {
          const element = document.querySelector(selector);
          return element === null
            ? undefined
            : getComputedStyle(element).pointerEvents;
        }),
      );
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-opening', ''),
    );
    assert.deepStrictEqual(await looks(), ['none', 'none']);
    await page.evaluate(() =>
      document.documentElement.removeAttribute('data-opening'),
    );
    assert.deepStrictEqual(await looks(), ['auto', 'auto']);
    await waitFor(
      async () =>
        (await shield.evaluate((mark) => getComputedStyle(mark).opacity)) ===
        '1',
      'the shield faded in whole',
    );
    await about();
    await shield.waitFor({ state: 'detached' });
  });

  test('names the byte a sign of the invisible stands for in Hex, by its value, as a byte past ASCII is no character there', async () => {
    await away();
    await writeSettings(page, profile, charactersAtOnce);
    await page.locator('.tabs .tab').nth(1).click();
    await page.locator('.viewer .viewer-body').first().focus();
    await page.keyboard.press('1');
    const signs = `te${strings.symbols.invisible.repeat(3)}xt`;
    const [row] = await untilSettled(
      () => seenRows(page),
      'the bytes in Hex, laid out to rest',
      { accepted: ([first]) => first?.text.endsWith(signs) ?? false },
    );
    assert.ok(row);
    const first = row.text.length - signs.length + 2;
    await page.mouse.move(
      row.left + (first - row.column + 0.5) * row.advance,
      row.top + row.height / 2,
    );
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      'Byte 0xE2',
    );
    await away();
    await page.locator('.viewer .viewer-body').first().focus();
    await page.keyboard.press('2');
    await page.locator('.tabs .tab').nth(0).click();
    await writeSettings(page, profile, atOnce);
    await page.locator('.commander-pane').first().waitFor();
  });
});
