import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { page, sharedApp } from './appFixtures';
import { waitFor } from '../helpers/fixtures';
import { wheelsByWholeRows } from './scrollProbes';
import { untilSettled } from './waits';
import { paneRows } from '../../shell/page/shortcutsList';
import {
  app as commanderApp,
  page as commanderPage,
  sharedCommanderApp,
} from './commanderAppFixtures';
import { commitRow } from './commitRows';
import { fileRow } from './fileRows';

const showingGroups = () =>
  commanderPage.evaluate(() => {
    const box = document.querySelector<HTMLElement>('.shortcuts-pane');
    const heading = box?.querySelector<HTMLElement>('.shortcuts-heading');
    if (!box || !heading) {
      return [];
    }
    const { top, bottom } = box.getBoundingClientRect();
    const below = top + heading.getBoundingClientRect().height;
    return [...box.querySelectorAll<HTMLElement>('.shortcuts-group')]
      .filter((group) =>
        [...group.querySelectorAll('.shortcut-row')].some((row) => {
          const place = row.getBoundingClientRect();
          return place.bottom > below + 1 && place.top < bottom - 1;
        }),
      )
      .map(
        (group) => group.querySelector('.shortcuts-heading')?.textContent ?? '',
      );
  });

suite('App', () => {
  sharedApp({});

  test('shows the shortcuts on F1 or ?, closing them on Esc or F1', async () => {
    const shortcuts = page.getByRole('dialog', { name: 'Shortcuts' });
    await page.keyboard.press('F1');
    await shortcuts.waitFor();
    await page.keyboard.press('Escape');
    await shortcuts.waitFor({ state: 'detached' });
    await page.keyboard.press('?');
    await shortcuts.waitFor();
    await page.keyboard.press('F1');
    await shortcuts.waitFor({ state: 'detached' });
  });

  test('opens the shortcuts on the diff while the diff has the focus, and on git while the commits have it', async () => {
    const shortcuts = page.getByRole('dialog', { name: 'Shortcuts' });
    const open = page.locator('.shortcuts-tool.open .shortcuts-tool-name');
    const opensOn = async (entry: string) => {
      await page.keyboard.press('F1');
      await shortcuts.waitFor();
      assert.strictEqual(await open.textContent(), entry);
      await page.keyboard.press('Escape');
      await shortcuts.waitFor({ state: 'detached' });
    };
    await commitRow(page, 'first').click();
    await opensOn('Git');
    await fileRow(page, /./, { kind: 'file' }).click();
    await page.locator('.diff-view .virtual-rows').click();
    await waitFor(
      () =>
        page.evaluate(
          () =>
            document.activeElement?.closest('.diff-view') !== null &&
            document.activeElement !== null,
        ),
      'the diff to have the focus',
    );
    await opensOn('Diff');
  });
});

suite('App commander', () => {
  sharedCommanderApp();

  test('scrolls the shortcuts on the wheel by whole rows, each notch coming to rest with a shortcut or a heading starting right below the heading stuck at the top, down and up alike, and at the end too', async () => {
    await commanderPage.keyboard.press('F1');
    const pane = commanderPage.locator('.shortcuts-pane');
    await pane.locator('.shortcuts-heading', { hasText: 'Archives' }).waitFor();
    await wheelsByWholeRows(commanderPage, pane, paneRows);
    await commanderPage.keyboard.press('F1');
    await pane.waitFor({ state: 'detached' });
  });

  test('lists the shortcuts of the commander beside the tools without left subsections, scrolling them only down in a small window, brings each group stepped to with ArrowDown and ArrowUp to the top, goes on to the next tool once the pane can scroll no further, and steps through Awake right after General, each shortcut one key cap a line high', async () => {
    const size = await commanderApp.evaluate(({ BrowserWindow }) => {
      const [window] = BrowserWindow.getAllWindows().toSorted(
        (a, b) => a.id - b.id,
      );
      const before = window?.getSize();
      window?.setSize(900, 600);
      return before;
    });
    await commanderPage.keyboard.press('F1');
    const pane = commanderPage.locator('.shortcuts-pane');
    await pane.locator('.shortcuts-heading', { hasText: 'Archives' }).waitFor();
    const topShown = async (first: string) =>
      (await showingGroups())[0] === first;
    const laidOut = await commanderPage.evaluate(() => {
      const scrollers = [
        ...document.querySelectorAll<HTMLElement>(
          '.shortcuts-pane, .shortcuts-tree',
        ),
      ];
      const heights = [
        ...document.querySelectorAll<HTMLElement>(
          '.shortcuts-pane .shortcut-combo',
        ),
      ].map((cap) => cap.getBoundingClientRect().height);
      const rows = [
        ...document.querySelectorAll<HTMLElement>(
          '.shortcuts-pane .shortcut-row',
        ),
      ].slice(0, 8);
      const lineHeight = parseFloat(
        getComputedStyle(
          document.querySelector('.shortcuts-pane') ?? document.body,
        ).lineHeight,
      );
      const box = document.querySelector<HTMLElement>('.shortcuts-pane');
      return {
        tall: rows.map((row) =>
          Math.abs(
            (row.querySelector('.shortcut-combo')?.getBoundingClientRect()
              .height ?? 0) - lineHeight,
          ),
        ),
        aligned: rows.map((row) => {
          const key = row.querySelector('.shortcut-combo kbd');
          const words = row.lastElementChild;
          if (!key || !words) {
            return Infinity;
          }
          const [keyLine = 0, wordsLine = 0] = [key, words].map((element) => {
            const marker = document.createElement('span');
            marker.style.cssText =
              'display: inline-block; width: 0; height: 0; vertical-align: baseline';
            element.prepend(marker);
            const top = marker.getBoundingClientRect().top;
            marker.remove();
            return top;
          });
          return Math.abs(keyLine - wordsLine);
        }),
        sideways: scrollers.filter(
          (scroller) => scroller.scrollWidth > scroller.clientWidth,
        ).length,
        down: box !== null && box.scrollHeight > box.clientHeight,
        heights: [Math.min(...heights), Math.max(...heights)],
        mice: document.querySelectorAll('.shortcuts-pane .mouse-icon').length,
        subsections: document.querySelectorAll('.shortcuts-group-link').length,
      };
    });
    const atFirst = await untilSettled(showingGroups, 'the groups in view', {
      accepted: (showing) => showing.length > 0,
    });
    await commanderPage.keyboard.press('ArrowDown');
    await waitFor(() => topShown('Listing'), 'Listing stepped to the top');
    await commanderPage.keyboard.press('ArrowDown');
    await waitFor(() => topShown('Filtering'), 'Filtering stepped to the top');
    const atFiltering = await pane.evaluate((element) => {
      const section = [
        ...element.querySelectorAll<HTMLElement>('[data-group]'),
      ].find((each) => each.dataset.group === 'commander/Filtering');
      return Math.abs(element.scrollTop - (section?.offsetTop ?? -1)) < 1;
    });
    await commanderPage.keyboard.press('ArrowUp');
    await waitFor(
      () => topShown('Listing'),
      'the group before to come to the top',
    );
    await pane.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await waitFor(
      async () => (await showingGroups()).at(-1) === 'Archives',
      'the last group shown at the end',
    );
    await commanderPage.keyboard.press('ArrowDown');
    await commanderPage
      .locator('.shortcuts-tool.open', { hasText: 'Git' })
      .waitFor();
    await commanderPage
      .locator('.shortcuts-tool', { hasText: 'Awake' })
      .click();
    await pane
      .locator('.shortcuts-empty', { hasText: 'This tool has no shortcuts.' })
      .waitFor();
    await commanderPage.keyboard.press('ArrowUp');
    await commanderPage
      .locator('.shortcuts-tool.open', { hasText: 'General' })
      .waitFor();
    await pane.evaluate((element) => {
      element.scrollTop = element.scrollHeight;
    });
    await commanderPage.keyboard.press('ArrowDown');
    await commanderPage
      .locator('.shortcuts-tool.open', { hasText: 'Awake' })
      .waitFor();
    await commanderPage.keyboard.press('ArrowDown');
    await commanderPage
      .locator('.shortcuts-tool.open', { hasText: 'Capture' })
      .waitFor();
    await commanderPage.keyboard.press('ArrowDown');
    await commanderPage
      .locator('.shortcuts-tool.open', { hasText: 'Sizer' })
      .waitFor();
    await commanderPage.keyboard.press('ArrowDown');
    await commanderPage
      .locator('.shortcuts-tool.open', { hasText: 'Terminal' })
      .waitFor();
    await waitFor(
      async () =>
        (await showingGroups()).join() ===
        'Clipboard,Zoom,Searching,Kept from the shell',
      'every group of the terminal to be shown',
    );
    const focused = await commanderPage.evaluate(() =>
      document.activeElement?.matches('.shortcuts-filter input'),
    );
    await commanderPage.keyboard.press('F1');
    await pane.waitFor({ state: 'detached' });
    await commanderApp.evaluate(
      ({ BrowserWindow }, [width, height]) => {
        BrowserWindow.getAllWindows()
          .toSorted((a, b) => a.id - b.id)[0]
          ?.setSize(width, height);
      },
      size ?? [1280, 800],
    );
    assert.strictEqual(laidOut.subsections, 0);
    assert.strictEqual(laidOut.sideways, 0, 'Something scrolls sideways');
    assert.ok(laidOut.down, 'The shortcuts fit without scrolling down');
    assert.ok(
      laidOut.tall.every((off) => off < 0.05),
      `The key caps are off the height of a line by ${laidOut.tall.join(', ')}`,
    );
    assert.ok(
      laidOut.aligned.every((off) => off < 0.05),
      `The keys stand off the baseline of their words by ${laidOut.aligned.join(', ')}`,
    );
    const [lowest = 0, highest = 0] = laidOut.heights;
    assert.ok(
      highest - lowest < 2,
      `The key caps are ${lowest} to ${highest} high`,
    );
    assert.ok(laidOut.mice > 0);
    assert.ok(atFirst.length > 1, atFirst.join());
    assert.strictEqual(atFirst[0], 'Moving around');
    assert.ok(
      atFiltering,
      'The group stepped to is not at the top of the pane',
    );
    assert.ok(focused, 'The filter lost the keyboard');
  });

  test('stands the mouse of a key done with it in the middle of the capitals of its key, whatever its font, as it stood in the middle of its small letters, more than a pixel low beside the word after it', async () => {
    await commanderPage.keyboard.press('F1');
    const pane = commanderPage.locator('.shortcuts-pane');
    await pane.locator('kbd.pointer .mouse-icon').first().waitFor();
    const off = await pane.evaluate((element) =>
      [...element.querySelectorAll<HTMLElement>('kbd.pointer')].map((key) => {
        const line = document.createElement('span');
        line.style.cssText =
          'display: inline-block; width: 0; height: 0; vertical-align: baseline';
        key.append(line);
        const baseline = line.getBoundingClientRect().bottom;
        line.remove();
        const { fontWeight, fontSize, fontFamily } = getComputedStyle(key);
        const context = document.createElement('canvas').getContext('2d');
        if (!context) {
          return Number.NaN;
        }
        context.font = `${fontWeight} ${fontSize} ${fontFamily}`;
        const capitals = context.measureText('H').actualBoundingBoxAscent;
        const mouse = key.querySelector('.mouse-icon')?.getBoundingClientRect();
        return mouse
          ? (mouse.top + mouse.bottom) / 2 - (baseline - capitals / 2)
          : Number.NaN;
      }),
    );
    await commanderPage.keyboard.press('F1');
    await pane.waitFor({ state: 'detached' });
    assert.ok(off.length > 0);
    assert.deepStrictEqual(
      off.filter((by) => !(Math.abs(by) < 0.6)),
      [],
      `The mice stand ${off.join()} pixels below the middle of the capitals`,
    );
  });
});
