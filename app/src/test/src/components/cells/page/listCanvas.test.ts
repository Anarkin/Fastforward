import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  ListCanvas,
  type ListView,
  type RowRecord,
} from '../../../../../components/cells/page/listCanvas';

const drawnOn = (draws: string[], name: string) => {
  const frame = { reset: () => {}, rect: () => {}, tile: () => {} };
  return {
    frame,
    under: frame,
    shaped: () => {},
    draw: () => draws.push(name),
  };
};

const viewOn = (cells: ReturnType<typeof drawnOn>) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  ({
    cells,
    runs: { generation: 0, full: false, flush: () => {}, reset: () => {} },
    originPixels: 0,
  }) as unknown as ListView;

const rowOf = (sign: string): RowRecord => ({ sign, rects: [], tiles: [] });

const shown = (...rows: RowRecord[]) =>
  rows.map((row) => ({ row, pinned: false }));

suite('List canvas', () => {
  test('draws nothing for a frame like the last, the same rows of the same key on the same surface, and draws again once a row, the key or the surface is another, as the main process answers the looks of the paths of new rows while the list scrolls and each answer drew every row again', () => {
    const draws: string[] = [];
    const list = new ListCanvas<RowRecord>('list-canvas');
    const one = viewOn(drawnOn(draws, 'one'));
    const other = viewOn(drawnOn(draws, 'other'));
    const [first, second] = [rowOf('first'), rowOf('second')];
    assert.deepStrictEqual(
      [
        list.present(one, shown(first, second), 'key'),
        list.present(one, shown(first, second), 'key'),
        list.present(one, shown(first, rowOf('second')), 'key'),
        list.present(one, shown(first), 'key'),
        list.present(one, shown(first), 'moved'),
        list.present(other, shown(first), 'moved'),
        list.present(other, shown(first), 'moved'),
      ],
      ['drawn', 'same', 'drawn', 'drawn', 'drawn', 'drawn', 'same'],
    );
    assert.deepStrictEqual(draws, ['one', 'one', 'one', 'one', 'other']);
  });
});
