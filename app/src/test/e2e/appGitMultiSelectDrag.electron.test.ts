import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { closeOrKill, launchApp } from './appLaunch';
import { diffLinesSeen } from './diffSeen';
import { fileRow, filesSeen } from './fileRows';
import { explained } from './filesStood';
import { commitRow } from './commitRows';
import { onceTwoFramesDrawn } from './waits';
import { screenshotPixels } from './screenshotPixels';
import { waitFor } from '../helpers/fixtures';
import { tempRepository, type TempRepository } from '../helpers/repositories';
import { removeFolder, tempFolder } from '../helpers/tempFolders';

async function recordDragEvents(page: Page): Promise<void> {
  await page.evaluate(() => {
    const events: string[] = [];
    Object.assign(window, { gitDragEvents: events });
    for (const type of [
      'pointerdown',
      'pointermove',
      'pointerup',
      'pointercancel',
      'gotpointercapture',
      'lostpointercapture',
      'blur',
      'focus',
      'keydown',
    ]) {
      window.addEventListener(
        type,
        (event) => {
          const target =
            event.target instanceof Element
              ? (event.target.getAttribute('class') ?? '').slice(0, 24)
              : event.target === window
                ? 'window'
                : event.target === document
                  ? 'document'
                  : 'other';
          const detail =
            event instanceof PointerEvent
              ? `buttons=${event.buttons} btn=${event.button} id=${event.pointerId} at=${Math.round(event.clientX)},${Math.round(event.clientY)}`
              : '';
          if (events.length < 80) {
            events.push(`${type} ${detail} target=${target}`.trim());
          }
        },
        true,
      );
    }
  });
}

async function markDragPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((name) => {
    const events: unknown = Reflect.get(window, 'gitDragEvents');
    if (Array.isArray(events)) {
      events.push(`-- ${name} --`);
    }
  }, phase);
}

async function dragBetween(
  page: Page,
  from: { readonly x: number; readonly y: number },
  to: { readonly x: number; readonly y: number },
  whileHovering?: () => Promise<void>,
): Promise<void> {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  try {
    await page.mouse.move(from.x + 8, from.y, { steps: 3 });
    await page.mouse.move(to.x, to.y, { steps: 8 });
    await onceTwoFramesDrawn(page);
    if (whileHovering !== undefined) {
      await markDragPhase(page, 'beforeHover');
      await whileHovering();
      await markDragPhase(page, 'afterHover');
    }
  } finally {
    await markDragPhase(page, 'beforeUp');
    await page.mouse.up();
    await markDragPhase(page, 'afterUp');
  }
}

async function diffText(page: Page): Promise<string> {
  const seen = await diffLinesSeen(page);
  return seen.map((line) => line.text).join('\n');
}

suite('Git multi-select, folder diffing, and drag-and-drop staging', () => {
  let folder: string;
  let repository: TempRepository;
  let app: ElectronApplication | undefined;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('git-multiselect-drag');
    const profile = path.join(folder, 'profile');
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.commit('initial', {
      'dir/a.txt': 'a1\n',
      'dir/b.txt': 'b1\n',
      'dir/c.txt': 'c1\n',
      'dir/sub/deep.txt': 'd1\n',
      'other.txt': 'o1\n',
    });
    fs.writeFileSync(path.join(repository.root, 'dir/a.txt'), 'a2\n');
    fs.writeFileSync(path.join(repository.root, 'dir/b.txt'), 'b2\n');
    fs.writeFileSync(path.join(repository.root, 'dir/c.txt'), 'c2\n');
    fs.writeFileSync(path.join(repository.root, 'dir/sub/deep.txt'), 'd2\n');
    fs.writeFileSync(path.join(repository.root, 'other.txt'), 'o2\n');
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [{ id: '1', tool: 'git', root: repository.root }],
        active: '1',
      }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await commitRow(page, 'uncommitted').click();
    await fileRow(page, 'a.txt', { kind: 'file' }).waitFor();
  }, 60_000);

  afterAll(async () => {
    if (app !== undefined) {
      await closeOrKill(app);
    }
    removeFolder(folder);
  });

  test('selects and diffs folder contents on folder click, folds via twisty or double-click, and supports Ctrl+click, Shift+click, and Ctrl+A', async () => {
    await fileRow(page, 'dir', { kind: 'folder' }).click();
    await waitFor(async () => {
      const seen = await filesSeen(page);
      const selected = seen
        .filter((row) => row.kind === 'file' && row.selected)
        .map((row) => row.name);
      return (
        selected.length === 4 &&
        selected.includes('a.txt') &&
        selected.includes('b.txt') &&
        selected.includes('c.txt') &&
        selected.includes('deep.txt')
      );
    }, 'folder click to select all four files inside dir');
    await waitFor(async () => {
      const text = await diffText(page);
      return (
        text.includes('a2') &&
        text.includes('b2') &&
        text.includes('c2') &&
        text.includes('d2') &&
        !text.includes('o2')
      );
    }, 'diff to show only dir files');

    await fileRow(page, 'dir', { kind: 'folder' }).clickTwisty();
    await waitFor(
      async () =>
        (await fileRow(page, 'a.txt', { kind: 'file' }).count()) === 0,
      'twisty click to collapse dir',
    );
    await fileRow(page, 'dir', { kind: 'folder' }).clickTwisty();
    await fileRow(page, 'a.txt', { kind: 'file' }).waitFor();

    await fileRow(page, 'dir', { kind: 'folder' }).dblclick();
    await waitFor(
      async () =>
        (await fileRow(page, 'a.txt', { kind: 'file' }).count()) === 0,
      'double click to collapse dir',
    );
    await fileRow(page, 'dir', { kind: 'folder' }).dblclick();
    await fileRow(page, 'a.txt', { kind: 'file' }).waitFor();

    await fileRow(page, 'a.txt', { kind: 'file' }).click();
    await fileRow(page, 'other.txt', { kind: 'file' }).click({
      modifiers: ['ControlOrMeta'],
    });
    await waitFor(async () => {
      const text = await diffText(page);
      return (
        text.includes('a2') &&
        text.includes('o2') &&
        !text.includes('b2') &&
        !text.includes('c2')
      );
    }, 'Ctrl+click to diff a.txt and other.txt together');

    await fileRow(page, 'a.txt', { kind: 'file' }).click();
    await fileRow(page, 'c.txt', { kind: 'file' }).click({
      modifiers: ['Shift'],
    });
    await waitFor(async () => {
      const seen = await filesSeen(page);
      const selected = seen
        .filter((row) => row.kind === 'file' && row.selected)
        .map((row) => row.name);
      return selected.length === 3 && !selected.includes('other.txt');
    }, 'Shift+click to select contiguous range a.txt..c.txt');

    await page.keyboard.press('ControlOrMeta+a');
    await waitFor(async () => {
      const seen = await filesSeen(page);
      return (
        seen.filter((row) => row.kind === 'file' && row.selected).length === 5
      );
    }, 'Ctrl+A to select all unstaged files');
    await waitFor(async () => {
      const text = await diffText(page);
      return text.includes('a2') && text.includes('o2');
    }, 'Ctrl+A diff to include every unstaged file');

    await page.keyboard.press('1');
    await waitFor(async () => {
      const names = (await filesSeen(page)).map((row) => row.name);
      return (
        names.includes('dir') &&
        !names.includes('sub') &&
        !names.includes('a.txt')
      );
    }, 'pressing 1 to collapse all folders');

    await page.keyboard.press('2');
    await waitFor(async () => {
      const names = (await filesSeen(page)).map((row) => row.name);
      return (
        names.includes('dir') &&
        names.includes('sub') &&
        names.includes('a.txt') &&
        !names.includes('deep.txt')
      );
    }, 'pressing 2 to show depth 0 open and depth 1 collapsed');

    await page.keyboard.press('0');
    await fileRow(page, 'deep.txt', { kind: 'file' }).waitFor();
  });

  test('drags single files, multi-selections, folders, and off-screen items between Unstaged and Staged', async () => {
    await recordDragEvents(page);
    const stagedHeader = await fileRow(page, 'Staged', {
      kind: 'header',
    }).box();
    const other = await fileRow(page, 'other.txt', { kind: 'file' }).box();
    let sawBlueOutline = false;
    let sampledPixels = '';
    await dragBetween(
      page,
      { x: other.nameLeft + 8, y: other.top + other.height / 2 },
      {
        x: stagedHeader.nameLeft + 8,
        y: stagedHeader.top + stagedHeader.height / 2,
      },
      async () => {
        const pad = 2;
        const png = await page.screenshot({
          clip: {
            x: stagedHeader.left - pad,
            y: stagedHeader.top - pad,
            width: stagedHeader.width + 2 * pad,
            height: stagedHeader.height + 2 * pad,
          },
        });
        const pixels = screenshotPixels(png);
        const isFocusBlue = (x: number, y: number) => {
          const at = (y * pixels.width + x) * 4;
          const b = pixels.bgra[at] ?? 0;
          const r = pixels.bgra[at + 2] ?? 0;
          return b > 140 && b - r > 50;
        };
        const midX = Math.floor(pixels.width / 2);
        const midY = Math.floor(pixels.height / 2);
        const topBlue = Array.from({ length: 6 }, (_, y) =>
          isFocusBlue(midX, y),
        ).some(Boolean);
        const bottomBlue = Array.from({ length: 6 }, (_, offset) =>
          isFocusBlue(midX, pixels.height - 1 - offset),
        ).some(Boolean);
        const leftBlue = Array.from({ length: 6 }, (_, x) =>
          isFocusBlue(x, midY),
        ).some(Boolean);
        const rightBlue = Array.from({ length: 6 }, (_, offset) =>
          isFocusBlue(pixels.width - 1 - offset, midY),
        ).some(Boolean);
        sampledPixels = `${pixels.width}x${pixels.height} top=${topBlue} bottom=${bottomBlue} left=${leftBlue} right=${rightBlue}`;
        sawBlueOutline = topBlue && bottomBlue && leftBlue && rightBlue;
      },
    );
    assert.ok(
      sawBlueOutline,
      `expected visible focus-blue outline on all four edges of the Staged drop target, got: ${sampledPixels}`,
    );
    try {
      await explained(
        waitFor(
          async () =>
            (await filesSeen(page)).some(
              (row) => row.key === 'staged:file:other.txt',
            ),
          'dragging other.txt to Staged',
        ),
        page,
      );
    } catch (error) {
      const events = await page.evaluate(() => {
        const recorded: unknown = Reflect.get(window, 'gitDragEvents');
        return Array.isArray(recorded) ? recorded : [];
      });
      const status = await repository.git('status', '--short');
      throw new Error(
        `${error instanceof Error ? error.message : String(error)}\ngit status: ${JSON.stringify(status)}\ndrag events: ${JSON.stringify(events)}`,
        { cause: error },
      );
    }

    await fileRow(page, 'a.txt', { kind: 'file' }).click();
    await fileRow(page, 'b.txt', { kind: 'file' }).click({
      modifiers: ['ControlOrMeta'],
    });
    const aBox = await fileRow(page, 'a.txt', { kind: 'file' }).box();
    const stagedHeaderAgain = await fileRow(page, 'Staged', {
      kind: 'header',
    }).box();
    await dragBetween(
      page,
      { x: aBox.nameLeft + 8, y: aBox.top + aBox.height / 2 },
      {
        x: stagedHeaderAgain.nameLeft + 8,
        y: stagedHeaderAgain.top + stagedHeaderAgain.height / 2,
      },
    );
    await waitFor(async () => {
      const keys = new Set((await filesSeen(page)).map((row) => row.key));
      return (
        keys.has('staged:file:dir/a.txt') &&
        keys.has('staged:file:dir/b.txt') &&
        !keys.has('unstaged:file:dir/a.txt') &&
        !keys.has('unstaged:file:dir/b.txt')
      );
    }, 'dragging multi-selection a.txt + b.txt to Staged');

    const stagedDir = await fileRow(page, 'dir', { kind: 'folder' })
      .first()
      .box();
    const filesListBox = await page
      .locator('.columns > .column')
      .nth(1)
      .locator('.virtual-rows')
      .boundingBox();
    assert.ok(filesListBox);
    await dragBetween(
      page,
      { x: stagedDir.nameLeft + 8, y: stagedDir.top + stagedDir.height / 2 },
      {
        x: filesListBox.x + filesListBox.width / 2,
        y: filesListBox.y + filesListBox.height - 20,
      },
    );
    await waitFor(async () => {
      const keys = new Set((await filesSeen(page)).map((row) => row.key));
      return (
        keys.has('unstaged:file:dir/a.txt') &&
        keys.has('unstaged:file:dir/b.txt') &&
        !keys.has('staged:file:dir/a.txt')
      );
    }, 'dragging staged folder dir into empty space below Unstaged');

    for (let i = 0; i < 50; i++) {
      const name = `z${String(i).padStart(2, '0')}.txt`;
      fs.writeFileSync(path.join(repository.root, name), `content ${i}\n`);
    }
    await page.keyboard.press('F2');
    await fileRow(page, 'z00.txt', { kind: 'file' }).waitFor();
    await page.evaluate(() => {
      const layer = [...document.querySelectorAll('.files-layer')].find(
        (each) => each instanceof HTMLElement && each.checkVisibility(),
      );
      const list = layer?.closest('.virtual-rows');
      if (list instanceof HTMLElement) {
        list.scrollTop = list.scrollHeight;
      }
    });
    await onceTwoFramesDrawn(page);
    await fileRow(page, 'z49.txt', { kind: 'file' }).waitFor();
    const z49 = await fileRow(page, 'z49.txt', { kind: 'file' }).box();
    await page.mouse.move(z49.nameLeft + 8, z49.top + z49.height / 2);
    await page.mouse.down();
    try {
      await page.mouse.move(z49.nameLeft + 18, z49.top + z49.height / 2, {
        steps: 4,
      });
      const dropZone = page.locator(
        '.files-drop-zone[data-drag-target="staged"]',
      );
      await dropZone.waitFor();
      const zoneBox = await dropZone.boundingBox();
      assert.ok(zoneBox);
      await page.mouse.move(
        zoneBox.x + zoneBox.width / 2,
        zoneBox.y + zoneBox.height / 2,
        { steps: 6 },
      );
      await onceTwoFramesDrawn(page);
      const scrollBeforeHover = await page.evaluate(() => {
        const layer = [...document.querySelectorAll('.files-layer')].find(
          (each) => each instanceof HTMLElement && each.checkVisibility(),
        );
        const list = layer?.closest('.virtual-rows');
        return list instanceof HTMLElement ? list.scrollTop : -1;
      });
      await onceTwoFramesDrawn(page);
      await onceTwoFramesDrawn(page);
      const scrollAfterHover = await page.evaluate(() => {
        const layer = [...document.querySelectorAll('.files-layer')].find(
          (each) => each instanceof HTMLElement && each.checkVisibility(),
        );
        const list = layer?.closest('.virtual-rows');
        return list instanceof HTMLElement ? list.scrollTop : -1;
      });
      assert.strictEqual(
        scrollAfterHover,
        scrollBeforeHover,
        'hovering the floating drop zone should not edge-scroll the files list',
      );
    } finally {
      await page.mouse.up();
    }
    await waitFor(
      async () =>
        (await repository.git('diff', '--cached', '--name-only')).includes(
          'z49.txt',
        ),
      'dropping z49.txt onto the floating Staged drop zone',
    );
  });
});
