import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication } from 'playwright-core';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { viewerRows } from './cellsSeen';
import { wheelsByWholeRows } from './scrollProbes';
import { barOf, barParts } from './scrollbarsShown';
import { menuRows } from '../../lib/page/menuControls';
import {
  opened,
  app,
  page,
  right,
  rowNames,
  selected,
  select,
  sharedCommanderApp,
  textOnClipboard,
  onClipboard,
} from './commanderAppFixtures';
import { rounded } from './rounding';
import { clickLine, untilLines } from './commanderRows';
import { closeOrKill, launchApp, within } from './appLaunch';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { windowsMenus } from './windowsMenus';

const focusIn = (selector: string) =>
  page.evaluate(
    (wanted) => Boolean(document.activeElement?.closest(wanted)),
    selector,
  );

const choose = async (menu: string, item: string) => {
  await page.locator(menu).locator('.menu-button-trigger').click();
  await page.locator(menu).locator(item).first().click();
};

const languageMenu = '.viewer .language-button .menu';

const thumbHeld = () =>
  page.evaluate(() => {
    const thumb = document.querySelector<HTMLElement>(
      '.scrollbar-cover.vertical.shown .scrollbar-thumb',
    );
    if (thumb === null || thumb.hidden) {
      return undefined;
    }
    const { top, height } = thumb.getBoundingClientRect();
    return { top, height };
  });

const closeLanguageMenu = async (file: string) => {
  if (await page.locator(languageMenu).isVisible()) {
    await page.keyboard.press('Escape');
    await page.locator(languageMenu).waitFor({ state: 'detached' });
  }
  if (await page.locator('.viewer').isVisible()) {
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
  }
  fs.rmSync(path.join(opened, file));
  await waitFor(
    async () => !(await rowNames()).includes(file),
    `${file} to be gone from the list`,
  );
};

const withWindowsMenu = async (
  row: RegExp,
  inspect: (menu: unknown) => Promise<void>,
) => {
  const { shown, post } = await windowsMenus();
  const clicking = clickLine(page, right(), row, {
    button: 'right',
    modifiers: ['Shift'],
  }).catch(() => undefined);
  try {
    await waitFor(() => shown() !== null, 'the menu of Windows');
    await inspect(shown());
  } finally {
    await waitFor(() => {
      const open = shown();
      if (open !== null) {
        post(open, 0x100, 0x1b);
      }
      return open === null;
    }, 'the menu of Windows to close');
    await clicking;
  }
};

const listed = async (name: string, make: (file: string) => void) => {
  make(path.join(opened, name));
  await waitFor(
    async () => (await rowNames()).includes(name),
    `${name} to be listed`,
  );
};

const filesOnClipboard = async () =>
  (await onClipboard()).map((each) => fs.realpathSync.native(each));

const withMenuOpen = async (
  end: (app: ElectronApplication) => Promise<void>,
) => {
  const folder = tempFolder('menu-quit');
  const profile = path.join(folder, 'profile');
  const shownFolder = path.join(folder, 'listed');
  fs.mkdirSync(profile, { recursive: true });
  fs.mkdirSync(shownFolder, { recursive: true });
  fs.writeFileSync(path.join(shownFolder, 'one.txt'), 'one');
  fs.writeFileSync(
    path.join(profile, 'state.json'),
    JSON.stringify({
      tabs: [{ id: '1', tool: 'commander', root: shownFolder }],
      activeTab: '1',
    }),
  );
  const { shown } = await windowsMenus();
  const quitting = await launchApp(profile);
  try {
    const window = await quitting.firstWindow();
    const pane = window.locator('.commander-pane').nth(1);
    await untilLines(pane);
    const clicking = clickLine(window, pane, /^one\s*txt/, {
      button: 'right',
      modifiers: ['Shift'],
    }).catch(() => undefined);
    await waitFor(() => shown() !== null, 'the menu of Windows');
    await end(quitting);
    await clicking;
    assert.strictEqual(shown(), null);
  } finally {
    await closeOrKill(quitting).catch(() => undefined);
    removeFolder(folder);
  }
};

suite('App commander', () => {
  sharedCommanderApp();

  test('opens the menu of the folder each part of the path of a side is on with a right click on the part, the one the commander shows its items in, over the scrollbars, copying its whole path', async () => {
    const parts = right().locator('.commander-path .path-part');
    const pathMenu = page.locator('.path-menu');
    const offers = (name: string) =>
      pathMenu.getByRole('menuitem', { name }).count();
    await parts.first().click({ button: 'right' });
    await pathMenu.waitFor();
    assert.strictEqual(await offers(strings.commander.copyPath), 1);
    await page.keyboard.press('Escape');
    await pathMenu.waitFor({ state: 'detached' });

    await parts.last().click({ button: 'right' });
    await pathMenu.waitFor();
    await pathMenu
      .getByRole('menuitem', { name: strings.commander.copyPath })
      .click();
    await pathMenu.waitFor({ state: 'detached' });
    await waitFor(
      async () => (await textOnClipboard()) === opened,
      'the path of the folder shown to be on the clipboard',
    );
  });

  test('hands the focus to the list of a side once a bookmark is chosen with the pointer from the menu Ctrl+D opens from the Go to button of its bar, and to the text of a file viewed once an encoding or a language is, so their keys work at once', async () => {
    const inList = '.commander-pane:nth-child(2) .column-body';
    await select('notes');

    const chosen: boolean[] = [];
    const addOrRemove = page.locator('.menu-item', {
      hasText: new RegExp(
        `^(${strings.commander.addBookmark}|${strings.commander.removeBookmark})$`,
      ),
    });
    const toggleBookmark = async () => {
      await page.keyboard.press('Control+d');
      await addOrRemove.click();
      return focusIn(inList);
    };
    chosen.push(await toggleBookmark(), await toggleBookmark());

    await page.keyboard.press('F3');
    await page.locator(viewerRows).first().waitFor();
    await choose('.viewer-encoding', '.menu-item[aria-checked="true"]');
    chosen.push(await focusIn('.viewer-body'));
    await choose('.viewer .language-button', '.menu-item[aria-checked="true"]');
    chosen.push(await focusIn('.viewer-body'));

    assert.deepStrictEqual(chosen, [true, true, true, true]);
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
  });

  test('runs the scrollbar of the language menu down the whole menu inside its edge, beside its filter too, rounding its ends as the menu rounds its corners inside its edge once the app has a radius, its thumb at the end of its track at the last language and back at its start at the first', async () => {
    fs.writeFileSync(path.join(opened, 'menu.ts'), 'const a = 1;');
    await rounded(page);
    try {
      await select('menu');
      await page.keyboard.press('F3');
      await page.locator(viewerRows).first().waitFor();
      await page.keyboard.press('l');
      const menu = page.locator(languageMenu);
      await menu.waitFor();
      const { box } = await barOf(page, languageMenu, 'vertical');
      const placed = await menu.evaluate((element) => {
        const filter = element.querySelector('.search-bar');
        if (filter === null) {
          return undefined;
        }
        const style = getComputedStyle(element);
        const edge = element.getBoundingClientRect();
        const filtered = filter.getBoundingClientRect();
        const border = parseFloat(style.borderTopWidth);
        return {
          top: edge.top + border,
          right: edge.right - border,
          bottom: edge.bottom - border,
          filter: { top: filtered.top, right: filtered.right },
          corners: [
            parseFloat(style.borderTopRightRadius) - border,
            parseFloat(style.borderBottomRightRadius) - border,
          ],
          rounds: [
            parseFloat(style.getPropertyValue('--scrollbar-round-start')),
            parseFloat(style.getPropertyValue('--scrollbar-round-end')),
          ],
        };
      });
      assert.ok(placed, 'the language menu has no filter');
      const subpixel = 0.5;
      assert.deepStrictEqual(
        {
          top: Math.round(box.top - placed.top) + 0,
          right: Math.round(placed.right - box.left - box.width) + 0,
          bottom: Math.round(placed.bottom - box.top - box.height) + 0,
          besideFilter:
            box.top <= placed.filter.top + subpixel &&
            placed.filter.right <= box.left + subpixel,
          rounds: placed.rounds,
        },
        {
          top: 0,
          right: 0,
          bottom: 0,
          besideFilter: true,
          rounds: placed.corners,
        },
        JSON.stringify({ box, placed }),
      );
      assert.ok(
        placed.corners.every((corner) => corner > 0),
        JSON.stringify(placed),
      );

      let last: unknown;
      const thumbAt = async () => {
        const { start, end, thumb } = await barParts(page, box, 'vertical');
        assert.ok(thumb, 'the scrollbar of the language menu has no thumb');
        const at = {
          fromStart: thumb.top - start.top - start.height,
          fromEnd: end.top - thumb.top - thumb.height,
        };
        last = {
          ...at,
          thumb,
          end,
          scroll: await menu.evaluate((element) => ({
            top: element.scrollTop,
            height: element.scrollHeight,
            client: element.clientHeight,
            box: element.getBoundingClientRect().height,
            ratio: devicePixelRatio,
          })),
        };
        return at;
      };
      const measured = (error: unknown): never => {
        throw new Error(`${String(error)}: ${JSON.stringify(last)}`, {
          cause: error,
        });
      };
      const top = await thumbAt();
      assert.ok(Math.abs(top.fromStart) <= subpixel, JSON.stringify(top));
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('End');
      await waitFor(
        async () => Math.abs((await thumbAt()).fromEnd) <= subpixel,
        'the thumb at the end of its track',
      ).catch(measured);
      await page.keyboard.press('Home');
      await waitFor(
        async () => Math.abs((await thumbAt()).fromStart) <= subpixel,
        'the thumb back at the start of its track',
      ).catch(measured);
    } finally {
      await closeLanguageMenu('menu.ts');
    }
  });

  test('scrolls the language menu on the wheel by whole languages, each notch coming to rest with a language starting right below its filter, down and up alike, and at its end too', async () => {
    fs.writeFileSync(path.join(opened, 'wheel.ts'), 'const a = 1;');
    await select('wheel');
    await page.keyboard.press('F3');
    await page.locator(viewerRows).first().waitFor();
    await page.keyboard.press('l');
    const menu = page.locator('.viewer .language-button .menu');
    await menu.waitFor();
    await wheelsByWholeRows(page, menu, menuRows);
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'detached' });
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
    fs.rmSync(path.join(opened, 'wheel.ts'));
    await waitFor(
      async () => !(await rowNames()).includes('wheel.ts'),
      'wheel.ts to be gone from the list',
    );
  });

  test('scrolls the language menu to where its track is pressed, the thumb centered there and following the pointer while held as near as the whole languages it scrolls by let it, without choosing the language under it or selecting text', async () => {
    fs.writeFileSync(path.join(opened, 'track.ts'), 'const a = 1;');
    try {
      await select('track');
      await page.keyboard.press('F3');
      await page.locator(viewerRows).first().waitFor();
      const label = page.locator('.viewer .language-button .menu-button-label');
      const language = await label.textContent();
      await page.keyboard.press('l');
      const menu = page.locator(languageMenu);
      await menu.waitFor();
      const { box } = await barOf(page, languageMenu, 'vertical');
      const { start, end, thumb: top } = await barParts(page, box, 'vertical');
      assert.ok(top, 'the scrollbar of the language menu has no thumb');
      const x = box.left + box.width / 2;
      const trackTop = start.top + start.height;
      const trackBottom = end.top;
      const rowOnTrack = await menu.evaluate(
        (element, room) =>
          ((element.querySelector('.menu-entry')?.getBoundingClientRect()
            .height ?? 0) *
            room) /
          (element.scrollHeight - element.clientHeight),
        trackBottom - trackTop - top.height,
      );
      const centered = async (y: number) => {
        const thumb = await thumbHeld();
        return (
          thumb !== undefined &&
          Math.abs(thumb.top + thumb.height / 2 - y) <= Math.max(1, rowOnTrack)
        );
      };

      const middle = (trackTop + trackBottom) / 2;
      await page.mouse.move(x, middle);
      await page.mouse.down();
      try {
        await waitFor(
          () => centered(middle),
          'the thumb centered where pressed',
        );
        const lower = trackTop + ((trackBottom - trackTop) * 3) / 4;
        await page.mouse.move(x, lower, { steps: 5 });
        await waitFor(() => centered(lower), 'the thumb following the pointer');
      } finally {
        await page.mouse.up();
      }
      await page.mouse.click(x, trackTop + 2);
      await waitFor(
        async () => (await menu.evaluate((element) => element.scrollTop)) === 0,
        'the menu back at its start, where its thumb started',
      );

      assert.strictEqual(await menu.count(), 1);
      assert.strictEqual(
        await page.evaluate(() => getSelection()?.toString() ?? ''),
        '',
      );
      await page.keyboard.press('Escape');
      await menu.waitFor({ state: 'detached' });
      assert.strictEqual(await label.textContent(), language);
    } finally {
      await closeLanguageMenu('track.ts');
    }
  });

  test.skipIf(process.platform !== 'win32')(
    'shows the menu of the app for a file right-clicked, selecting it, for the folder shown on .., and for the file selected on Shift+F10, the menu of Windows from its last item or straight away on Shift and a right click, with the commands Explorer shows, and goes on once that menu is closed',
    async () => {
      const file = path.join(opened, 'menu.txt');
      fs.writeFileSync(file, 'menu\n');
      await waitFor(
        async () => (await rowNames()).includes('menu.txt'),
        'the file to be listed',
      );
      const { default: koffi } = await import('koffi');
      const user32 = koffi.load('user32.dll');
      const findWindow = user32.func(
        'void *FindWindowExW(void *parent, void *after, const char16_t *className, const char16_t *title)',
      );
      const visible = user32.func('bool IsWindowVisible(void *window)');
      const sendMessage = user32.func(
        'intptr_t SendMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
      );
      const postMessage = user32.func(
        'bool PostMessageW(void *window, uint32_t message, uintptr_t w, intptr_t l)',
      );
      const itemCount = user32.func('int GetMenuItemCount(intptr_t menu)');
      const shown = (): unknown => {
        for (
          let menu: unknown = findWindow(null, null, '#32768', null);
          menu !== null;
          menu = findWindow(null, menu, '#32768', null)
        ) {
          if (visible(menu) === true) {
            return menu;
          }
        }
        return null;
      };
      const appMenu = page.locator('.context-menu');
      const appMenuItems = () =>
        appMenu
          .locator('.menu-item:not(:disabled)')
          .evaluateAll((items) => items.map((item) => item.textContent ?? ''));
      const keyCaps = () => appMenu.locator('kbd').count();
      const closeWindowsMenu = async (closing: string) => {
        postMessage(shown(), 0x100, 0x1b, 0);
        await waitFor(() => shown() === null, closing);
      };
      const menuRow = /^menu\s*txt/;
      try {
        await clickLine(page, right(), menuRow, { button: 'right' });
        await appMenu.waitFor();
        assert.match(await selected(), /menu/);
        assert.deepStrictEqual(await appMenuItems(), [
          strings.commander.openWithSystem,
          strings.commander.openWithSevenZip,
          strings.commander.openWithViewer,
          strings.commander.openWithDiff,
          strings.commander.openWithEditor,
          strings.commander.copyPath,
          strings.commander.showMoreOptions,
        ]);
        assert.strictEqual(await keyCaps(), 0);
        const choosing = appMenu
          .getByRole('menuitem', {
            name: strings.commander.showMoreOptions,
            exact: true,
          })
          .click();
        await waitFor(() => shown() !== null, 'the menu of Windows');
        assert.ok(Number(itemCount(sendMessage(shown(), 0x1e1, 0, 0))) > 3);
        await closeWindowsMenu('the menu to close');
        await choosing;
        await appMenu.waitFor({ state: 'detached' });

        await clickLine(page, right(), /^/, { button: 'right' });
        await appMenu.waitFor();
        assert.strictEqual(
          (await appMenuItems()).at(0),
          strings.commander.openWithSystem,
        );
        await page.keyboard.press('Escape');
        await appMenu.waitFor({ state: 'detached' });

        const clicking = clickLine(page, right(), menuRow, {
          button: 'right',
          modifiers: ['Shift'],
        });
        await waitFor(
          () => shown() !== null,
          'the menu of Windows on Shift and a right click',
        );
        await closeWindowsMenu('the menu to close again');
        await clicking;
        assert.strictEqual(await appMenu.count(), 0);

        await page.keyboard.press('Shift+F10');
        await appMenu.waitFor();
        assert.deepStrictEqual(await appMenuItems(), [
          strings.commander.openWithSystem,
          strings.commander.openWithSevenZip,
          strings.commander.openWithViewer,
          strings.commander.openWithDiff,
          strings.commander.openWithEditor,
          strings.commander.copyPath,
          strings.commander.showMoreOptions,
        ]);
        await page.keyboard.press('Escape');
        await appMenu.waitFor({ state: 'detached' });
        assert.strictEqual(await app.evaluate(() => 'answering'), 'answering');
      } finally {
        const open = shown();
        if (open !== null) {
          postMessage(open, 0x10, 0, 0);
        }
        fs.rmSync(file);
      }
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'keeps the app running and answering while the menu of Windows is open, though what a window runs then throws, as the loop of that menu ran on the main thread on the stack of koffi, where V8 ended the app with 0xFFFF7003 at the first exception thrown, caught or not',
    async () => {
      const file = path.join(opened, 'thrown.txt');
      fs.writeFileSync(file, 'thrown\n');
      await waitFor(
        async () => (await rowNames()).includes('thrown.txt'),
        'the file to be listed',
      );
      const { default: koffi } = await import('koffi');
      const user32 = koffi.load('user32.dll');
      const setWindowPos = user32.func(
        'bool SetWindowPos(void *window, void *after, int x, int y, int width, int height, uint32_t flags)',
      );
      const windowRect = user32.func(
        'bool GetWindowRect(void *window, _Out_ int32_t *rect)',
      );
      const { shown, post } = await windowsMenus();
      const sizeOf = (window: unknown) => {
        const rect = [0, 0, 0, 0];
        windowRect(window, rect);
        const [left = 0, top = 0, end = 0, bottom = 0] = rect;
        return { width: end - left, height: bottom - top };
      };
      const counter = 'resizesCounted';
      const handle = await app.evaluate(({ BrowserWindow }, key) => {
        const window = BrowserWindow.getAllWindows().find((each) =>
          each.isVisible(),
        );
        const counted = { calls: 0, throwing: true };
        Reflect.set(globalThis, key, counted);
        window?.on('resize', () => {
          if (counted.throwing) {
            counted.calls += 1;
            try {
              throw new Error('thrown in a resize');
            } catch {}
          }
        });
        return [...(window?.getNativeWindowHandle() ?? [])];
      }, counter);
      const window: unknown = koffi.decode(Buffer.from(handle), 'void *');
      const before = sizeOf(window);
      let clicking: Promise<void> | undefined;
      try {
        clicking = clickLine(page, right(), /^thrown\s*txt/, {
          button: 'right',
          modifiers: ['Shift'],
        });
        await waitFor(() => shown() !== null, 'the menu of Windows');
        setWindowPos(
          window,
          null,
          0,
          0,
          before.width - 37,
          before.height - 13,
          0x0002 | 0x0004 | 0x0010 | 0x4000,
        );
        await waitFor(
          () => sizeOf(window).width !== before.width,
          'the window resized while the menu is open',
        );
        await waitFor(
          async () =>
            (await app.evaluate((_, key) => {
              const counted: unknown = Reflect.get(globalThis, key);
              const called: unknown =
                typeof counted === 'object' && counted !== null
                  ? Reflect.get(counted, 'calls')
                  : undefined;
              return typeof called === 'number' ? called : 0;
            }, counter)) > 0,
          'the app to run what the window resized runs, the menu still open',
        );
        assert.notStrictEqual(shown(), null);
        post(shown(), 0x100, 0x1b);
        await waitFor(() => shown() === null, 'the menu to close');
        await clicking;
      } finally {
        const open = shown();
        if (open !== null) {
          post(open, 0x10, 0);
        }
        await clicking?.catch(() => undefined);
        await app
          .evaluate((_, key) => {
            const counted: unknown = Reflect.get(globalThis, key);
            if (typeof counted === 'object' && counted !== null) {
              Reflect.set(counted, 'throwing', false);
            }
          }, counter)
          .catch(() => undefined);
        fs.rmSync(file);
      }
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'copies a file from the menu of Windows onto the clipboard, keeping it there once the thread of the menu ends, and offers to paste files into a folder from its menu of Windows, as the shell copies and pastes through OLE, which the thread of that menu has to set up as the main thread had',
    async () => {
      const {
        itemsOf,
        choose: pick,
        shown,
        threadWindow,
        post,
      } = await windowsMenus();
      const file = path.join(opened, 'copied.txt');
      const folder = path.join(opened, 'pasted');
      await listed('copied.txt', (at) => fs.writeFileSync(at, 'copied'));
      const longFile = fs.realpathSync.native(file);
      await listed('pasted', (at) => fs.mkdirSync(at));
      try {
        await app.evaluate(({ clipboard }) => clipboard.clear());
        await withWindowsMenu(/^copied\s*txt/, async (menu) => {
          const copy = itemsOf(menu).findIndex((item) => item.text === 'Copy');
          assert.ok(copy !== -1, JSON.stringify(itemsOf(menu)));
          pick(menu, copy, 0x0d);
          await waitFor(() => shown() === null, 'Copy to be chosen');
        });
        await waitFor(
          async () => (await filesOnClipboard()).join() === longFile,
          'the file copied to be on the clipboard',
        );
        await withWindowsMenu(/^\[pasted\]/, async (menu) => {
          assert.deepStrictEqual(
            itemsOf(menu).find((item) => item.text === 'Paste'),
            { text: 'Paste', enabled: true },
          );
        });
        const control = threadWindow();
        assert.notStrictEqual(control, null);
        post(control, 0x8002, 0);
        await waitFor(
          () => threadWindow() === null,
          'the thread of the menu to end',
        );
        assert.deepStrictEqual(await filesOnClipboard(), [longFile]);
      } finally {
        fs.rmSync(file);
        fs.rmSync(folder, { recursive: true });
      }
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'fills in a submenu of the menu of Windows as it opens, as Send to, through the menu of the shell, which draws and fills its submenus as the window of the menu asks',
    async () => {
      const { itemsOf, choose: pick, allShown } = await windowsMenus();
      await listed('sent.txt', (at) => fs.writeFileSync(at, 'sent'));
      try {
        await withWindowsMenu(/^sent\s*txt/, async (menu) => {
          const sendTo = itemsOf(menu).findIndex(
            (item) => item.text === 'Send to',
          );
          assert.ok(sendTo !== -1, JSON.stringify(itemsOf(menu)));
          pick(menu, sendTo, 0x27);
          await waitFor(
            () => allShown().length === 2,
            'the submenu Send to to open',
          );
          const submenu = allShown().find((each) => each !== menu);
          await waitFor(
            () => itemsOf(submenu).length > 1,
            'Send to to be filled in',
          );
          assert.ok(
            itemsOf(submenu).some(
              (item) => item.text === 'Desktop (create shortcut)',
            ),
            JSON.stringify(itemsOf(submenu)),
          );
        });
      } finally {
        fs.rmSync(path.join(opened, 'sent.txt'));
      }
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'shows a menu of Windows asked while another is open once that one closes, as the thread of the menu takes one ask at a time',
    async () => {
      const { shown, post } = await windowsMenus();
      await listed('first.txt', (at) => fs.writeFileSync(at, 'first'));
      await listed('second.txt', (at) => fs.writeFileSync(at, 'second'));
      const clicks: Promise<unknown>[] = [];
      try {
        clicks.push(
          clickLine(page, right(), /^first\s*txt/, {
            button: 'right',
            modifiers: ['Shift'],
          }).catch(() => undefined),
        );
        await waitFor(() => shown() !== null, 'the first menu of Windows');
        const first = shown();
        clicks.push(
          clickLine(page, right(), /^second\s*txt/, {
            button: 'right',
            modifiers: ['Shift'],
          }).catch(() => undefined),
        );
        await clicks[1];
        post(first, 0x100, 0x1b);
        await waitFor(
          () => shown() !== null && shown() !== first,
          'the second menu of Windows',
        );
        post(shown(), 0x100, 0x1b);
        await waitFor(() => shown() === null, 'the second menu to close');
        assert.strictEqual(await app.evaluate(() => 'answering'), 'answering');
      } finally {
        const open = shown();
        if (open !== null) {
          post(open, 0x10, 0);
        }
        await Promise.all(clicks);
        fs.rmSync(path.join(opened, 'first.txt'));
        fs.rmSync(path.join(opened, 'second.txt'));
      }
    },
  );

  test.skipIf(process.platform !== 'win32')(
    'shows the menu of Windows again once its thread has ended, as a thread that ended left its classes of windows behind with procedures that were gone, which the next thread then used',
    async () => {
      const { threadWindow, post } = await windowsMenus();
      await listed('again.txt', (at) => fs.writeFileSync(at, 'again'));
      try {
        await withWindowsMenu(/^again\s*txt/, () => Promise.resolve());
        const control = threadWindow();
        assert.notStrictEqual(control, null);
        post(control, 0x8002, 0);
        await waitFor(
          () => threadWindow() === null,
          'the thread of the menu to end',
        );
        await withWindowsMenu(/^again\s*txt/, () => Promise.resolve());
        assert.strictEqual(await app.evaluate(() => 'answering'), 'answering');
      } finally {
        fs.rmSync(path.join(opened, 'again.txt'));
      }
    },
  );
});

suite('App closing with the menu of Windows open', () => {
  test.skipIf(process.platform !== 'win32')(
    'quits while the menu of Windows is open, closing it, as the loop of that menu held the app from quitting until it was closed',
    () => withMenuOpen((quitting) => closeOrKill(quitting)),
  );

  test.skipIf(process.platform !== 'win32')(
    'ends on app.exit while the menu of Windows is open, closing it, as no will-quit comes then, and Node waits for every worker thread before it ends',
    () =>
      withMenuOpen(async (quitting) => {
        const ended = new Promise<number | null>((resolve) => {
          quitting.process().once('exit', resolve);
        });
        await quitting
          .evaluate(({ app: electron }) => {
            setTimeout(() => electron.exit(0), 0);
          })
          .catch(() => undefined);
        assert.strictEqual(await within(ended, 'the app to end'), 0);
      }),
  );
});
