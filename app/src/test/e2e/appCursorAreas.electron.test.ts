import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { tempRepository } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { commitRow } from './commitRows';

const [startOfText, endOfText] =
  process.platform === 'darwin'
    ? ['Meta+ArrowUp', 'Meta+ArrowDown']
    : ['Control+Home', 'Control+End'];

const placeIn = (area: Locator) =>
  area.evaluate((field) => {
    const cursors = document.querySelectorAll('.text-cursor');
    const box = field.getBoundingClientRect();
    const style = getComputedStyle(field);
    const borderLeft = parseFloat(style.borderLeftWidth) || 0;
    const borderRight = parseFloat(style.borderRightWidth) || 0;
    const borderTop = parseFloat(style.borderTopWidth) || 0;
    const paddingLeft = parseFloat(style.paddingLeft) || 0;
    const paddingRight = parseFloat(style.paddingRight) || 0;
    const paddingTop = parseFloat(style.paddingTop) || 0;
    const laidOut =
      (parseFloat(style.width) || 0) +
      (style.boxSizing === 'border-box'
        ? 0
        : borderLeft + borderRight + paddingLeft + paddingRight);
    const scale = laidOut === 0 ? 1 : box.width / laidOut;
    const lineHeight = parseFloat(style.lineHeight) || 0;
    const line = lineHeight * scale;
    const scrolled = field.scrollTop / lineHeight;
    const contentLeft = box.left + (borderLeft + paddingLeft) * scale;
    const contentTop = box.top + (borderTop + paddingTop) * scale;
    const contentRight = box.right - (borderRight + paddingRight) * scale;
    const [cursor] = Array.from(cursors, (each) =>
      each.getBoundingClientRect(),
    );
    return {
      cursors: cursors.length,
      row:
        cursor === undefined ? -1 : (cursor.top - contentTop) / line + scrolled,
      left: cursor === undefined ? -1 : cursor.left - contentLeft,
      height: cursor === undefined ? -1 : cursor.height / line,
      inside:
        cursor === undefined
          ? 0
          : Math.min(cursor.right, contentRight) - cursor.left,
      width: cursor?.width ?? -1,
      scrolled,
      caret: field instanceof HTMLTextAreaElement ? field.selectionStart : -1,
    };
  });

async function standsAt(
  area: Locator,
  row: number,
  atStart: boolean,
): Promise<void> {
  let seen: unknown;
  await waitFor(
    async () => {
      const place = await placeIn(area);
      seen = place;
      return (
        place.cursors === 1 &&
        Math.abs(place.row - row) < 0.1 &&
        Math.abs(place.height - 1) < 0.1 &&
        Math.abs(place.left) < 1 === atStart
      );
    },
    `the cursor on row ${row}, ${atStart ? 'at' : 'past'} its start`,
  ).catch((error: unknown) => {
    throw new Error(`${String(error)}, seen ${JSON.stringify(seen)}`);
  });
}

suite('App cursor in boxes of several lines', () => {
  let folder: string;
  let app: ElectronApplication | undefined;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('app-cursor-areas');
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile, { recursive: true });
    const repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('first', { 'a.txt': 'one\n' });
    fs.writeFileSync(path.join(repository.root, 'a.txt'), 'two\n');
    await repository.git('add', '.');
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify({ cursor: { style: 'block', blink: false } }),
    );
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'git', root: repository.root }],
        activeTab: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
  });

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  async function typesOver(area: Locator): Promise<void> {
    await standsAt(area, 0, true);
    await page.keyboard.type('first');
    await standsAt(area, 0, false);
    await page.keyboard.press('Enter');
    await standsAt(area, 1, true);
    await page.keyboard.press('Enter');
    await page.keyboard.type('third');
    await standsAt(area, 2, false);
    await page.keyboard.press('Home');
    await standsAt(area, 2, true);
    await page.keyboard.press('ArrowUp');
    await standsAt(area, 1, true);
    assert.strictEqual(
      await area.evaluate((field) => getComputedStyle(field).caretColor),
      'rgba(0, 0, 0, 0)',
    );
  }

  test('draws the cursor of the app in the message of a commit, on the row and the character typed at, an empty row and the end of one too, whole at the end of a full row, and none once the message is scrolled away from it', async () => {
    await commitRow(page, '1 uncommitted change').click();
    await page
      .getByRole('button', { name: strings.commit.open })
      .first()
      .click();
    const message = page.locator('.commit-message');
    await message.waitFor();
    await message.focus();
    await typesOver(message);
    const filled = await message.evaluate((field) => {
      const probe = document.createElement('span');
      const style = getComputedStyle(field);
      const { font, letterSpacing, width, boxSizing } = style;
      Object.assign(probe.style, { font, letterSpacing, position: 'fixed' });
      probe.textContent = 'x'.repeat(100);
      document.body.append(probe);
      const across = probe.getBoundingClientRect().width / 100;
      probe.remove();
      const contentWidth =
        parseFloat(width) -
        (boxSizing === 'border-box'
          ? (parseFloat(style.paddingLeft) || 0) +
            (parseFloat(style.paddingRight) || 0) +
            (parseFloat(style.borderLeftWidth) || 0) +
            (parseFloat(style.borderRightWidth) || 0)
          : 0);
      return Math.floor(contentWidth / across + 0.01);
    });
    await message.fill('x'.repeat(filled));
    await page.keyboard.press(endOfText);
    await standsAt(message, 0, false);
    const end = await placeIn(message);
    assert.ok(Math.abs(end.inside - end.width) < 1, JSON.stringify(end));

    await message.fill(
      Array.from({ length: 60 }, (_, index) => `row ${index}`).join('\n'),
    );
    await page.keyboard.press(startOfText);
    await standsAt(message, 0, true);
    await message.evaluate((field) => {
      field.scrollTop = field.scrollHeight;
    });
    await waitFor(
      () =>
        page.locator('.text-cursor').evaluate((cursor) => {
          const [, top = 0] =
            /^inset\((-?[\d.]+)px/.exec(
              cursor instanceof HTMLElement ? cursor.style.clipPath : '',
            ) ?? [];
          return Number(top) >= cursor.getBoundingClientRect().height;
        }),
      'the cursor cut away above the message',
    );
    await page.keyboard.press('Escape');
    await message.waitFor({ state: 'detached' });
  });

  test('draws the cursor of the app in the text typed on an image of Paint, and along with it as the image is zoomed', async () => {
    await page.locator('.tabs .tab-add').click();
    await page
      .locator('.context-menu .menu-item', { hasText: strings.tools.paint })
      .click();
    const canvas = page.locator('.paint-canvas');
    await canvas.waitFor();
    await page
      .locator('.paint-tool-button', { hasText: strings.paint.tools.text })
      .click();
    await canvas.click({ position: { x: 120, y: 80 } });
    const text = page.locator('.paint-text-input');
    await text.waitFor();
    await typesOver(text);
    const before = await text.evaluate(
      (field) => field.getBoundingClientRect().width,
    );
    await canvas.hover({ position: { x: 20, y: 20 } });
    await page.keyboard.down('ControlOrMeta');
    await page.mouse.wheel(0, 100);
    await page.keyboard.up('ControlOrMeta');
    await waitFor(
      () =>
        text.evaluate(
          (field, was) => field.getBoundingClientRect().width < was - 1,
          before,
        ),
      'the text zoomed out',
    );
    await standsAt(text, 1, true);
    await page.keyboard.press('Escape');
  });
});
