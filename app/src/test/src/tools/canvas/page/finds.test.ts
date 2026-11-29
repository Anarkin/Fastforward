import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  findMarksOf,
  foundOnBoard,
  nearestFound,
} from '../../../../../tools/canvas/page/finds';
import { rowsOf } from '../../../../../tools/canvas/page/nodeText';
import type { Board } from '../../../../../tools/canvas/shared/board';
import { maxMatches } from '../../../../../lib/shared/textMatches';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { edge, text, unit } from '../../../../helpers/canvasScreens';

const seek = (query: string, options = plainSearch) => ({ query, options });

const board: Board = {
  nodes: [
    text('below', 0, 20, 20, 4, 'one plan\nanother plan'),
    text('right', 30, 0, 20, 4, 'Plan B'),
    {
      id: 'group',
      type: 'group',
      x: 0,
      y: 0,
      width: 20 * unit.width,
      height: 10 * unit.height,
      label: 'plans',
    },
    {
      id: 'file',
      type: 'file',
      x: 0,
      y: 40 * unit.height,
      width: 20 * unit.width,
      height: 4 * unit.height,
      file: 'docs/plan.md',
    },
    {
      id: 'link',
      type: 'link',
      x: 30 * unit.width,
      y: 40 * unit.height,
      width: 20 * unit.width,
      height: 4 * unit.height,
      url: 'https://example.com/plan',
    },
  ],
  edges: [
    edge({ id: 'edge', fromNode: 'below', toNode: 'file', label: 'plan it' }),
  ],
};

const shown = (found: ReturnType<typeof foundOnBoard>) =>
  found.matches.map(({ id, start, end }) => `${id}@${start}-${end}`);

suite('Canvas find', () => {
  test('finds the text sought in every node and edge label of a canvas, row by row of the board from the top and from the left within a row, each match at its place in the text of its node, its path or its URL', () => {
    assert.deepStrictEqual(shown(foundOnBoard(board, seek('plan'))), [
      'group@0-4',
      'right@0-4',
      'below@4-8',
      'below@17-21',
      'edge@0-4',
      'file@5-9',
      'link@20-24',
    ]);
  });

  test('finds in the text being typed in a node rather than in the text the board last had', () => {
    assert.deepStrictEqual(
      shown(foundOnBoard(board, seek('plan'), { id: 'right', text: 'no p' })),
      [
        'group@0-4',
        'below@4-8',
        'below@17-21',
        'edge@0-4',
        'file@5-9',
        'link@20-24',
      ],
    );
  });

  test('finds by the toggles of the find bar, a pattern within a line', () => {
    assert.deepStrictEqual(
      [
        shown(
          foundOnBoard(
            board,
            seek('Plan', { ...plainSearch, caseSensitive: true }),
          ),
        ),
        shown(
          foundOnBoard(
            board,
            seek('an.*\\n?an', { ...plainSearch, regex: true }),
          ),
        ),
        shown(foundOnBoard(board, seek('(', { ...plainSearch, regex: true }))),
        shown(foundOnBoard(board, seek(''))),
      ],
      [['right@0-4'], ['below@9-21'], [], []],
    );
  });

  test('stops at as many matches as the other views find, saying it stopped', () => {
    const many = foundOnBoard(
      {
        nodes: [text('a', 0, 0, 20, 4, 'x'.repeat(maxMatches + 5))],
        edges: [],
      },
      seek('x'),
    );
    assert.deepStrictEqual(
      [many.matches.length, many.capped],
      [maxMatches, true],
    );
    assert.strictEqual(foundOnBoard(board, seek('plan')).capped, false);
  });

  test('marks the matches of each node on the rows that draw them, at their place in their line, the current one apart', () => {
    const found = foundOnBoard(board, seek('plan'));
    const marksOf = findMarksOf(found, 3);
    const rows = rowsOf('one plan\nanother plan', undefined, undefined);
    assert.deepStrictEqual(
      rows.map((row) => marksOf('below')?.(row)),
      [
        [{ start: 4, end: 8, current: false }],
        [{ start: 8, end: 12, current: true }],
      ],
    );
    assert.strictEqual(marksOf('nothing'), undefined);
  });

  test('starts from the first match in sight, else the first below the top of the view, else the first of all', () => {
    const { matches } = foundOnBoard(board, seek('plan'));
    const at = (column: number, row: number) =>
      nearestFound(board, unit, matches, {
        column,
        row,
        columns: 20,
        rows: 10,
      });
    assert.deepStrictEqual(
      [at(28, -2), at(-40, 18), at(0, 30), at(0, 60)],
      [1, 2, 4, 0],
    );
  });
});
