import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Locator, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { tempRepository, type TempRepository } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { commitRow } from './commitRows';
import { hoverLine, lineOf, untilLines } from './commanderRows';
import { tileOf } from './commanderTiles';
import { fileRow } from './fileRows';
import { onceDrawn, untilSettled } from './waits';

const longFileOne = `alpha-very-long-file-name-that-gets-trimmed-in-commander-rows-and-tiles-${'a'.repeat(40)}.txt`;
const longFileTwo = `beta-very-long-file-name-that-gets-trimmed-in-commander-rows-and-tiles-${'b'.repeat(40)}.txt`;
const shortFile = 'short.txt';
const longExtFile = 'e.averylongextensionthatoverflowstheextcolumn';
const longFolder = `a-very-long-folder-name-that-gets-trimmed-in-commander-pane-${'f'.repeat(45)}`;
const deepSegment = `deep-folder-segment-to-trim-the-path-bar-${'z'.repeat(120)}`;
const deepLeaf = 'leaf-file.txt';
const longGitFile =
  'a-very-long-file-name-that-gets-trimmed-in-the-git-files-tree.txt';
const shortGitFile = 'ok.txt';
const longGroupLabel =
  'A very long group label trimmed inside a narrow canvas group';
const shortGroupLabel = 'Short';

suite('Cut tooltips', () => {
  let folder: string;
  let opened: string;
  let repository: TempRepository;
  let app: ElectronApplication;
  let page: Page;

  const tooltip = () => page.locator('.card.tip');
  const pane = (): Locator => page.locator('.commander-pane').nth(1);
  const away = () => page.mouse.move(4, 4);

  const placementBelow = (anchorBottom: number) =>
    page.evaluate((bottom) => {
      const card = document.querySelector('.card.tip');
      if (card === null) {
        return undefined;
      }
      const tip = card.getBoundingClientRect();
      const ratio = window.devicePixelRatio;
      return {
        below: tip.top >= bottom - 1,
        near: tip.top - bottom <= 10,
        inside:
          tip.left >= 0 &&
          tip.right <= window.innerWidth &&
          tip.top >= 0 &&
          tip.bottom <= window.innerHeight,
        sharp: [tip.left, tip.top].every(
          (edge) => Math.abs(edge * ratio - Math.round(edge * ratio)) < 0.01,
        ),
        seen: getComputedStyle(card).visibility,
      };
    }, anchorBottom);

  const waitForNoTooltip = async () => {
    await onceDrawn(page);
    await onceDrawn(page);
    assert.strictEqual(await tooltip().count(), 0);
  };

  beforeAll(async () => {
    folder = tempFolder('cut-tooltips');
    const profile = path.join(folder, 'profile');
    opened = path.join(folder, 'opened');
    const board = path.join(folder, 'groups.canvas');
    fs.mkdirSync(profile, { recursive: true });
    fs.mkdirSync(path.join(opened, longFolder), { recursive: true });
    fs.mkdirSync(path.join(opened, deepSegment), { recursive: true });
    fs.writeFileSync(path.join(opened, deepSegment, deepLeaf), 'leaf');
    fs.writeFileSync(path.join(opened, shortFile), 'hi');
    fs.writeFileSync(path.join(opened, longFileOne), 'one');
    fs.writeFileSync(path.join(opened, longFileTwo), 'two');
    fs.writeFileSync(path.join(opened, longExtFile), 'ext');

    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('initial', {
      [shortGitFile]: 'one\n',
      [longGitFile]: 'one\n',
    });
    fs.writeFileSync(path.join(repository.root, shortGitFile), 'two\n');
    fs.writeFileSync(path.join(repository.root, longGitFile), 'two\n');

    fs.writeFileSync(
      board,
      JSON.stringify({
        nodes: [
          {
            id: 'cut-group',
            type: 'group',
            label: longGroupLabel,
            x: 0,
            y: 0,
            width: 140,
            height: 108,
          },
          {
            id: 'fit-group',
            type: 'group',
            label: shortGroupLabel,
            x: 0,
            y: 144,
            width: 280,
            height: 108,
          },
        ],
        edges: [],
      }),
    );

    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'commander', root: opened },
          { id: '2', tool: 'git', root: repository.root },
          { id: '3', tool: 'canvas', root: board },
        ],
        activeTab: '1',
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify({
        tooltips: { delayMilliseconds: 0 },
        tools: {
          commander: { columns: { extension: 8, size: 12, date: 14 } },
          git: { columnWidths: [240, 220] },
        },
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await untilLines(pane());
  }, 60_000);

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  test('shows full filenames below cut commander details cells, omits brackets for folders, updates across adjacent rows, and hides when text fits', async () => {
    await away();

    await hoverLine(page, pane(), 'short txt');
    await waitForNoTooltip();

    const firstCut = await lineOf(pane(), longFileOne.slice(0, 24));
    assert.ok(firstCut.cut.includes('name'));
    await hoverLine(page, pane(), { key: firstCut.key });
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      longFileOne,
    );
    assert.deepStrictEqual(
      await placementBelow(firstCut.top + firstCut.height),
      {
        below: true,
        near: true,
        inside: true,
        sharp: true,
        seen: 'visible',
      },
    );

    const secondCut = await lineOf(pane(), longFileTwo.slice(0, 24));
    assert.ok(secondCut.cut.includes('name'));
    await hoverLine(page, pane(), { key: secondCut.key });
    await waitFor(
      async () =>
        (await tooltip().locator('.card-message').textContent()) ===
        longFileTwo,
      'tooltip to update directly to the adjacent cut row',
    );

    const cutFolder = await lineOf(pane(), longFolder.slice(0, 24));
    assert.ok(cutFolder.cut.includes('name'));
    await hoverLine(page, pane(), { key: cutFolder.key });
    await waitFor(
      async () =>
        (await tooltip().locator('.card-message').textContent()) === longFolder,
      'folder tooltip to show full folder name without brackets',
    );

    const extRow = await lineOf(pane(), 'averylongextension');
    assert.ok(extRow.cut.includes('extension'));
    assert.ok(!extRow.cut.includes('name'));
    await hoverLine(page, pane(), { key: extRow.key });
    await tooltip().waitFor({ state: 'detached' });
    await hoverLine(
      page,
      pane(),
      { key: extRow.key },
      {
        x: extRow.extensionLeft + 8,
      },
    );
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      longExtFile,
    );

    await away();
    await tooltip().waitFor({ state: 'detached' });
  });

  test('shows full filenames below cut commander tile names and hides when tile names fit', async () => {
    const sampleLine = await lineOf(pane(), 'short txt');
    const rowHeight = sampleLine.height;

    await pane().locator('.virtual-rows').focus();
    await page.keyboard.press('ControlOrMeta+2');
    try {
      const shortTile = await tileOf(pane(), shortFile);
      assert.ok(!shortTile.cut.includes('name'));
      await page.mouse.move(
        shortTile.left + shortTile.width / 2,
        shortTile.top + shortTile.height - 8 - 2.5 * rowHeight,
      );
      await waitForNoTooltip();

      const cutTile = await tileOf(pane(), longFileOne);
      assert.ok(cutTile.cut.includes('name'));
      const nameBottom = cutTile.top + cutTile.height - 8 - 2 * rowHeight;
      await page.mouse.move(
        cutTile.left + cutTile.width / 2,
        nameBottom - rowHeight / 2,
      );
      await tooltip().waitFor();
      assert.strictEqual(
        await tooltip().locator('.card-message').textContent(),
        longFileOne,
      );
      assert.deepStrictEqual(await placementBelow(nameBottom), {
        below: true,
        near: true,
        inside: true,
        sharp: true,
        seen: 'visible',
      });

      await away();
      await tooltip().waitFor({ state: 'detached' });
    } finally {
      await pane().locator('.virtual-rows').focus();
      await page.keyboard.press('ControlOrMeta+1');
      await pane().locator('.commander-header').waitFor();
    }
  });

  test('shows full path below a trimmed path title, hides when the path fits, and shows clipped flat-view status path chips', async () => {
    await away();
    const title = pane().locator('.path-title');
    const navigateTo = async (target: string) => {
      await pane().locator('.virtual-rows').focus();
      const field = page.locator('.prompt-input');
      await page.keyboard.press('Control+Shift+F6');
      await field.waitFor();
      await page.keyboard.type(target);
      await page.keyboard.press('Enter');
      await field.waitFor({ state: 'detached' });
      await waitFor(
        async () => (await title.textContent()) === target,
        `commander to open ${target}`,
      );
    };

    const rootPath = path.parse(opened).root;
    const deepPath = path.join(opened, deepSegment);
    const leafPath = path.join(deepPath, deepLeaf);
    try {
      await navigateTo(rootPath);
      await away();
      await title.hover();
      await waitForNoTooltip();

      await navigateTo(deepPath);
      await away();
      await title.hover();
      await tooltip().waitFor();
      assert.strictEqual(
        await tooltip().locator('.card-message').textContent(),
        deepPath,
      );
      const box = await title.boundingBox();
      assert.ok(box !== null);
      assert.deepStrictEqual(await placementBelow(box.y + box.height), {
        below: true,
        near: true,
        inside: true,
        sharp: true,
        seen: 'visible',
      });
      await away();
      await tooltip().waitFor({ state: 'detached' });

      await navigateTo(opened);
      await pane().locator('.virtual-rows').focus();
      await page.keyboard.press('Control+B');
      try {
        const leafRow = await lineOf(pane(), 'leaf-file txt');
        await page.mouse.click(
          leafRow.left + leafRow.nameLeft + 8,
          leafRow.top + leafRow.height / 2,
        );
        const chip = pane().locator('.column-status .path-chip');
        await waitFor(
          async () => (await chip.textContent()) === leafPath,
          'flat-view status path chip to show deep leaf path',
        );
        await away();
        await chip.hover();
        await tooltip().waitFor();
        assert.strictEqual(
          await tooltip().locator('.card-message').textContent(),
          leafPath,
        );
        await away();
        await tooltip().waitFor({ state: 'detached' });
      } finally {
        await pane().locator('.virtual-rows').focus();
        await page.keyboard.press('Control+B');
      }
    } finally {
      if ((await title.textContent()) !== opened) {
        await navigateTo(opened);
      }
    }
  });

  test('shows full names for cut rows in the git files tree while preserving status mark tooltips and skipping fitting names', async () => {
    await away();
    await page.locator('.tabs [role="tab"]').nth(1).click();
    await commitRow(page, 'uncommitted').click();
    await fileRow(page, shortGitFile, { kind: 'file' }).waitFor();

    const shortBox = await fileRow(page, shortGitFile, { kind: 'file' }).box();
    await page.mouse.move(
      shortBox.nameLeft + 8,
      shortBox.top + shortBox.height / 2,
    );
    await waitForNoTooltip();

    const longBox = await fileRow(page, longGitFile, { kind: 'file' }).box();
    await page.mouse.move(
      longBox.nameLeft + 8,
      longBox.top + longBox.height / 2,
    );
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      longGitFile,
    );
    assert.deepStrictEqual(await placementBelow(longBox.top + longBox.height), {
      below: true,
      near: true,
      inside: true,
      sharp: true,
      seen: 'visible',
    });

    await page.mouse.move(
      longBox.left + (longBox.nameLeft - longBox.left) / 2,
      longBox.top + longBox.height / 2,
    );
    await waitFor(
      async () =>
        (await tooltip().locator('.card-message').textContent()) ===
        strings.files.statuses.M,
      'git change mark tooltip to appear on status column',
    );
    await away();
    await tooltip().waitFor({ state: 'detached' });
  });

  test('shows full labels below cut canvas group labels and hides when group labels fit', async () => {
    await away();
    await page.locator('.tabs [role="tab"]').nth(2).click();
    await page.locator('.board-host canvas').first().waitFor();

    const seenBoard = () =>
      page
        .locator('.board-host')
        .evaluate((element: HTMLElement) => element.seenBoard?.());
    const seen = await untilSettled(
      seenBoard,
      'canvas board rendered with groups',
      { accepted: (board) => board !== undefined && board.advance > 0 },
    );
    assert.ok(seen !== undefined);
    const hostBox = await page.locator('.board-host').boundingBox();
    const ratio = await page.evaluate(() => devicePixelRatio);
    assert.ok(hostBox !== null);

    const cellPoint = (column: number, row: number) => ({
      x:
        hostBox.x +
        (column - seen.origin.column + 0.5) * (seen.advance / ratio),
      y: hostBox.y + (row - seen.origin.row + 0.5) * (seen.rowHeight / ratio),
    });
    const rowBottom = (row: number) =>
      hostBox.y + (row - seen.origin.row + 1) * (seen.rowHeight / ratio);

    const findCell = (snippet: string) => {
      const rowIndex = seen.rows.findIndex((line) => line.includes(snippet));
      assert.ok(
        rowIndex !== -1,
        `expected canvas row containing ${JSON.stringify(snippet)}`,
      );
      const colIndex = seen.rows[rowIndex].indexOf(snippet);
      return {
        column: seen.column + colIndex + 1,
        row: seen.row + rowIndex,
      };
    };

    const fitCell = findCell(shortGroupLabel);
    const fitAt = cellPoint(fitCell.column, fitCell.row);
    await page.mouse.move(fitAt.x, fitAt.y);
    await waitForNoTooltip();

    const cutCell = findCell(longGroupLabel.slice(0, 8));
    const cutAt = cellPoint(cutCell.column, cutCell.row);
    await page.mouse.move(cutAt.x, cutAt.y);
    await tooltip().waitFor();
    assert.strictEqual(
      await tooltip().locator('.card-message').textContent(),
      longGroupLabel,
    );
    assert.deepStrictEqual(await placementBelow(rowBottom(cutCell.row)), {
      below: true,
      near: true,
      inside: true,
      sharp: true,
      seen: 'visible',
    });

    await away();
    await tooltip().waitFor({ state: 'detached' });
  });
});
