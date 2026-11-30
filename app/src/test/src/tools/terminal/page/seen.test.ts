import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { seenScreen } from '../../../../../tools/terminal/page/seen';

type Seen = Parameters<typeof seenScreen>[0];

const lines = [
  ['g', 'o', 'n', 'e'],
  ['中', '', 'a', ''],
  ['b', '', '', ''],
];

function terminalWith(canvases: string): Seen {
  const { document } = new JSDOM(`<main>${canvases}</main>`).window;
  const element = document.querySelector('main');
  assert.ok(element);
  for (const canvas of document.querySelectorAll('canvas')) {
    canvas.getBoundingClientRect = () =>
      new document.defaultView!.DOMRect(10, 20, 32, 36);
  }
  const active = {
    cursorX: 1,
    cursorY: 1,
    baseY: 1,
    viewportY: 1,
    getLine: (y: number) => ({
      getCell: (x: number) => ({
        getChars: () => lines[y]?.[x] ?? '',
        getWidth: () =>
          lines[y]?.[x] === '中' ? 2 : lines[y]?.[x - 1] === '中' ? 0 : 1,
      }),
    }),
  };
  const terminal = {
    cols: 4,
    rows: 2,
    element,
    buffer: { active },
    getSelectionPosition: () => ({
      start: { x: 2, y: 1 },
      end: { x: 1, y: 2 },
    }),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return terminal as unknown as Seen;
}

suite('What the terminal shows', () => {
  test('tells the cells of the rows shown, a wide character in its first and nothing in its second, the selection and the cursor by the rows shown, and where its canvas draws a cell', () => {
    assert.deepStrictEqual(
      seenScreen(
        terminalWith('<canvas class="xterm-link-layer"></canvas><canvas>'),
      ),
      {
        rows: [
          ['中', '', 'a', ' '],
          ['b', ' ', ' ', ' '],
        ],
        selection: { start: { x: 2, y: 0 }, end: { x: 1, y: 1 } },
        cursor: { column: 1, row: 1, cells: 1 },
        left: 10,
        top: 20,
        advance: 8,
        rowHeight: 18,
      },
    );
  });

  test('tells nothing while WebGL draws no text, whatever else xterm.js holds', () => {
    assert.strictEqual(
      seenScreen(
        terminalWith('<canvas class="xterm-link-layer"></canvas><div></div>'),
      ),
      undefined,
    );
  });
});
