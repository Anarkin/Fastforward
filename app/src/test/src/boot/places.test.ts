import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  boundsKey,
  maximizedKey,
  placesKey,
  PlaceSaver,
  savedPlace,
  withPlaces,
} from '../../../boot/places';
import { fakeTimer } from '../../helpers/fakeTimer';

const bounds = { x: 10, y: 20, width: 800, height: 600 };
const other = { x: 40, y: 50, width: 900, height: 700 };

function stateOf(values: Record<string, unknown>): (key: string) => unknown {
  return (key) => values[key];
}

suite('Window places', () => {
  test('reads where each window was and whether it was maximized', () => {
    const get = stateOf({
      [placesKey]: {
        '1': { bounds, maximized: true },
        '2': { bounds: other, maximized: false },
      },
    });
    assert.deepStrictEqual(savedPlace(get, '1', true), {
      bounds,
      maximized: true,
    });
    assert.deepStrictEqual(savedPlace(get, '2', false), {
      bounds: other,
      maximized: false,
    });
    assert.deepStrictEqual(savedPlace(get, '3', false), {
      bounds: undefined,
      maximized: false,
    });
  });

  test('puts the first window where the single window of before was, while no window has a place of its own', () => {
    const before = stateOf({ [boundsKey]: bounds, [maximizedKey]: true });
    assert.deepStrictEqual(savedPlace(before, '1', true), {
      bounds,
      maximized: true,
    });
    assert.deepStrictEqual(savedPlace(before, '2', false), {
      bounds: undefined,
      maximized: false,
    });
    const since = stateOf({
      [boundsKey]: bounds,
      [maximizedKey]: true,
      [placesKey]: {},
    });
    assert.deepStrictEqual(savedPlace(since, '1', true), {
      bounds: undefined,
      maximized: false,
    });
  });

  test('saves the place of a window beside those of the other windows still open, forgetting the places of windows closed', () => {
    const saved = {
      '1': { bounds, maximized: false },
      '2': { bounds: other, maximized: true },
      '9': { bounds, maximized: false },
    };
    assert.deepStrictEqual(
      withPlaces(saved, new Map([['2', { bounds, maximized: false }]]), [
        '1',
        '2',
        '3',
      ]),
      {
        '1': { bounds, maximized: false },
        '2': { bounds, maximized: false },
      },
    );
    assert.deepStrictEqual(
      withPlaces(saved, new Map([['2', { bounds, maximized: false }]]), ['1']),
      { '1': { bounds, maximized: false } },
    );
    assert.deepStrictEqual(
      withPlaces(undefined, new Map([['1', { bounds, maximized: true }]]), [
        '1',
      ]),
      { '1': { bounds, maximized: true } },
    );
  });

  test('updates the places of several windows at once while keeping untouched open windows and dropping closed ones', () => {
    const saved = {
      '1': { bounds, maximized: false },
      '2': { bounds: other, maximized: false },
      '9': { bounds, maximized: false },
    };
    assert.deepStrictEqual(
      withPlaces(
        saved,
        new Map([
          ['2', { bounds, maximized: true }],
          ['3', { bounds: other, maximized: false }],
        ]),
        ['1', '2', '3'],
      ),
      {
        '1': { bounds, maximized: false },
        '2': { bounds, maximized: true },
        '3': { bounds: other, maximized: false },
      },
    );
  });

  test('debounces saving window places until moves or resizes settle, batches several windows together, and cancels pending saves for forgotten windows', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const saved: (readonly string[])[] = [];
    const saver = new PlaceSaver((ids) => saved.push(ids), timer, 500);
    saver.changed('1');
    saver.changed('1');
    saver.changed('2');
    assert.deepStrictEqual(
      waiting().map((entry) => entry.ms),
      [500],
    );
    assert.deepStrictEqual(saved, []);
    await fire();
    assert.deepStrictEqual(saved, [['1', '2']]);

    saver.changed('1');
    saver.changed('2');
    saver.forget('1');
    assert.strictEqual(waiting().length, 1);
    await fire();
    assert.deepStrictEqual(saved, [['1', '2'], ['2']]);

    saver.changed('1');
    saver.forget('1');
    assert.deepStrictEqual(waiting(), []);
    assert.deepStrictEqual(saved, [['1', '2'], ['2']]);
  });
});
