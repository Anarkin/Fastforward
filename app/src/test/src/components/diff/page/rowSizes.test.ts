import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { sizeLater } from '../../../../../components/diff/page/rowSizes';

suite('The heights of the rows a diff draws', () => {
  test('are told once the update they were found in is done, before anything is painted, as the list draws again at once, which React warned of within an update', async () => {
    const told: (readonly [number, number])[] = [];
    sizeLater(
      [
        [3, 40],
        [5, 60],
      ],
      () => (index, height) => told.push([index, height]),
    );
    assert.deepStrictEqual(told, []);
    await Promise.resolve();
    assert.deepStrictEqual(told, [
      [3, 40],
      [5, 60],
    ]);
  });

  test('are not told once the diff shows something else, which finds its own', async () => {
    let asked = 0;
    sizeLater([[3, 40]], () => {
      asked += 1;
      return undefined;
    });
    await Promise.resolve();
    assert.strictEqual(asked, 1);
  });
});
