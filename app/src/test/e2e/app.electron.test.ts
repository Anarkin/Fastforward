import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { app, page, repository, sharedApp } from './appFixtures';
import { waitForFocus } from './waits';
import { waitFor } from '../helpers/fixtures';
import { viewerShows, viewerTexts } from './cellsSeen';
import { commitRow } from './commitRows';
import { fileRow } from './fileRows';

const focused = () =>
  page.evaluate(() => document.activeElement?.textContent ?? '');

const layoutUnit = 1 / 64;

const placed = () =>
  page.evaluate(() => {
    const view = document.querySelector('.compare-view .diff-view');
    const title = document.querySelector('.compare-view .column-title');
    const buttons = document.querySelector('.compare-view .column-start');
    const [old, changed] = [
      ...document.querySelectorAll(
        '.compare-view .compare-version .menu-button-trigger',
      ),
    ].map((trigger) => trigger.getBoundingClientRect());
    const box = view?.getBoundingClientRect();
    const header = title?.getBoundingClientRect();
    return old === undefined ||
      changed === undefined ||
      box === undefined ||
      header === undefined
      ? undefined
      : {
          line:
            box.left +
            parseFloat(
              view === null ? '' : getComputedStyle(view, '::after').left,
            ),
          said:
            document
              .querySelector('.compare-view .column-status')
              ?.getBoundingClientRect().right ?? header.left,
          old: [old.left, old.right],
          new: [changed.left, changed.right],
          buttons: buttons?.getBoundingClientRect().left,
        };
  });

suite('App', () => {
  sharedApp({});

  test('opens the saved tab, titling the window after its repository, showing no worktree row for its only worktree', async () => {
    await page.locator('.tabs .tab.active').waitFor();
    assert.strictEqual(
      await page.locator('.tabs .tab.active .tab-name').textContent(),
      'repo',
    );
    await commitRow(page, 'second').waitFor();
    assert.strictEqual(await page.locator('.worktrees').count(), 0);
    const version = await app.evaluate((electron) => electron.app.getVersion());
    assert.strictEqual(
      await page.title(),
      `${repository.root} - ${strings.app.name(version, true)}`,
    );
  });

  test('gives the page no permission it asks for, as it needs none and shows content from outside the app', async () => {
    assert.deepStrictEqual(
      await page.evaluate(async () => [
        await Notification.requestPermission(),
        (await navigator.permissions.query({ name: 'notifications' })).state,
        (await navigator.permissions.query({ name: 'geolocation' })).state,
      ]),
      ['denied', 'denied', 'denied'],
    );
  });

  test('colors the window buttons only as its own page asks, as it takes messages from no other', async () => {
    const colored = await app.evaluate(({ BrowserWindow, ipcMain }) => {
      const window = BrowserWindow.getAllWindows().find((each) =>
        each.isVisible(),
      );
      if (window === undefined) {
        return undefined;
      }
      const colors: unknown[] = [];
      window.setTitleBarOverlay = (options) => {
        colors.push(options.symbolColor);
      };
      try {
        for (const [url, color] of [
          ['https://example.com/', '#ff0000'],
          ['app://app/index.html', '#00ff00'],
        ]) {
          ipcMain.emit(
            'windowButtonColor',
            { sender: window.webContents, senderFrame: { url } },
            color,
          );
        }
      } finally {
        Reflect.deleteProperty(window, 'setTitleBarOverlay');
      }
      return colors;
    });

    assert.deepStrictEqual(
      colored,
      process.platform === 'darwin' ? [] : ['#00ff00'],
    );
  });

  test('shows About on Shift+F1, its copy button focused, closing it on Esc or Shift+F1', async () => {
    const about = page.getByRole('dialog', { name: 'About' });
    await page.keyboard.press('Shift+F1');
    await about.waitFor();
    await waitFor(
      async () => (await focused()) === strings.about.copy,
      'Copy to the Clipboard to be focused',
    );
    await page.keyboard.press('Escape');
    await about.waitFor({ state: 'detached' });
    await page.keyboard.press('Shift+F1');
    await about.waitFor();
    await page.keyboard.press('Shift+F1');
    await about.waitFor({ state: 'detached' });
  });

  test('works a menu with the keys, giving the keyboard back when it closes', async () => {
    await commitRow(page, 'first').click({ button: 'right' });
    const first = await page
      .locator('.context-menu .menu-item:not(:disabled)')
      .first()
      .textContent();
    await page.waitForFunction(
      () => document.activeElement?.classList.contains('menu-item') ?? false,
    );
    assert.strictEqual(await focused(), first);
    await page.keyboard.press('ArrowDown');
    assert.notStrictEqual(await focused(), first);
    await page.keyboard.press('Escape');
    await page.locator('.context-menu').waitFor({ state: 'detached' });
    await waitForFocus(page.locator('.virtual-rows.list'), 'the commit list');
  });

  test('offers a file of a commit only to view it as the commit has it and to copy its path, viewing a copy of it rather than the file on disk', async () => {
    await commitRow(page, 'first').click();
    await fileRow(page, 'changed.txt', { kind: 'file' }).clickPart(-1, {
      button: 'right',
    });
    const menu = page.locator('.context-menu.path-menu');
    await menu.waitFor();
    assert.deepStrictEqual(
      await menu.locator('.menu-item:not(:disabled)').allTextContents(),
      [strings.commander.openWithViewer, strings.commander.copyPath],
    );
    await menu
      .locator('.menu-item', { hasText: strings.commander.openWithViewer })
      .click();
    const viewer = page.locator('.viewer');
    try {
      await viewerShows(page, 'two');
      assert.strictEqual((await viewerTexts(page)).includes('2'), false);
      assert.strictEqual(
        await page.locator('.path-row').textContent(),
        path.join(repository.root, 'changed.txt'),
      );
    } finally {
      await page.locator('.viewer .column-body').first().focus();
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
    }
  });

  test('switches a file viewed as a commit has it to the file on disk from the menu of its versions, the newest commit standing for the file on disk while it is unchanged, its tab and its button naming the version shown', async () => {
    const [first, second] = await repository.resolve('HEAD~1', 'HEAD');
    const short = first?.slice(0, 7);
    const newest = second?.slice(0, 7) ?? '';
    await commitRow(page, 'first').click();
    await fileRow(page, 'changed.txt', { kind: 'file' }).clickPart(-1, {
      button: 'right',
    });
    await page
      .locator('.context-menu.path-menu .menu-item', {
        hasText: strings.commander.openWithViewer,
      })
      .click();
    const viewer = page.locator('.viewer');
    const trigger = page.locator(
      '.viewer .version-button .menu-button-trigger',
    );
    const tabFolder = page.locator(
      '[role="tab"][aria-selected="true"] .tab-folder',
    );
    try {
      await viewerShows(page, 'two');
      await waitFor(
        async () => (await trigger.textContent()) === short,
        'the button to name the version shown once the versions are listed',
      );
      assert.strictEqual(await tabFolder.textContent(), short);
      await page.locator('.viewer .column-body').first().focus();
      await page.keyboard.press('v');
      const items = await page
        .locator('.menu-item:not(:disabled)')
        .allTextContents();
      assert.deepStrictEqual(
        items.map((item) => [
          item.includes(newest),
          item.includes(short ?? ''),
        ]),
        [
          [true, false],
          [false, true],
        ],
      );
      await page.locator('.menu-item', { hasText: newest }).click();
      await viewerShows(page, '2', { exact: true });
      await waitFor(
        async () =>
          (await trigger.textContent()) === newest &&
          (await tabFolder.count()) === 0,
        'the button to name the newest commit and the tab the file on disk',
      );
    } finally {
      await page.locator('.viewer .column-body').first().focus();
      await page.keyboard.press('Escape');
      await viewer.waitFor({ state: 'detached' });
    }
  });

  test('opens the version of a file viewed against the one before it in a diff tab on Shift+F3, under the whole path of the file, the version of each side on a button in its bar, side by side the old ending and the new starting as far from the line between the sides, which is where the sides meet rather than the middle of the diff with its scrollbar, inline both after what its bar says and before its buttons, the old before the new', async () => {
    const [first, second] = await repository.resolve('HEAD~1', 'HEAD');
    await commitRow(page, 'second').click();
    await fileRow(page, 'changed.txt', { kind: 'file' }).clickPart(-1, {
      button: 'right',
    });
    await page
      .locator('.context-menu.path-menu .menu-item', {
        hasText: strings.commander.openWithViewer,
      })
      .click();
    await viewerShows(page, '2', { exact: true });
    await page.locator('.viewer .column-body').first().focus();
    await page.keyboard.press('Shift+F3');
    const triggers = page.locator(
      '.compare-view .compare-version .menu-button-trigger',
    );
    const layout = page.locator(
      '.compare-view .toolbar[role="group"]:not(.zoom-control) > button',
    );
    let wasInline = false;
    try {
      await waitFor(
        async () =>
          (await triggers.allTextContents()).join() ===
          [first?.slice(0, 7), second?.slice(0, 7)].join(),
        'the buttons to name the commit before and the one viewed',
      );
      assert.strictEqual(
        await page
          .locator('.compare-view .compared-path .path-title')
          .textContent(),
        path.join(repository.root, 'changed.txt'),
      );
      wasInline =
        (await layout.first().getAttribute('class'))?.includes('active') ===
        true;
      await layout.last().click();
      await page
        .locator('.compare-view .compare-versions.side-by-side')
        .waitFor();
      const sideBySide = await placed();
      assert.ok(sideBySide !== undefined);
      const [, oldEnd = 0] = sideBySide.old;
      const [newStart = 0] = sideBySide.new;
      assert.ok(
        oldEnd <= sideBySide.line + layoutUnit &&
          newStart >= sideBySide.line - layoutUnit &&
          Math.abs(sideBySide.line - oldEnd - (newStart - sideBySide.line)) < 1,
        JSON.stringify(sideBySide),
      );

      await layout.first().click();
      await page
        .locator('.compare-view .compare-versions:not(.side-by-side)')
        .waitFor();
      const inline = await placed();
      assert.ok(inline?.buttons !== undefined);
      const [oldStart = 0, oldRight = 0] = inline.old;
      const [newLeft = 0, newEnd = 0] = inline.new;
      assert.ok(
        oldStart >= inline.said &&
          oldStart < oldRight &&
          oldRight <= newLeft + layoutUnit &&
          newLeft < newEnd &&
          newEnd <= inline.buttons + layoutUnit,
        JSON.stringify(inline),
      );
    } finally {
      await (wasInline ? layout.first() : layout.last()).click();
      await page.locator('.compare-view .column-body').first().focus();
      await page.keyboard.press('Escape');
      await page.locator('.compare-view').waitFor({ state: 'detached' });
      await page.locator('.viewer .column-body').first().focus();
      await page.keyboard.press('Escape');
      await page.locator('.viewer').waitFor({ state: 'detached' });
    }
  });

  test('peeks at the message of the selected commit on Alt with its author and date where its row draws them, rather than at the end of its subject or lower in their line, so nothing moves as the message opens over the row', async () => {
    await commitRow(page, 'second').click();
    const row = await page.evaluate(() => {
      const host = [...document.querySelectorAll('*')].find(
        (each) => each instanceof HTMLElement && each.seenTexts !== undefined,
      );
      if (!(host instanceof HTMLElement)) {
        return undefined;
      }
      const commit = host
        .seenCommits?.()
        .find((each) => each.subject === 'second');
      const date = host
        .seenTexts?.()
        .find((each) => each.text === commit?.date);
      return commit === undefined || date === undefined
        ? undefined
        : {
            left: commit.left + date.x,
            top:
              (host.parentElement?.getBoundingClientRect().top ?? 0) + date.y,
            text: date.text,
          };
    });
    assert.ok(row, 'the row draws no date');
    await page.keyboard.down('Alt');
    try {
      const date = page.locator('.message-peek .date').first();
      await date.waitFor();
      const peeked = await date.evaluate((element) => ({
        left: element.getBoundingClientRect().left,
        top: element.getBoundingClientRect().top,
        text: element.textContent,
      }));
      assert.strictEqual(peeked.text, row.text);
      assert.ok(
        Math.abs(peeked.left - row.left) < 1,
        `the date of the peek at ${peeked.left}, of the row at ${row.left}`,
      );
      assert.ok(
        Math.abs(peeked.top - row.top) < 0.01,
        `the line of the date of the peek at ${peeked.top}, of the row at ${row.top}`,
      );
    } finally {
      await page.keyboard.up('Alt');
    }
  });

  test('closes the + menu when + is clicked again, or on Ctrl+T again', async () => {
    const add = page.locator('.tab-add');
    const menu = page.locator('.context-menu', {
      hasText: strings.tools.commander,
    });
    await add.click();
    await menu.waitFor();
    await add.click();
    assert.strictEqual(await menu.count(), 0);
    await page.keyboard.press('ControlOrMeta+T');
    await menu.waitFor();
    await page.keyboard.press('ControlOrMeta+T');
    assert.strictEqual(await menu.count(), 0);
  });
});
