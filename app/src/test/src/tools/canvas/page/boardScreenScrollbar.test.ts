import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { screenOf } from '../../../../../tools/canvas/page/boardScreen';
import { screenRows } from '../../../../../tools/canvas/page/seenScreen';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { narrow, text, unit } from '../../../../helpers/canvasScreens';

const lines = Array.from({ length: 24 }, (_, at) => `l${at}`).join('\n');

const board = (written: string): Board => ({
  nodes: [text('notes', 0, 0, 12, 8, written)],
  edges: [],
});

const right = 11;

function screened(
  written: string,
  typing?: { readonly scroll?: number; readonly head?: number },
  scroll?: number,
) {
  return screenOf({
    board: board(written),
    unit,
    view: { column: 0, row: 0, columns: 20, rows: 10 },
    widths: { char: 1, of: narrow },
    ...(scroll !== undefined && { scrolls: new Map([['notes', scroll]]) }),
    ...(typing !== undefined && {
      typing: {
        id: 'notes',
        text: written,
        anchor: typing.head ?? 0,
        head: typing.head ?? 0,
        ...(typing.scroll !== undefined && {
          scroll: typing.scroll,
          scrollFree: true as const,
        }),
      },
    }),
  });
}

function heavyRows(...asked: Parameters<typeof screened>): number[] {
  const screen = screened(...asked);
  return Array.from({ length: screen.rows }, (_, row) => row).filter(
    (row) => screen.heavy[row * screen.columns + right] === 1,
  );
}

suite('Canvas scrollbar of a box, under other nodes and on others', () => {
  test('draws a node over the thumb of another in lines of its own weight, as the thumb is a mark of the cells it thickens alone', () => {
    const screen = screenOf({
      board: {
        nodes: [
          text('notes', 0, 0, 12, 8, lines),
          text('over', 11, 1, 6, 6, 'over'),
        ],
        edges: [],
      },
      unit,
      view: { column: 0, row: 0, columns: 20, rows: 10 },
      widths: { char: 1, of: narrow },
    });
    assert.deepStrictEqual(
      Array.from({ length: 8 }, (_, row) => screen.heavy[row * 20 + 11]),
      [0, 0, 0, 0, 0, 0, 0, 0],
    );
  });

  test('keeps no scroll for a link or a file node, whose text is drawn from its start', () => {
    const url = `https://example.com/${'a'.repeat(200)}`;
    const screen = screenOf({
      board: {
        nodes: [
          {
            id: 'link',
            type: 'link',
            url,
            x: 0,
            y: 0,
            width: 12 * unit.width,
            height: 8 * unit.height,
          },
        ],
        edges: [],
      },
      unit,
      view: { column: 0, row: 0, columns: 20, rows: 10 },
      widths: { char: 1, of: narrow },
      scrolls: new Map([['link', 3]]),
    });
    assert.match(screenRows(screen)[1] ?? '', /https/);
  });
});

suite('Canvas scrollbar of a box', () => {
  test('thickens the right border of a box typed in along a thumb as long as the share of its rows it shows and as far down as it is scrolled, as a scrollbar drawn in box-drawing lines', () => {
    assert.deepStrictEqual(heavyRows(lines, {}), [1, 2]);
    assert.deepStrictEqual(heavyRows(lines, { scroll: 9 }), [3, 4]);
    assert.deepStrictEqual(heavyRows(lines, { scroll: 18 }), [5, 6]);
    assert.deepStrictEqual(heavyRows(lines, { head: lines.length }), [5, 6]);
  });

  test('scrolls a box not typed in to where the wheel left it, with its thumb there, and draws no thumb on a box whose rows all show', () => {
    assert.deepStrictEqual(heavyRows(lines), [1, 2]);
    assert.deepStrictEqual(heavyRows(lines, undefined, 18), [5, 6]);
    assert.match(screenRows(screened(lines, undefined, 18))[1] ?? '', /l18/);
    assert.deepStrictEqual(heavyRows('short', {}), []);
    assert.deepStrictEqual(heavyRows('short'), []);
  });
});
