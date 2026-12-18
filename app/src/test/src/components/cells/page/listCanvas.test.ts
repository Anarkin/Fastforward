import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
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
    underShaped: () => {},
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

const boxRect = () => ({ left: 0, top: 0, width: 200, height: 100 });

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

  test('clears kept row cache and last presented frame when viewOf swaps the surface or atlas tileHeight', () => {
    const draws: string[] = [];
    const list = new ListCanvas<RowRecord>('list-canvas');
    const surfaceA = drawnOn(draws, 'A');
    const viewA = viewOn(surfaceA);
    const row = rowOf('same');
    const rowsA = list.rowsFor('k', 'owner');
    rowsA.set('0', row);
    assert.strictEqual(list.present(viewA, shown(row), 'frame'), 'drawn');

    const texture = { destroy: () => {}, createView: () => ({}) };
    const fakeDevice = {
      limits: { maxTextureDimension2D: 4096 },
      createTexture: () => texture,
      queue: { copyExternalImageToTexture: () => {} },
    };
    const makeSurface = (tag: string) => ({
      device: fakeDevice,
      canvas: { parentElement: null as HTMLElement | null },
      sized: () => {},
      texturedBy: () => {},
      frame: { reset: () => {}, rect: () => {}, tile: () => {} },
      under: { reset: () => {}, rect: () => {}, tile: () => {} },
      shaped: () => {},
      underShaped: () => {},
      draw: () => draws.push(tag),
    });
    let currentSurface = makeSurface('swapped1');
    Reflect.set(list, 'held', {
      in: (el: HTMLElement) => {
        currentSurface.canvas.parentElement = el;
        return currentSurface;
      },
      dispose: () => {},
    });
    class FakeOffscreen {
      constructor(
        readonly width: number,
        readonly height: number,
      ) {}
      getContext() {
        return {
          textBaseline: '',
          fillStyle: '',
          font: '',
          letterSpacing: '',
          save: () => {},
          restore: () => {},
          beginPath: () => {},
          rect: () => {},
          clip: () => {},
          fillRect: () => {},
          fillText: () => {},
          measureText: () => ({ width: 8 }),
        };
      }
    }
    vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
    try {
      const dom = new JSDOM(
        '<!doctype html><div id="parent"><div id="host"></div></div><div id="container"></div>',
      );
      const parent = dom.window.document.getElementById('parent');
      const host = dom.window.document.getElementById('host');
      const container = dom.window.document.getElementById('container');
      assert.ok(parent && host && container);
      Reflect.set(parent, 'getBoundingClientRect', boxRect);
      Reflect.set(container, 'getBoundingClientRect', boxRect);
      Object.defineProperty(container, 'clientHeight', { value: 100 });
      const firstView = list.viewOf(host, container, 1, 18);
      assert.ok(firstView !== undefined);
      assert.strictEqual(list.rowsFor('k', 'owner').size, 0);
      const kept1 = list.rowsFor('k', 'owner');
      kept1.set('0', row);
      assert.strictEqual(list.present(firstView, shown(row), 'frame'), 'drawn');

      const secondView = list.viewOf(host, container, 1, 24);
      assert.ok(secondView !== undefined);
      assert.strictEqual(list.rowsFor('k', 'owner').size, 0);
      list.rowsFor('k', 'owner').set('0', row);
      assert.strictEqual(
        list.present(secondView, shown(row), 'frame'),
        'drawn',
      );

      currentSurface = makeSurface('swapped2');
      const thirdView = list.viewOf(host, container, 1, 24);
      assert.ok(thirdView !== undefined);
      assert.strictEqual(list.rowsFor('k', 'owner').size, 0);
      assert.strictEqual(list.present(thirdView, shown(row), 'frame'), 'drawn');
      assert.strictEqual(list.present(thirdView, shown(row), 'frame'), 'same');

      const remountedHost = dom.window.document.createElement('div');
      parent.append(remountedHost);
      const remountedView = list.viewOf(remountedHost, container, 1, 24);
      assert.ok(remountedView !== undefined);
      assert.strictEqual(
        list.present(remountedView, shown(row), 'frame'),
        'drawn',
      );
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test('replays tile records including their packed ink word into the cell frame', () => {
    const placed: unknown[][] = [];
    const frame = {
      reset: () => {},
      rect: () => {},
      tile: (...args: unknown[]) => placed.push(args),
    };
    const list = new ListCanvas<RowRecord>('list-canvas');
    const view = viewOn({
      frame,
      under: frame,
      shaped: () => {},
      underShaped: () => {},
      draw: () => 0,
    });
    const row: RowRecord = {
      sign: 'r',
      rects: [],
      tiles: [
        4, 20, 10, 0, 30, 18, 0xff111111, 0xffdddddd, 0, 20, 40, 0, 16, 18,
        0xff111111, 0,
      ],
    };

    assert.strictEqual(list.present(view, shown(row), 'k'), 'drawn');
    assert.deepStrictEqual(placed, [
      [4, 20, 10, 0, 30, 18, 0xff111111, 0xffdddddd],
      [0, 20, 40, 0, 16, 18, 0xff111111, 0],
    ]);
  });

  test('flushes and draws what fit when a fresh-atlas retry still overflows instead of leaving the canvas blank', () => {
    const events: string[] = [];
    const list = new ListCanvas<RowRecord>('list-canvas');
    const runs = {
      generation: 0,
      full: true,
      flush: () => events.push('flush'),
      reset: () => {
        events.push('reset');
        runs.generation += 1;
        runs.full = false;
      },
    };
    const frame = { reset: () => {}, rect: () => {}, tile: () => {} };
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const view = {
      cells: {
        frame,
        under: frame,
        shaped: () => {},
        underShaped: () => {},
        draw: () => events.push('draw'),
      },
      runs,
      originPixels: 0,
    } as unknown as ListView;
    const row = rowOf('dense');

    assert.strictEqual(list.present(view, shown(row), 'k'), 'full');
    assert.deepStrictEqual(events, ['reset']);

    runs.full = true;
    assert.strictEqual(list.present(view, shown(row), 'k'), 'drawn');
    assert.deepStrictEqual(events, ['reset', 'flush', 'draw', 'reset']);
  });

  test('routes pinned row shapes to underShaped unshifted and shifts unpinned row shapes by originPixels ahead of extra shapes', () => {
    const shapedCalls: unknown[][] = [];
    const underShapedCalls: unknown[][] = [];
    const frame = { reset: () => {}, rect: () => {}, tile: () => {} };
    const list = new ListCanvas<RowRecord>('list-canvas');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const view = {
      cells: {
        frame,
        under: frame,
        shaped: (...args: unknown[]) => shapedCalls.push(args),
        underShaped: (...args: unknown[]) => underShapedCalls.push(args),
        draw: () => {},
      },
      runs: { generation: 0, full: false, flush: () => {}, reset: () => {} },
      originPixels: 50,
    } as unknown as ListView;
    const pinnedRow: RowRecord = {
      sign: 'pinned',
      rects: [],
      tiles: [],
      shapes: [
        {
          kind: 'rounded',
          x: 0,
          y: 0,
          width: 200,
          height: 20,
          radius: 4,
          fill: [10, 20, 30, 1],
        },
      ],
    };
    const scrolledRow: RowRecord = {
      sign: 'scrolled',
      rects: [],
      tiles: [],
      shapes: [
        {
          kind: 'rounded',
          x: 0,
          y: 120,
          width: 200,
          height: 20,
          radius: 4,
          fill: [40, 50, 60, 1],
        },
        {
          kind: 'rect',
          x: 0,
          y: 120,
          width: 200,
          height: 1,
          fill: [80, 80, 80, 1],
        },
      ],
    };
    const extraShape = {
      kind: 'disc' as const,
      x: 10,
      y: 10,
      radius: 3,
      fill: [200, 200, 200, 1] as const,
    };

    assert.strictEqual(
      list.present(
        view,
        [
          { row: pinnedRow, pinned: true },
          { row: scrolledRow, pinned: false },
        ],
        'k',
        undefined,
        [extraShape],
        12,
      ),
      'drawn',
    );
    assert.deepStrictEqual(underShapedCalls, [[pinnedRow.shapes, 0]]);
    assert.deepStrictEqual(shapedCalls, [
      [
        [
          {
            kind: 'rounded',
            x: 0,
            y: 70,
            width: 200,
            height: 20,
            radius: 4,
            fill: [40, 50, 60, 1],
          },
          {
            kind: 'rect',
            x: 0,
            y: 70,
            width: 200,
            height: 1,
            fill: [80, 80, 80, 1],
          },
          extraShape,
        ],
        12,
      ],
    ]);
  });

  test('places under-row shapes ahead of scrolled row shapes and extra shapes after them', () => {
    const shapedCalls: unknown[][] = [];
    const frame = { reset: () => {}, rect: () => {}, tile: () => {} };
    const list = new ListCanvas<RowRecord>('list-canvas');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const view = {
      cells: {
        frame,
        under: frame,
        shaped: (...args: unknown[]) => shapedCalls.push(args),
        underShaped: () => {},
        draw: () => {},
      },
      runs: { generation: 0, full: false, flush: () => {}, reset: () => {} },
      originPixels: 20,
    } as unknown as ListView;
    const scrolledRow: RowRecord = {
      sign: 'scrolled',
      rects: [],
      tiles: [],
      shapes: [
        {
          kind: 'rounded',
          x: 0,
          y: 40,
          width: 200,
          height: 20,
          radius: 4,
          fill: [10, 40, 80, 1],
        },
      ],
    };
    const underShape = {
      kind: 'rounded' as const,
      x: 0,
      y: 0,
      width: 200,
      height: 60,
      radius: 4,
      fill: [20, 30, 40, 1] as const,
    };
    const overShape = {
      kind: 'rounded' as const,
      x: 0,
      y: 0,
      width: 200,
      height: 60,
      radius: 4,
      stroke: 1,
      fill: [0, 120, 255, 1] as const,
    };

    assert.strictEqual(
      list.present(
        view,
        [{ row: scrolledRow, pinned: false }],
        'drop',
        undefined,
        [overShape],
        0,
        [underShape],
      ),
      'drawn',
    );
    assert.deepStrictEqual(shapedCalls, [
      [
        [
          underShape,
          {
            kind: 'rounded',
            x: 0,
            y: 20,
            width: 200,
            height: 20,
            radius: 4,
            fill: [10, 40, 80, 1],
          },
          overShape,
        ],
        0,
      ],
    ]);
  });

  test('preserves frame buffers on same frames, detects pinned transitions, and shifts disc, ring, and curve shapes by originPixels', () => {
    let resets = 0;
    const shapedCalls: unknown[][] = [];
    const frame = {
      reset: () => {
        resets += 1;
      },
      rect: () => {},
      tile: () => {},
    };
    const list = new ListCanvas<RowRecord>('list-canvas');
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const view = {
      cells: {
        frame,
        under: frame,
        shaped: (...args: unknown[]) => shapedCalls.push(args),
        underShaped: () => {},
        draw: () => {},
      },
      runs: { generation: 0, full: false, flush: () => {}, reset: () => {} },
      originPixels: 25,
    } as unknown as ListView;
    const row: RowRecord = {
      sign: 'shapes',
      rects: [],
      tiles: [],
      shapes: [
        { kind: 'disc', x: 10, y: 100, radius: 4, fill: [1, 2, 3, 1] },
        {
          kind: 'ring',
          x: 20,
          y: 110,
          radius: 5,
          width: 2,
          fill: [4, 5, 6, 1],
        },
        {
          kind: 'curve',
          fromX: 0,
          fromY: 50,
          toX: 30,
          toY: 90,
          width: 2,
          fill: [7, 8, 9, 1],
          hole: { x: 15, y: 70, radius: 3 },
        },
      ],
    };

    assert.strictEqual(
      list.present(view, [{ row, pinned: false }], 'k'),
      'drawn',
    );
    const resetsAfterDraw = resets;
    assert.strictEqual(
      list.present(view, [{ row, pinned: false }], 'k'),
      'same',
    );
    assert.strictEqual(resets, resetsAfterDraw);
    assert.strictEqual(
      list.present(view, [{ row, pinned: true }], 'k'),
      'drawn',
    );
    assert.deepStrictEqual(shapedCalls[0], [
      [
        { kind: 'disc', x: 10, y: 75, radius: 4, fill: [1, 2, 3, 1] },
        {
          kind: 'ring',
          x: 20,
          y: 85,
          radius: 5,
          width: 2,
          fill: [4, 5, 6, 1],
        },
        {
          kind: 'curve',
          fromX: 0,
          fromY: 25,
          toX: 30,
          toY: 65,
          width: 2,
          fill: [7, 8, 9, 1],
          hole: { x: 15, y: 45, radius: 3 },
        },
      ],
      0,
    ]);
  });
});
