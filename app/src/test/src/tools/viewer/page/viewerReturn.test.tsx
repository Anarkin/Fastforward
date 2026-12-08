import { ViewerTool } from '../../../../../tools/viewer/page/tool';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import {
  inViewerTool,
  viewedTextOf,
  type ShownViewer as ShownTool,
} from './viewerToolFixtures';

vi.mock('../../../../../components/syntax/page/colorer', () => ({
  startColorer: () => undefined,
  colorer: () => ({ colorParts: () => () => undefined }),
}));

const envFile = viewedTextOf(
  Array.from({ length: 60 }, (_, index) =>
    index % 6 === 3 ? `ADAM_${index}=adam` : `KEY_${index}=value`,
  ),
);

const viewing = (tab: string) =>
  ({ type: 'viewing', tab, size: envFile.size, version: '1' }) as const;

async function viewed(tool: ShownTool, tab = 'V'): Promise<void> {
  await tool.send({ type: 'show', tab, file: 'C:\\work\\.env' });
  await tool.send(viewing(tab));
  await tool.answerRows(envFile);
}

async function foundSecond(tool: ShownTool): Promise<void> {
  await tool.press('f', { ctrlKey: true });
  await tool.type('adam');
  await tool.answerFinds(envFile);
  await tool.press('Enter');
  await tool.answerRows(envFile);
  assert.strictEqual(countShown(tool), '2 of 10');
}

const findBox = ({ document }: ShownTool) =>
  document.querySelector<HTMLInputElement>('.viewer .search-box-input');

async function caretAt(tool: ShownTool, at: number): Promise<void> {
  const box = findBox(tool);
  assert.ok(box);
  box.setSelectionRange(at, at);
  await tool.keyUp('ArrowLeft');
}

const countShown = ({ document }: ShownTool) =>
  document.querySelector('.viewer .search-count')?.textContent;

const seen = ({ document }: ShownTool) =>
  document
    .querySelector<HTMLElement>('.viewer-rows .cell-rows')
    ?.seenRows?.() ?? [];

const currentRow = (tool: ShownTool) =>
  seen(tool).find(({ marks }) => marks.some(({ name }) => name === 'current'))
    ?.text;

const marked = (tool: ShownTool) =>
  seen(tool).reduce((count, { marks }) => count + marks.length, 0);

function assertFindAsLeft(tool: ShownTool): void {
  const box = findBox(tool);
  assert.ok(box, 'the find bar open');
  assert.strictEqual(box.value, 'adam');
  assert.strictEqual(countShown(tool), '2 of 10');
  assert.strictEqual(currentRow(tool), 'ADAM_9=adam');
  assert.ok(marked(tool) > 1, 'every match on screen marked');
  assert.ok(tool.document.activeElement === box, 'the focus in the box');
  assert.deepStrictEqual([box.selectionStart, box.selectionEnd], [2, 2]);
}

suite('A viewer tab shown again', () => {
  test('comes back from the tab of another tool with its find bar open, its query, the match it was at counted and marked, and the caret where it was in the box, without searching the file again', () =>
    inViewerTool(ViewerTool, async (tool) => {
      await viewed(tool);
      await foundSecond(tool);
      await caretAt(tool, 2);
      const finds = tool.posted.filter(({ type }) => type === 'findText');

      await tool.shown(false);
      await tool.send({ type: 'hide' });
      await tool.shown(true);
      await viewed(tool);

      assertFindAsLeft(tool);
      assert.deepStrictEqual(
        tool.posted.filter(({ type }) => type === 'findText'),
        finds,
      );
    }));

  test('comes back from a tab of another tool with its find as it was left, and leaves no find in a viewer tab of another file', () =>
    inViewerTool(ViewerTool, async (tool) => {
      await viewed(tool);
      await foundSecond(tool);
      await caretAt(tool, 2);

      await tool.send({ type: 'hide' });
      assert.strictEqual(findBox(tool), null);
      await viewed(tool, 'W');
      assert.strictEqual(findBox(tool), null, 'no find in another viewer');
      assert.strictEqual(marked(tool), 0);
      await viewed(tool);

      assertFindAsLeft(tool);
    }));

  test('opens find on F3 prefilled once with the search passed from Alt+F7, without opening find until asked', () =>
    inViewerTool(ViewerTool, async (tool) => {
      const suggested = {
        query: 'adam',
        options: { ...plainSearch, caseSensitive: true },
      };
      await tool.send({
        type: 'show',
        tab: 'V',
        file: 'C:\\work\\.env',
        search: suggested,
      });
      await tool.send(viewing('V'));
      await tool.answerRows(envFile);

      assert.strictEqual(findBox(tool), null, 'find stays closed on open');

      await tool.press('F3');
      await tool.answerFinds(envFile);
      await tool.answerRows(envFile);

      const box = findBox(tool);
      assert.ok(box, 'F3 opens find');
      assert.strictEqual(box.value, 'adam');
      assert.strictEqual(
        tool.document
          .querySelector('.viewer .search-toggle')
          ?.getAttribute('aria-pressed'),
        'true',
      );
      assert.strictEqual(countShown(tool), '1 of 10');
      assert.strictEqual(currentRow(tool), 'ADAM_3=adam');

      await tool.press('F3');
      await tool.answerRows(envFile);
      assert.strictEqual(countShown(tool), '2 of 10');
      assert.strictEqual(currentRow(tool), 'ADAM_9=adam');

      await tool.press('Escape');
      assert.strictEqual(findBox(tool), null);

      await tool.press('F3');
      assert.strictEqual(findBox(tool)?.value, '');
    }));

  test('prefills Markdown preview find even if F3 is pressed before viewing arrives, and clears stale suggested search when editing or closing an already-open find bar', () =>
    inViewerTool(ViewerTool, async (tool) => {
      const suggested = {
        query: 'heading',
        options: plainSearch,
      };
      await tool.send({
        type: 'show',
        tab: 'M',
        file: 'C:\\work\\notes.md',
        search: suggested,
      });
      tool.document.querySelector<HTMLElement>('.viewer button')?.focus();
      await tool.press('F3');
      assert.strictEqual(findBox(tool)?.value, 'heading');

      await tool.send({
        type: 'show',
        tab: 'M',
        file: 'C:\\work\\notes.md',
        search: { query: 'stale', options: plainSearch },
      });
      await tool.type('edited');
      await tool.press('F3');
      assert.strictEqual(findBox(tool)?.value, 'edited');

      await tool.send({
        type: 'show',
        tab: 'M',
        file: 'C:\\work\\notes.md',
        search: { query: 'dismissed', options: plainSearch },
      });
      await tool.press('Escape');
      assert.strictEqual(findBox(tool), null);
      tool.document.querySelector<HTMLElement>('.viewer button')?.focus();
      await tool.press('F3');
      assert.strictEqual(findBox(tool)?.value, '');
    }));
});
