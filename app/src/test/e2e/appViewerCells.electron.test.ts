import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { waitFor } from '../helpers/fixtures';
import { tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import {
  cellPoint,
  cellsOf,
  copied,
  dragOver,
  keepCopied,
  seenMarked,
  seenRows,
  seenSelected,
} from './cellsSeen';
import {
  inkSeen,
  leastInk,
  mostUnlike,
  unlikeShare,
  type Seen,
} from './inkAlike';
import { screenshotPixels } from './screenshotPixels';
import { writeSettings } from './settingsWritten';
import { untilSettled, waitForFocus } from './waits';

const lines = [
  '// the cursor of the editor stands in this line',
  "import { useMemo } from 'react';",
  '',
  '// a comment with a tab\tin it and  two spaces',
  'export function sized(count: number): string {',
  "\tconst label = count > 9000 ? 'many' : `few ${count}`;",
  "  return ['画鼻唏埒', '한국어', 'ｆｕｌｌ'].join(label) + 42;",
  '}',
  "const controls = 'a\u0001b\u000bc\u001bd\u007f';",
  `const long = '${'word '.repeat(60)}';`,
  ...Array.from(
    { length: 80 },
    (_, line) => `const value${line} = ${line} * 2; // line ${line}`,
  ),
];

const longLines = Array.from(
  { length: 1000 },
  (_, line) => `const total = compute(total, value${line}); // line ${line}`,
);

const seamLines = [
  `// ── seam test ${'─'.repeat(28)}`,
  `const box = '${'─'.repeat(28)}';`,
  `const em = '${'—'.repeat(28)}';`,
  `const block = '${'█'.repeat(28)}';`,
  "const emoji = '🐷 ✅ 😀';",
];

const comparedRows = 14;

const comparedWidth = 560;

interface From {
  readonly left: number;
  readonly top: number;
  readonly row: number;
}

suite('App viewer drawn as cells', () => {
  let app: ElectronApplication;
  let page: Page;
  let profile: string;

  const editorRows = () => cellsOf(page, '.editor .editor-cells').rows();

  const show = async (tool: 'viewer' | 'editor') => {
    await page
      .locator('.tabs .tab')
      .nth(tool === 'viewer' ? 0 : 1)
      .click();
    if (tool === 'viewer') {
      await page
        .locator('.viewer-rows .cell-rows[data-rows][data-colored]:has(canvas)')
        .first()
        .waitFor({ state: 'attached', timeout: 30_000 });
      return;
    }
    await waitFor(
      async () =>
        (await editorRows()).some(({ pieces }) =>
          pieces.some(({ kind }) => kind !== 'plain'),
        ),
      'the code of the editor colored',
    );
  };

  const firstCompared = 1;

  const viewedFrom = async (): Promise<From> => {
    const row = (await seenRows(page))[firstCompared];
    assert.ok(row, 'the viewer draws no row to compare from');
    return {
      left: row.left - row.column * row.advance,
      top: row.top,
      row: row.height,
    };
  };

  const editedFrom = async (): Promise<From> => {
    const row = (await editorRows())[firstCompared];
    assert.ok(row, 'the editor draws no row to compare from');
    return {
      left: row.left - row.column * row.advance,
      top: row.top,
      row: row.height,
    };
  };

  const shot = (from: From): Promise<Seen> =>
    inkSeen(page, {
      left: from.left,
      top: from.top,
      width: comparedWidth,
      height: comparedRows * from.row,
    });

  const settled = async (
    from: () => Promise<From>,
    what: string,
    accepted: (seen: Seen) => boolean = () => true,
  ): Promise<Seen> => {
    let last = await shot(await from());
    await untilSettled(
      async () => {
        last = await shot(await from());
        return last.hash;
      },
      what,
      { accepted: () => accepted(last) },
    );
    return last;
  };

  const drawn = async (wordWrap: boolean, highlightOccurrences = false) => {
    await writeSettings(page, profile, {
      scrolling: { smooth: false },
      text: { wordWrap, highlightOccurrences },
    });
    await show('viewer');
    if ((await seenSelected(page)).length > 0) {
      const origin = await cellPoint(page, 0, 0);
      await page.mouse.click(origin.x, origin.y);
      await waitFor(
        async () =>
          (await seenSelected(page)).length === 0 &&
          (await seenMarked(page, 'occurrence')).length === 0,
        'the previous selection cleared in the viewer',
      );
    }
  };

  const bothTools = async (wordWrap: boolean) => {
    await drawn(wordWrap);
    const cells = await settled(viewedFrom, 'the viewer drawn as cells');
    await show('editor');
    const elements = await settled(editedFrom, 'the editor drawn');
    await show('viewer');
    return {
      editorInked: elements.inked > leastInk,
      cellsInked: cells.inked > leastInk,
      alike: unlikeShare(elements, cells) < mostUnlike,
      unlike: unlikeShare(elements, cells),
    };
  };

  const alike = { editorInked: true, cellsInked: true, alike: true };

  beforeAll(async () => {
    const folder = tempFolder('viewer-cells');
    profile = path.join(folder, 'profile');
    const file = path.join(folder, 'opened', 'cells.ts');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.mkdirSync(profile, { recursive: true });
    fs.writeFileSync(file, lines.join('\n'));
    const long = path.join(folder, 'opened', 'long.ts');
    fs.writeFileSync(long, longLines.join('\n'));
    const seams = path.join(folder, 'opened', 'seams.ts');
    fs.writeFileSync(seams, seamLines.join('\n'));
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'viewer', root: file },
          { id: '2', tool: 'editor', root: file },
          { id: '3', tool: 'viewer', root: long },
          { id: '4', tool: 'viewer', root: seams },
        ],
        activeTab: '1',
      }),
    );
    fs.writeFileSync(
      path.join(profile, 'settings.user.json'),
      JSON.stringify({ scrolling: { smooth: false } }),
    );
    app = await launchApp(profile);
    page = await app.firstWindow();
    await page.locator('.viewer-sideways').first().waitFor();
  });

  afterAll(async () => {
    await closeOrKill(app);
  });

  test('draws a file viewed as the editor draws the same file, alike to the brightness of every pixel but for the edges of glyphs: code in its colors, a tab signed and spaces dotted, wide characters in two cells, control characters as their pictures and a line longer than the window', async () => {
    const { unlike, ...seen } = await bothTools(false);

    assert.deepStrictEqual(seen, alike, `${unlike} of the ink unlike`);
  });

  test('draws wrapped lines as the editor draws them, each break marked, the wide characters and the quotes around them too', async () => {
    const { unlike, ...seen } = await bothTools(true);

    assert.deepStrictEqual(seen, alike, `${unlike} of the ink unlike`);
  });

  test('selects the text the pointer is dragged over, from the character it was pressed before to the one it was let go before, through a tab and whole rows, and copies it with its line breaks', async () => {
    const dragged = [
      'function sized(count: number): string {',
      "\tconst label = count > 9000 ? 'many' : `few ${count}`;",
      '  return [',
    ];
    await drawn(false);

    await dragOver(page, [4, 7], [6, 10]);
    await waitForFocus(page.locator('.viewer-body').first(), 'the viewer');
    await keepCopied(page);
    await page.keyboard.press('ControlOrMeta+C');
    await waitFor(
      async () => (await copied(page)) !== undefined,
      'the selection copied',
    );

    assert.deepStrictEqual(
      [await copied(page), await seenSelected(page)],
      [dragged.join('\n'), dragged],
    );
  });

  test('selects the word a double click is on and marks its other occurrences once it rested, keeping none of the text it draws in elements, so nothing of the page is drawn over the cells, and tells what it shows when asked', async () => {
    await drawn(false, true);
    const word = await cellPoint(page, 4, 24);

    await page.mouse.dblclick(word.x, word.y);
    await waitFor(
      async () => (await seenMarked(page, 'occurrence')).length > 0,
      'the occurrences marked in the cells',
    );
    await waitFor(
      async () =>
        (await seenRows(page))[4]?.pieces.some(
          ({ kind }) => kind === 'keyword',
        ) ?? false,
      'the code colored',
    );
    const held = await page
      .locator('.cell-rows')
      .first()
      .evaluate((host) => ({
        elements: [...host.children].map((child) => child.tagName),
        text: host.textContent,
      }));
    const rows = await seenRows(page);

    assert.deepStrictEqual(
      {
        held,
        second: rows[1]?.text,
        keyword: rows[4]?.pieces.find(({ kind }) => kind === 'keyword')?.text,
        selected: await seenSelected(page),
        marked: await seenMarked(page, 'occurrence'),
      },
      {
        held: { elements: ['CANVAS'], text: '' },
        second: "import { useMemo } from 'react';",
        keyword: 'export',
        selected: ['count'],
        marked: ['count', 'count', 'count'],
      },
    );
  });

  test('keeps the word selected and its copies marked once its tab is shown again after another, as the view drawn anew had dropped them while the editor kept its own', async () => {
    await drawn(false, true);
    const word = await cellPoint(page, 4, 24);
    await page.mouse.dblclick(word.x, word.y);
    await waitFor(
      async () => (await seenMarked(page, 'occurrence')).length > 0,
      'the occurrences marked in the cells',
    );

    await show('editor');
    await show('viewer');
    await waitFor(
      async () => (await seenSelected(page)).length > 0,
      'the word selected again',
    );

    assert.deepStrictEqual(
      {
        selected: await seenSelected(page),
        marked: await seenMarked(page, 'occurrence'),
      },
      { selected: ['count'], marked: ['count', 'count', 'count'] },
    );
  });

  test('keeps the word selected and its copies marked while the file is scrolled to its end and back, and copies it from there, as the viewer holds only the rows around its screen and dropped the selection and the marks once the line selected was none of them', async () => {
    const shows = async (line: string | undefined) =>
      (await seenRows(page)).some(({ text }) => text === line);
    await drawn(false, true);
    await page.locator('.tabs .tab').nth(2).click();
    await waitFor(() => shows(longLines[0]), 'the long file drawn');
    const word = await cellPoint(page, 2, 8);

    await page.mouse.dblclick(word.x, word.y);
    await waitFor(
      async () => (await seenMarked(page, 'occurrence')).length > 0,
      'the occurrences marked in the cells',
    );
    await waitForFocus(page.locator('.viewer-body').first(), 'the viewer');
    await page.keyboard.press('End');
    await waitFor(() => shows(longLines.at(-1)), 'the end of the file shown');
    await untilSettled(
      async () => (await seenMarked(page, 'occurrence')).length,
      'the marks at the end of the file',
    );
    const far = {
      selected: await seenSelected(page),
      marked: [...new Set(await seenMarked(page, 'occurrence'))],
    };
    await keepCopied(page);
    await page.keyboard.press('ControlOrMeta+C');
    await waitFor(
      async () => (await copied(page)) !== undefined,
      'the selection copied',
    );
    const text = await copied(page);
    await page.keyboard.press('Home');
    await waitFor(() => shows(longLines[0]), 'the start of the file shown');

    assert.deepStrictEqual(
      { ...far, copied: text, back: await seenSelected(page) },
      { selected: [], marked: ['total'], copied: 'total', back: ['total'] },
    );
  });

  test('draws its cells again with the device the GPU gives it once the one it had is lost, as nothing else draws the text', async () => {
    await drawn(false);
    const before = await settled(viewedFrom, 'the viewer drawn as cells');
    const oldCanvas = await page
      .locator(
        '.viewer-rows .cell-rows[data-rows][data-colored] canvas.cell-canvas',
      )
      .first()
      .elementHandle();
    assert.ok(oldCanvas, 'the viewer has no canvas to lose');
    try {
      const lost = await oldCanvas.evaluate((canvas) => {
        const context: unknown =
          canvas instanceof HTMLCanvasElement
            ? canvas.getContext('webgpu')
            : null;
        const device =
          context instanceof GPUCanvasContext
            ? context.getConfiguration()?.device
            : undefined;
        device?.destroy();
        return device !== undefined;
      });
      assert.ok(lost, 'the canvas of the cells has no device to lose');
      await page.waitForFunction(
        (previous) => {
          const current = document.querySelector(
            '.viewer-rows .cell-rows[data-rows][data-colored] canvas.cell-canvas',
          );
          return current !== null && current !== previous;
        },
        oldCanvas,
        { timeout: 30_000 },
      );
    } finally {
      await oldCanvas.dispose();
    }
    const after = await settled(
      viewedFrom,
      'the cells drawn again',
      (seen) => seen.inked > leastInk,
    );

    assert.deepStrictEqual(
      {
        inked: after.inked > leastInk,
        alike: unlikeShare(before, after) < mostUnlike,
      },
      { inked: true, alike: true },
      `${unlikeShare(before, after)} of the ink unlike`,
    );
  });

  test('follows the theme as it changes while the cells are shown, drawing them in the colors the editor takes', async () => {
    const dark = await page.evaluate(
      () => matchMedia('(prefers-color-scheme: dark)').matches,
    );
    await drawn(false);
    const before = await settled(viewedFrom, 'the viewer drawn as cells');
    try {
      await page.emulateMedia({ colorScheme: dark ? 'light' : 'dark' });
      const cells = await settled(
        viewedFrom,
        'the cells in the colors of the other theme',
        (seen) => seen.hash !== before.hash,
      );
      await show('editor');
      const elements = await settled(editedFrom, 'the editor drawn');
      await show('viewer');

      assert.deepStrictEqual(
        {
          editorInked: elements.inked > leastInk,
          cellsInked: cells.inked > leastInk,
          alike: unlikeShare(elements, cells) < mostUnlike,
        },
        alike,
        `${unlikeShare(elements, cells)} of the ink unlike`,
      );
    } finally {
      await page.emulateMedia({ colorScheme: null });
    }
  });

  test('blends overlapping box-drawing, em-dash, and block glyphs without overshooting ink color in dark or light themes while preserving color emoji', async () => {
    await drawn(false);
    await page.locator('.tabs .tab').nth(3).click();
    await waitFor(
      async () =>
        (await seenRows(page)).some(
          ({ text, pieces }) =>
            text === seamLines[1] &&
            pieces.some(({ kind }) => kind === 'string'),
        ),
      'the seam file colored',
    );
    const checkTheme = async (scheme: 'dark' | 'light') => {
      await page.emulateMedia({ colorScheme: scheme });
      const colors = await page.evaluate(() => {
        const bgProbe = document.createElement('span');
        bgProbe.style.color = getComputedStyle(document.body).getPropertyValue(
          '--color-panel-background',
        );
        const commentProbe = document.createElement('span');
        commentProbe.className = 'syntax-comment';
        const stringProbe = document.createElement('span');
        stringProbe.className = 'syntax-string';
        const measured = [bgProbe, commentProbe, stringProbe].map((probe) => {
          document.body.append(probe);
          const parts = getComputedStyle(probe)
            .color.match(/\d+/g)
            ?.map(Number) ?? [0, 0, 0];
          probe.remove();
          return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0] as const;
        });
        return {
          ground: measured[0] ?? ([0, 0, 0] as const),
          comment: measured[1] ?? ([0, 0, 0] as const),
          string: measured[2] ?? ([0, 0, 0] as const),
        };
      });
      let shown = await seenRows(page);
      let taken = screenshotPixels(await page.screenshot());
      let ratio = taken.width / (await page.evaluate(() => innerWidth));
      await untilSettled(
        async () => {
          shown = await seenRows(page);
          const first = shown[0];
          if (first === undefined) {
            return '';
          }
          const region = await inkSeen(page, {
            left: first.left - first.column * first.advance,
            top: first.top,
            width: 45 * first.advance,
            height: seamLines.length * first.height,
          });
          taken = screenshotPixels(await page.screenshot());
          ratio = taken.width / (await page.evaluate(() => innerWidth));
          return region.hash;
        },
        `${scheme} seam canvas settled`,
        {
          accepted: () => {
            const probeRow = shown[4];
            if (probeRow === undefined) {
              return false;
            }
            const gx = Math.round(
              (probeRow.left + (30 - probeRow.column) * probeRow.advance) *
                ratio,
            );
            const gy = Math.round((probeRow.top + probeRow.height / 2) * ratio);
            const at = (gy * taken.width + gx) * 4;
            const rgb = [
              taken.bgra[at + 2] ?? 0,
              taken.bgra[at + 1] ?? 0,
              taken.bgra[at] ?? 0,
            ];
            return rgb.every(
              (channel, index) => Math.abs(channel - colors.ground[index]) <= 2,
            );
          },
        },
      );
      const runs = [
        {
          row: 0,
          fromCol: 18,
          toCol: 42,
          ink: colors.comment,
          name: 'comment ─',
        },
        {
          row: 1,
          fromCol: 15,
          toCol: 39,
          ink: colors.string,
          name: 'string ─',
        },
        {
          row: 2,
          fromCol: 14,
          toCol: 38,
          ink: colors.string,
          name: 'string —',
        },
        {
          row: 3,
          fromCol: 17,
          toCol: 41,
          ink: colors.string,
          name: 'string █',
        },
      ];
      for (const run of runs) {
        const row = shown[run.row];
        assert.ok(row !== undefined, `missing row ${run.row}`);
        const x0 = Math.round(
          (row.left + (run.fromCol - row.column) * row.advance) * ratio,
        );
        const x1 = Math.round(
          (row.left + (run.toCol - row.column) * row.advance) * ratio,
        );
        const y0 = Math.round(row.top * ratio);
        const y1 = Math.round((row.top + row.height) * ratio);
        let worst = 0;
        let inkedPixels = 0;
        for (let y = y0; y < y1; y++) {
          for (let x = x0; x < x1; x++) {
            const at = (y * taken.width + x) * 4;
            const rgb = [
              taken.bgra[at + 2] ?? 0,
              taken.bgra[at + 1] ?? 0,
              taken.bgra[at] ?? 0,
            ];
            for (let c = 0; c < 3; c++) {
              const lo = Math.min(colors.ground[c], run.ink[c]);
              const hi = Math.max(colors.ground[c], run.ink[c]);
              if (rgb[c] < lo - 3) {
                worst = Math.max(worst, lo - rgb[c]);
              }
              if (rgb[c] > hi + 3) {
                worst = Math.max(worst, rgb[c] - hi);
              }
              if (Math.abs(rgb[c] - colors.ground[c]) > 30) {
                inkedPixels++;
              }
            }
          }
        }
        assert.ok(
          inkedPixels > 50,
          `${scheme} ${run.name} had too few inked pixels: ${inkedPixels}`,
        );
        assert.strictEqual(
          worst,
          0,
          `${scheme} ${run.name} overshot ink [${run.ink.join(',')}] on ground [${colors.ground.join(',')}] by ${worst}`,
        );
      }
      const emojiRow = shown[4];
      assert.ok(emojiRow !== undefined);
      const ex0 = Math.round(
        (emojiRow.left + (15 - emojiRow.column) * emojiRow.advance) * ratio,
      );
      const ex1 = Math.round(
        (emojiRow.left + (25 - emojiRow.column) * emojiRow.advance) * ratio,
      );
      const ey0 = Math.round(emojiRow.top * ratio);
      const ey1 = Math.round((emojiRow.top + emojiRow.height) * ratio);
      let greenEmojiPixels = 0;
      for (let y = ey0; y < ey1; y++) {
        for (let x = ex0; x < ex1; x++) {
          const at = (y * taken.width + x) * 4;
          const r = taken.bgra[at + 2] ?? 0;
          const g = taken.bgra[at + 1] ?? 0;
          const b = taken.bgra[at] ?? 0;
          if (g > r + 40 && g > b + 20) {
            greenEmojiPixels++;
          }
        }
      }
      assert.ok(
        greenEmojiPixels > 10,
        `${scheme} color emoji ✅ lost its green pixels (found ${greenEmojiPixels})`,
      );
    };
    try {
      await checkTheme('dark');
      await checkTheme('light');
    } finally {
      await page.emulateMedia({ colorScheme: null });
      await show('viewer');
    }
  });
});
