import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import { DiffTool } from '../../../../../tools/diff/page/tool';
import { inTool } from '../../../../helpers/toolFixtures';

vi.mock('../../../../../components/syntax/page/colorer', () => ({
  startColorer: () => undefined,
  colorer: () => ({ colorParts: () => () => undefined }),
}));

const makePatch = (contextBefore: number) =>
  [
    'diff --git a/a.txt b/a.txt',
    '--- a/a.txt',
    '+++ b/a.txt',
    `@@ -1,${contextBefore + 1} +1,${contextBefore + 1} @@`,
    ...Array.from({ length: contextBefore }, (_, i) => ` line ${i}`),
    '-old',
    '+new',
    '',
  ].join('\n');

suite('Refreshing the diff tab', () => {
  test('asks for the files compared to be compared again on F2 and on Ctrl+R, as the commander rereads its folders on them, for a change its watcher missed', () =>
    inTool('diff', DiffTool, async (tool) => {
      await tool.send({
        type: 'show',
        tab: 'D',
        settings: {
          diffLayout: 'sideBySide',
          ignoreWhitespace: true,
          showEntireFile: true,
        },
      });
      await tool.press('F2');
      await tool.press('r', { ctrlKey: true });
      assert.deepStrictEqual(tool.asked('refresh'), [
        { type: 'refresh', tab: 'D' },
        { type: 'refresh', tab: 'D' },
      ]);
    }));

  test('passes showEntireFile rather than compare.entire so toggling Entire File scrolls to the first change on the arriving compare and not on a later refresh', () =>
    inTool('diff', DiffTool, async (tool) => {
      await tool.send({
        type: 'show',
        tab: 'D',
        settings: {
          diffLayout: 'inline',
          ignoreWhitespace: false,
          showEntireFile: false,
        },
      });
      await tool.send({
        type: 'compare',
        compare: {
          tab: 'D',
          name: 'a.txt',
          old: '/a.txt',
          new: '/a.txt',
          patch: makePatch(3),
          entire: false,
          version: 1,
        },
      });
      await tool.settle();
      const scroller =
        tool.document.querySelector<HTMLElement>('.virtual-rows');
      assert.ok(scroller !== null);
      Object.defineProperty(scroller, 'clientHeight', {
        configurable: true,
        value: 100,
      });
      Object.defineProperty(scroller, 'scrollHeight', {
        configurable: true,
        value: 4000,
      });
      Reflect.set(
        scroller,
        'scrollTo',
        (first: ScrollToOptions | number, second?: number) => {
          if (typeof first === 'number') {
            scroller.scrollTop = second ?? 0;
          } else if (first.top !== undefined) {
            scroller.scrollTop = first.top;
          }
        },
      );
      scroller.scrollTop = 0;

      const entireButton = tool.document.querySelector<HTMLButtonElement>(
        'button[data-tip="Show the Entire File"]',
      );
      assert.ok(entireButton !== null);
      await tool.click(entireButton);
      assert.deepStrictEqual(tool.asked('setShowEntireFile'), [
        { type: 'setShowEntireFile', show: true },
      ]);

      await tool.send({
        type: 'compare',
        compare: {
          tab: 'D',
          name: 'a.txt',
          old: '/a.txt',
          new: '/a.txt',
          patch: makePatch(40),
          entire: true,
          version: 2,
        },
      });
      await tool.settle();
      assert.ok(
        scroller.scrollTop > 0,
        `expected first-change scroll after toggling entire file, got scrollTop=${scroller.scrollTop}`,
      );

      scroller.scrollTop = 0;
      await tool.send({
        type: 'compare',
        compare: {
          tab: 'D',
          name: 'a.txt',
          old: '/a.txt',
          new: '/a.txt',
          patch: makePatch(40),
          entire: true,
          version: 3,
        },
      });
      await tool.settle();
      assert.strictEqual(scroller.scrollTop, 0);
    }));
});
