import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { shortestThumb } from '../../lib/page/scrollbarParts';
import { removeFolder, tempFolder } from '../helpers/tempFolders';
import { closeOrKill, launchApp } from './appLaunch';
import { rowsShown } from './rowsShown';
import { barOf, barParts } from './scrollbarsShown';
import { alike, textViews, views } from './scrollbarViews';
import { showTab, sizedWindow } from './tabReturns';
import { untilSettled, waitForCount } from './waits';

const rowCount = 2500;

const markedRows = [0.05, 0.5, 0.95].map((share) =>
  Math.round(rowCount * share),
);

const middleFirst = [1, 0, 2];

const numbered = (row: number) => String(row).padStart(4, '0');

const linesWith = (word: string) =>
  Array.from(
    { length: rowCount },
    (_, row) => `${numbered(row)} ${markedRows.includes(row) ? word : 'plain'}`,
  ).join('\n');

const markedText = (row: number) => `${numbered(row)} found`;

const tabOf = { diff: 0, viewer: 1, editor: 2 } as const;

const focusOf = {
  diff: undefined,
  viewer: '.viewer-body',
  editor: '.editor .editor-content',
} as const;

suite('Marks on the scrollbar of a long text', () => {
  let folder: string;
  let app: ElectronApplication;
  let page: Page;

  beforeAll(async () => {
    folder = tempFolder('scrollbar-marks');
    const profile = path.join(folder, 'profile');
    fs.mkdirSync(profile);
    const before = path.join(folder, 'before.txt');
    const after = path.join(folder, 'after.txt');
    fs.writeFileSync(before, linesWith('other'));
    fs.writeFileSync(after, linesWith('found'));
    fs.writeFileSync(
      path.join(profile, 'state.json'),
      JSON.stringify({
        tabs: [
          { id: '1', tool: 'diff', compare: { old: before, new: after } },
          { id: '2', tool: 'viewer', root: after },
          { id: '3', tool: 'editor', root: after },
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
    await sizedWindow(app);
  });

  afterAll(async () => {
    await closeOrKill(app);
    removeFolder(folder);
  });

  test('brings what a mark stands for into sight at a press of it, near either end too, in the diff, the file viewed and the file edited alike, as the marks were placed for a thumb as short as the text is long, above the middle of the least one the browser draws near the start and below it near the end, where a press missed them', async () => {
    const seen: Record<string, unknown> = {};
    for (const name of ['diff', 'viewer', 'editor'] as const) {
      await showTab(page, tabOf[name]);
      const focused = focusOf[name];
      if (focused !== undefined) {
        await page.locator(focused).first().focus();
        await page.keyboard.press('ControlOrMeta+F');
        await page.keyboard.type('found');
      }
      const marks = page.locator(
        `${views[name].marks} .scrollbar-mark.${name === 'diff' ? 'added' : 'match'}`,
      );
      await waitForCount(marks, markedRows.length, `marks of the ${name}`);
      const { box } = await barOf(page, views[name].vertical, 'vertical');
      const shown: unknown[] = [];
      for (const index of middleFirst) {
        const row = markedRows[index] ?? 0;
        const { thumb } = await barParts(page, box, 'vertical');
        assert.ok(thumb);
        const mark = await untilSettled(
          () => marks.nth(index).boundingBox(),
          `mark ${index} of the ${name} to rest`,
        );
        assert.ok(mark);
        const pressed = mark.y + mark.height / 2;
        const offThumb =
          pressed < thumb.top - 1 || pressed > thumb.top + thumb.height + 1;
        await page.mouse.click(box.left + box.width / 2, pressed);
        const rows = await untilSettled(
          () => rowsShown(page, views[name].rows),
          `the ${name} to rest at its mark ${index}`,
        );
        shown.push({
          thumb: Math.round(thumb.height),
          offThumb,
          inSight: rows.some(
            ({ text, top }) =>
              text.includes(markedText(row)) &&
              top >= box.top &&
              top < box.top + box.height,
          ),
        });
      }
      seen[name] = shown;
    }
    assert.deepStrictEqual(
      seen,
      alike(
        textViews,
        middleFirst.map(() => ({
          thumb: shortestThumb,
          offThumb: true,
          inSight: true,
        })),
      ),
      JSON.stringify(seen),
    );
  });
});
