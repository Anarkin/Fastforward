import { pathMenuItem } from './pathMenuItems';
import * as assert from 'node:assert';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { closeOrKill, launchApp } from './appLaunch';
import { gridLines, gridRuler } from './gridLines';
import { barOf, barParts, drawnBarWidth } from './scrollbarsShown';
import { defaultSettings, waitFor } from '../helpers/fixtures';
import { waitForFocus } from './waits';
import { writeSettings } from './settingsWritten';
import {
  textOn,
  colorsOf,
  rowTexts,
  runInTerminal,
  terminalDrawn,
  terminalRows,
  terminalShot,
  waitForRow,
  type Color,
} from './terminalSeen';
import { untilSettled } from './waits';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

const hundredLines =
  process.platform === 'win32'
    ? '1..100 | % { "line$_" }'
    : 'for i in $(seq 1 100); do echo line$i; done';

const shell =
  process.platform === 'win32'
    ? { shell: '', shellArgs: ['-NoLogo', '-NoProfile'] }
    : { shell: '/bin/bash', shellArgs: ['--norc', '--noprofile'] };

const cursorBlue: Color = [0, 102, 204];

const whiterThanForeground = 224;

const square = '■';

const settingsWith = (smooth: boolean) => ({
  scrolling: { wheelRows: 2, smooth },
  tools: { terminal: shell },
});

function luminance(color: Color): number {
  const [red = 0, green = 0, blue = 0] = color.map((channel) => {
    const value = channel / 255;
    return value <= 0.039_28 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(foreground: Color, background: Color): number {
  const [darker, lighter] = [
    luminance(foreground),
    luminance(background),
  ].toSorted((a, b) => a - b);
  return ((lighter ?? 0) + 0.05) / ((darker ?? 0) + 0.05);
}

function runningWith(marker: string): number {
  if (process.platform === 'win32') {
    const counted = execFileSync(
      'powershell.exe',
      [
        '-NoProfile',
        '-Command',
        `@(Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and $_.CommandLine -like '*${marker}*' }).Count`,
      ],
      { encoding: 'utf8' },
    );
    return Number(counted.trim());
  }
  return execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8' })
    .split('\n')
    .filter((line) => line.includes(marker)).length;
}

function sameFolder(told: string, expected: string): boolean {
  if (!fs.existsSync(told)) {
    return false;
  }
  const [real, wanted] = [told, expected].map((each) =>
    fs.realpathSync.native(each),
  );
  return process.platform === 'win32'
    ? real?.toLowerCase() === wanted?.toLowerCase()
    : real === wanted;
}

let folder: string;
let profile: string;
let app: ElectronApplication;
let page: Page;

const rows = () => terminalRows(page);

const rowShown = (matches: (row: string) => boolean, what: string) =>
  waitForRow(page, matches, what);

const run = (command: string) => runInTerminal(page, command);

const barsIn = async () => {
  const shot = await terminalShot(page);
  return shot.seen.rows.flatMap((cells, row) => {
    const column = cells.lastIndexOf('|');
    return column === -1
      ? []
      : [
          {
            column,
            drawn: colorsOf(shot, shot.cell(row, column)).join(' '),
          },
        ];
  });
};

const squares = (row: string) => row === square.repeat(4);

suite('Terminal', () => {
  beforeAll(async () => {
    folder = tempFolder('terminal');
    profile = path.join(folder, 'profile');
    const work = path.join(folder, 'work');
    fs.mkdirSync(profile, { recursive: true });
    fs.mkdirSync(work);
    fs.writeFileSync(path.join(work, 'marker-file.txt'), '');
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'terminal', root: work }],
        activeTab: '1',
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify(settingsWith(true)),
    );
    app = await launchApp(profile, {
      before: ['--force-color-profile=srgb'],
    });
    page = await app.firstWindow();
    await terminalDrawn(page);
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('draws what a program prints on the grid the viewer and the diff draw text on, an emoji joined from several code points or asked for by a selector two cells, so the same text lines up alike everywhere, to the pixel', async () => {
    fs.writeFileSync(
      path.join(folder, 'work', 'grid.txt'),
      `${gridLines.join('\n')}\n`,
    );
    await run(
      process.platform === 'win32'
        ? 'Clear-Host; Get-Content -Encoding utf8 grid.txt'
        : 'clear; cat grid.txt',
    );
    const bars = await untilSettled(barsIn, 'every line of the grid', {
      accepted: (found) => found.length === gridLines.length,
    });
    const [ruler] = bars;
    assert.ok(ruler);
    assert.ok(new Set(ruler.drawn.split(' ')).size > 1);
    assert.deepStrictEqual(
      bars.map(({ column, drawn }) => [column, drawn === ruler.drawn]),
      gridLines.map(() => [gridRuler.indexOf('|'), true]),
    );
  });

  test('runs a shell in the folder of its tab, showing what it prints', async () => {
    await run('echo echo-ok');
    await rowShown((row) => row === 'echo-ok', 'the echo');
    await run('ls');
    await rowShown((row) => row.includes('marker-file.txt'), 'the listing');
  });

  test('searches the output on Ctrl+Shift+F in a search floating over the terminal, coloring every match and the current one in the blue of the cursor with its white text, counting them and stepping through them on Enter, and gives the keyboard back to the shell on Escape, the matches no longer colored', async () => {
    await run('echo needle-one needle-two needle-three');
    await rowShown(
      (row) =>
        row === 'needle-three' ||
        (row.startsWith('needle-one') && row.endsWith('needle-three')),
      'the needles',
    );
    await page.keyboard.press('ControlOrMeta+Shift+F');
    const box = page.locator('.terminal .floating-search .search-box-input');
    await box.waitFor();
    await box.fill('needle-');
    const shown = async () => {
      const current = textOn(await terminalShot(page), cursorBlue);
      return {
        count: await page
          .locator('.terminal .floating-search .search-count')
          .evaluateAll((counts) => counts[0]?.textContent),
        colored: await page
          .locator('.terminal-screen .xterm-decoration')
          .count(),
        current: current.text,
        white: current.colors.some(([, , blue]) => blue > whiterThanForeground),
      };
    };
    const found = await untilSettled(shown, 'the needles found');
    await box.press('Enter');
    const stepped = await untilSettled(shown, 'the next needle');
    await box.press('Escape');
    await page.locator('.terminal .floating-search').waitFor({
      state: 'detached',
    });
    const closed = await untilSettled(shown, 'the needles no longer colored');
    assert.deepStrictEqual(
      {
        found: { ...found, colored: found.colored >= 6 },
        stepped: stepped.count,
        closed: { colored: closed.colored, current: closed.current },
        shell: await page.evaluate(() =>
          document.activeElement?.classList.contains('xterm-helper-textarea'),
        ),
      },
      {
        found: {
          count: '1 of 6',
          colored: true,
          current: 'needle-',
          white: true,
        },
        stepped: '2 of 6',
        closed: { colored: 0, current: '' },
        shell: true,
      },
    );
  });

  test('scrolls back the rows of the setting for each notch of the wheel, at once and gliding there as the settings say, coming to rest on the same rows either way', async () => {
    await run(hundredLines);
    await rowShown((row) => row === 'line100', 'the last line');
    for (const smooth of [false, true]) {
      await writeSettings(page, profile, settingsWith(smooth));
      await terminalDrawn(page);
      await rowShown((row) => /^line\d+$/.test(row), 'the lines again');
      const before = await rows();
      await page.locator('.terminal-screen').hover();
      await page.mouse.wheel(0, -100);
      const expected = JSON.stringify(before.slice(0, before.length - 2));
      await waitFor(
        async () => JSON.stringify((await rows()).slice(2)) === expected,
        `the terminal to scroll back two rows, gliding ${String(smooth)}`,
      );
    }
  });

  test('scrolls back as many rows as the wheel and the buttons of its scrollbar ask for while it glides, each starting where the glide before it was going rather than where it had come to, as two notches of two rows turned one after the other scrolled back three, and a press of a button right after a notch one', async () => {
    await page.locator('.terminal-screen').hover();
    await page.mouse.wheel(0, 1000);
    const last = await untilSettled(
      rows,
      'the terminal to rest on its last lines',
    );
    const backBy = async (lines: number, what: string) => {
      const expected = JSON.stringify(last.slice(0, last.length - lines));
      await waitFor(
        async () => JSON.stringify((await rows()).slice(lines)) === expected,
        what,
      );
    };
    await page.mouse.wheel(0, -100);
    await page.mouse.wheel(0, -100);
    await backBy(4, 'two notches to scroll back four rows');
    const { box } = await barOf(
      page,
      '.terminal-panel .scroll-proxy.vertical',
      'vertical',
    );
    const { start } = await barParts(page, box, 'vertical');
    await page.mouse.wheel(0, -100);
    await page.mouse.click(
      start.left + start.width / 2,
      start.top + start.height / 2,
    );
    await backBy(
      7,
      'a notch and a press of the button to scroll back three more',
    );
  });

  test('gives the terminal the scrollbar every tool has, beside its screen, the lines scrolled off the top making its thumb: a press of the button at its top scrolls a line back, and a press of its track to where the pointer is', async () => {
    const { box } = await barOf(
      page,
      '.terminal-panel .scroll-proxy.vertical',
      'vertical',
    );
    const parts = await barParts(page, box, 'vertical');
    assert.ok(parts.thumb);
    await page.mouse.wheel(0, 100);
    const below = await untilSettled(
      rows,
      'the terminal to rest after the wheel',
    );
    await page.mouse.click(
      parts.start.left + parts.start.width / 2,
      parts.start.top + parts.start.height / 2,
    );
    const expected = JSON.stringify(below.slice(0, below.length - 1));
    await waitFor(
      async () => JSON.stringify((await rows()).slice(1)) === expected,
      'the terminal to scroll a line back',
    );
    await page.mouse.click(
      box.left + box.width / 2,
      parts.start.top + parts.start.height + 2,
    );
    await waitFor(
      async () =>
        (await page
          .locator('.terminal-panel .scroll-proxy.vertical')
          .evaluate((proxy) => proxy.scrollTop)) < 1,
      'the terminal to scroll to its first lines',
    );
    const screen = await page.locator('.terminal-screen').boundingBox();
    assert.ok(screen);
    assert.ok(screen.x + screen.width <= box.left + 0.5);
    await run('echo back-below');
    await rowShown((row) => row === 'back-below', 'the screen below again');
  });

  test('gives the terminal the extended scrollbar with yellow match marks and a blue current mark on its track, clears the floating search past it, jumps to a mark when clicked, and clears the marks on Escape', async () => {
    const { box } = await barOf(
      page,
      '.terminal-panel .scroll-proxy.vertical',
      'vertical',
    );
    const ratio = await page.evaluate(() => devicePixelRatio);
    const expectedWidth = drawnBarWidth(
      parseFloat(defaultSettings().scrolling.scrollbarSizeWithMarkers),
      ratio,
    );
    assert.ok(
      Math.abs(box.width - expectedWidth) <= 1,
      `expected scrollbar width ${expectedWidth}, got ${box.width}`,
    );
    const track = await page
      .locator(
        '.terminal-panel .scroll-proxy-frame.vertical > .scrollbar-marks',
      )
      .boundingBox();
    assert.ok(track);
    assert.ok(
      Math.abs(track.width - expectedWidth) <= 1,
      `expected marks width ${expectedWidth}, got ${track.width}`,
    );

    await page.locator('.terminal-screen').click();
    await page.keyboard.press('ControlOrMeta+Shift+F');
    const input = page.locator('.terminal .floating-search .search-box-input');
    await input.waitFor();
    try {
      const floating = await page
        .locator('.terminal .floating-search')
        .boundingBox();
      assert.ok(floating);
      assert.ok(
        floating.x + floating.width <= box.left + 0.5,
        `floating search ${floating.x + floating.width} overlapped scrollbar ${box.left}`,
      );

      await input.fill('line10');
      const matchMarks = page.locator(
        '.terminal-panel .scrollbar-marks .scrollbar-mark.match',
      );
      const currentMark = page.locator(
        '.terminal-panel .scrollbar-marks .scrollbar-mark.current',
      );
      await waitFor(
        async () =>
          (await matchMarks.count()) === 2 && (await currentMark.count()) === 1,
        'two match marks and one current mark on the scrollbar',
      );
      const first = await untilSettled(
        () => matchMarks.nth(0).boundingBox(),
        'first match mark',
      );
      const second = await untilSettled(
        () => matchMarks.nth(1).boundingBox(),
        'second match mark',
      );
      const currentBefore = await untilSettled(
        () => currentMark.first().boundingBox(),
        'current match mark before step',
      );
      assert.ok(first && second && currentBefore);
      assert.ok(second.y > first.y + 20);

      await input.press('Enter');
      const currentAfter = await untilSettled(
        () => currentMark.first().boundingBox(),
        'current match mark after step',
        {
          accepted: (moved) =>
            moved !== null && Math.abs(moved.y - currentBefore.y) > 20,
        },
      );
      assert.ok(currentAfter);

      const currentIsFirst = Math.abs(currentAfter.y - first.y) <= 2;
      assert.ok(
        currentIsFirst || Math.abs(currentAfter.y - second.y) <= 2,
        `current mark ${currentAfter.y} aligned with neither ${first.y} nor ${second.y}`,
      );
      const currentLine = currentIsFirst ? 'line10' : 'line100';
      const targetMark = currentIsFirst ? second : first;
      const targetLine = currentIsFirst ? 'line100' : 'line10';
      await waitFor(async () => {
        const shown = await rows();
        return shown.includes(currentLine) && !shown.includes(targetLine);
      }, `${currentLine} shown and ${targetLine} scrolled out of sight`);

      const shot = await terminalShot(page);
      const markColor = (mark: {
        readonly x: number;
        readonly y: number;
        readonly width: number;
        readonly height: number;
      }) =>
        shot.colorAt(
          Math.round((mark.x + mark.width / 2) * ratio),
          Math.round((mark.y + mark.height / 2) * ratio),
        );
      const yellowColor = markColor(targetMark);
      const blueColor = markColor(currentAfter);
      assert.ok(
        yellowColor[0] > 200 && yellowColor[1] > 180 && yellowColor[2] < 120,
        `expected yellow match mark, got ${JSON.stringify(yellowColor)}`,
      );
      assert.deepStrictEqual(blueColor, cursorBlue);

      const { thumb } = await barParts(page, box, 'vertical');
      assert.ok(thumb);
      const pressedY = targetMark.y + targetMark.height / 2;
      assert.ok(
        pressedY < thumb.top - 1 || pressedY > thumb.top + thumb.height + 1,
        `target mark ${pressedY} overlapped thumb [${thumb.top}, ${thumb.top + thumb.height}]`,
      );
      await page.mouse.click(box.left + box.width / 2, pressedY);
      await rowShown(
        (row) => row === targetLine,
        `${targetLine} after clicking its mark`,
      );
    } finally {
      if ((await input.count()) > 0) {
        await input.focus();
        await input.press('Escape');
      }
    }
    await page.locator('.terminal .floating-search').waitFor({
      state: 'detached',
    });
    await waitFor(
      async () =>
        (await page
          .locator('.terminal-panel .scrollbar-marks .scrollbar-mark')
          .count()) === 0,
      'scrollbar marks cleared on Escape',
    );
  });

  test('keeps the shell running while the page reloads, showing what it printed before', async () => {
    await run('echo before-reload');
    await rowShown((row) => row === 'before-reload', 'the first echo');
    await page.reload();
    await rowShown((row) => row === 'before-reload', 'the restored screen');
    await run('echo after-reload');
    await rowShown((row) => row === 'after-reload', 'the second echo');
  });

  test('lightens or darkens text to stay readable on its background, even blue on blue', async () => {
    await run(
      process.platform === 'win32'
        ? `Write-Host "$([char]27)[34;44m$([string][char]0x25A0 * 4)$([char]27)[0m"`
        : `printf '\\033[34;44m\\342\\226\\240\\342\\226\\240\\342\\226\\240\\342\\226\\240\\033[0m\\n'`,
    );
    await rowShown(squares, 'the squares, which fill their pixels whole');
    const painted = await untilSettled(async () => {
      const shot = await terminalShot(page);
      const row = rowTexts(shot.seen).findIndex(squares);
      const [background, ...others] = colorsOf(shot, shot.cell(row, 1));
      assert.ok(background);
      return {
        background,
        contrast: Math.max(
          ...others.map((color) => contrast(color, background)),
        ),
      };
    }, 'the squares drawn');
    const [red, green, blue] = painted.background;
    assert.ok(blue > red && blue > green, JSON.stringify(painted));
    assert.ok(painted.contrast >= 4.5, JSON.stringify(painted));
  });

  test('starts a new shell on Enter once the shell exits', async () => {
    await run('exit');
    await rowShown(
      (row) => row.includes(strings.terminal.exited(0)),
      'the exit to be told',
    );
    await page.keyboard.press('Enter');
    await run('echo restarted');
    await rowShown((row) => row === 'restarted', 'the echo of the new shell');
  });

  test('asks before closing a terminal tab, keeping it on Escape and closing it on Enter, ending what runs in it', async () => {
    const tabs = page.locator('.tabs .tab');
    await page.locator('.tab-add').click();
    await page
      .locator('.context-menu .menu-item', { hasText: strings.tools.terminal })
      .focus();
    await page.keyboard.press('Enter');
    await page
      .locator('.submenu .menu-item', { hasText: strings.terminal.newTab })
      .click();
    await waitFor(async () => (await tabs.count()) === 2, 'a second tab');
    await terminalDrawn(page);
    const marker = `orphan-check-${Date.now()}`;
    await run(
      process.platform === 'win32'
        ? `pwsh -NoLogo -NoProfile -Command "Start-Sleep 600; '${marker}'"`
        : `sh -c 'sleep 600; echo ${marker}'`,
    );
    await waitFor(() => runningWith(marker) > 0, 'the program to run');
    const popup = page.locator('.confirm-popup');
    await page.keyboard.press('ControlOrMeta+Shift+W');
    await popup.waitFor();
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'detached' });
    assert.strictEqual(await tabs.count(), 2);
    await page.locator('.terminal-screen').click();
    await page.keyboard.press('ControlOrMeta+Shift+W');
    await popup.waitFor();
    await page.keyboard.press('Enter');
    await waitFor(async () => (await tabs.count()) === 1, 'the tab to close');
    await waitFor(
      () => runningWith(marker) === 0,
      'the program in it to end',
      15_000,
    );
  });

  test('shows the menu of the folder the shell is in on Ctrl+Shift+O, the Commander focused for a folder outside a repository, and opens it there on Enter', async () => {
    const inner = path.join(folder, 'work', 'inner');
    fs.mkdirSync(inner);
    const tabs = page.locator('.tabs .tab');
    const popup = page.locator('.open-with-popup');
    const shown = popup.locator('.open-with-path');
    await run('cd inner');
    await waitFor(
      async () =>
        (await tabs.first().locator('.tab-name').textContent()) === 'inner',
      'the tab to be named after the folder the shell went to',
    );
    await waitFor(async () => {
      await page.locator('.terminal-screen').click();
      await page.keyboard.press('ControlOrMeta+Shift+O');
      await popup.waitFor();
      if (sameFolder((await shown.textContent()) ?? '', inner)) {
        return true;
      }
      await page.keyboard.press('Escape');
      await popup.waitFor({ state: 'detached' });
      return false;
    }, 'the folder the shell went to');
    await waitForFocus(
      pathMenuItem(popup, strings.commander.openWithCommander),
      'Open with Commander',
    );
    await page.keyboard.press('Enter');
    await waitFor(async () => (await tabs.count()) === 2, 'a second tab');
    const right = page
      .locator('.commander-pane')
      .nth(1)
      .locator('.commander-path');
    await waitFor(
      async () => sameFolder((await right.textContent()) ?? '', inner),
      'the commander to show the folder on its right',
    );
    await page.keyboard.press('ControlOrMeta+Shift+W');
    await waitFor(async () => (await tabs.count()) === 1, 'the tab to close');
    await terminalDrawn(page);
  });

  test('offers a folder a command ran in under Terminal in the + menu, opening a terminal there', async () => {
    const inner = path.join(folder, 'work', 'inner');
    const tabs = page.locator('.tabs .tab');
    await run('echo counted');
    await rowShown((row) => row === 'counted', 'the echo');
    const offered = page.locator('.submenu .menu-item', {
      hasText: /inner$/,
    });
    await waitFor(async () => {
      await page.locator('.tab-add').click();
      await page
        .locator('.context-menu .menu-item', {
          hasText: strings.tools.terminal,
        })
        .focus();
      await page.keyboard.press('Enter');
      await page.locator('.submenu').waitFor();
      if ((await offered.count()) > 0) {
        return true;
      }
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      return false;
    }, 'the folder to be offered');
    await offered.click();
    await waitFor(async () => (await tabs.count()) === 2, 'a second tab');
    await waitFor(
      async () =>
        (await tabs.nth(1).locator('.tab-name').textContent()) ===
        path.basename(inner),
      'the new terminal to be named after the folder it opened in',
    );
    const popup = page.locator('.confirm-popup');
    await page.keyboard.press('ControlOrMeta+Shift+W');
    await popup.waitFor();
    await page.keyboard.press('Enter');
    await waitFor(async () => (await tabs.count()) === 1, 'the tab to close');
  });

  test('asks before quitting while a terminal tab is open, staying open on Cancel and quitting on Enter', async () => {
    const close = () =>
      app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()
          .toSorted((a, b) => a.id - b.id)[0]
          ?.close(),
      );
    const popup = page.locator('.confirm-popup');
    await close();
    await popup.waitFor();
    await popup.locator('.confirm-button', { hasText: 'Cancel' }).click();
    await popup.waitFor({ state: 'detached' });
    assert.strictEqual(
      await app.evaluate(
        ({ BrowserWindow }) =>
          BrowserWindow.getAllWindows().filter((each) => each.isVisible())
            .length,
      ),
      1,
    );
    const quit = app.waitForEvent('close');
    await close();
    await popup.waitFor();
    const pressed = page.keyboard.press('Enter').catch(() => undefined);
    await quit;
    await pressed;
  });
});
