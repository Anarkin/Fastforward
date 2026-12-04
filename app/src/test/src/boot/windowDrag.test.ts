import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Bounds } from '../../../boot/windowPlacement';
import { WindowDrag, type DraggedWindow } from '../../../boot/windowDrag';
import type { DragEvent, Strip } from '../../../shell/main/dragEvents';

const strip: Strip = {
  left: 8,
  right: 700,
  top: 0,
  bottom: 32,
  firstTabLeft: 8,
  tabTop: 4,
  tabs: 2,
};

class FakeWindow implements DraggedWindow {
  opacity = 1;
  onTop = false;
  private visible = true;

  constructor(private readonly place: Bounds) {}

  isDestroyed(): boolean {
    return false;
  }

  getBounds(): Bounds {
    return this.place;
  }

  getContentBounds(): Bounds {
    return this.place;
  }

  isVisible(): boolean {
    return this.visible;
  }

  isMinimized(): boolean {
    return false;
  }

  getOpacity(): number {
    return this.opacity;
  }

  setOpacity(opacity: number): void {
    this.opacity = opacity;
  }

  showInactive(): void {
    this.visible = true;
  }

  setAlwaysOnTop(onTop: boolean): void {
    this.onTop = onTop;
  }

  restore(): void {}

  focus(): void {}
}

const placed = (x: number) =>
  new FakeWindow({ x, y: 0, width: 900, height: 600 });

function dragOf(count = 2, moving = () => Promise.resolve()) {
  const windows = new Map(
    Array.from({ length: count }, (_, at) => [
      String(at + 1),
      placed(at * 1000),
    ]),
  );
  const calls: string[] = [];
  const nameOf = (window: FakeWindow): string =>
    [...windows].find(([, each]) => each === window)?.[0] ?? '?';
  const drag = new WindowDrag<FakeWindow>({
    frontToBack: () => [...windows.keys()].toReversed(),
    windowOf: (id) => windows.get(id),
    windowCount: () => windows.size,
    takeSpare: (source) => {
      const id = String(windows.size + 1);
      calls.push(`spare ${id} for ${nameOf(source)}`);
      windows.set(id, placed(0));
      return id;
    },
    keepSpare: () => calls.push('keep spare'),
    close: (id) => calls.push(`close ${id}`),
    moveContent: (window, x, y) => {
      calls.push(`move ${nameOf(window)} ${x} ${y}`);
      return moving();
    },
    asking: () => ({
      tearOff: (tab, into) => {
        calls.push(`tear ${tab} into ${into}`);
        return Promise.resolve(true);
      },
      visit: () => undefined,
      moveTab: () => Promise.resolve(),
    }),
  });
  for (const id of windows.keys()) {
    drag.dragged(id, { kind: 'strip', strip });
  }
  const taken = (): string[] => calls.splice(0);
  return { drag, taken, windows };
}

const start = (alone = false): DragEvent => ({
  kind: 'start',
  tab: '3',
  index: alone ? 0 : 1,
  grab: { x: 20, y: 10 },
  at: { x: 300, y: 300 },
  alone,
});

const far = { kind: 'move', at: { x: 500, y: 500 } } as const;

suite('Dragging a tab out of its window', () => {
  test('runs one drag at a time, a start from another window while one runs left alone', () => {
    const { drag, taken } = dragOf();
    drag.dragged('1', start());
    assert.deepStrictEqual(taken(), [
      'spare 3 for 1',
      'tear 3 into 3',
      'move 3 272 286',
    ]);
    drag.dragged('2', start());
    assert.deepStrictEqual(taken(), []);
  });

  test('moves the tab only by the moves of the window it was dragged from, as the page of another window may send any', () => {
    const { drag, taken } = dragOf();
    drag.dragged('1', start());
    taken();
    drag.dragged('2', far);
    drag.dragged('3', far);
    assert.deepStrictEqual(taken(), []);
    drag.dragged('1', far);
    assert.deepStrictEqual(taken(), ['move 3 472 486']);
  });

  test('drops or cancels a drag only from the window it was dragged from, then lets a new one start from any window', () => {
    const { drag, taken } = dragOf();
    drag.dragged('1', start());
    taken();
    drag.dragged('2', { kind: 'drop' });
    drag.dragged('2', { kind: 'cancel' });
    drag.dragged('3', { kind: 'drop' });
    assert.deepStrictEqual(taken(), []);
    drag.dragged('1', { kind: 'cancel' });
    assert.ok(taken().includes('keep spare'));
    drag.dragged('1', { kind: 'cancel' });
    assert.deepStrictEqual(taken(), []);
    drag.dragged('2', start());
    assert.deepStrictEqual(taken().slice(0, 2), [
      'spare 4 for 2',
      'tear 3 into 4',
    ]);
  });

  test('drags the only tab of the only window nowhere, as no window would be left behind it, but moves the window of an only tab while another window is open', () => {
    for (const [count, moved] of [
      [1, []],
      [2, ['move 1 272 286']],
    ] as const) {
      const { drag, taken } = dragOf(count);
      drag.dragged('1', { kind: 'strip', strip: { ...strip, tabs: 1 } });
      drag.dragged('1', start(true));
      assert.deepStrictEqual(taken(), moved, String(count));
    }
  });

  test('leaves the window of a tab torn off in front but not on top of every window once dropped, though showing it waits for its move, as Windows moves it on a thread of its own', async () => {
    const moving: (() => void)[] = [];
    const { drag, windows } = dragOf(
      2,
      () =>
        new Promise<void>((resolve) => {
          moving.push(resolve);
        }),
    );
    drag.dragged('1', start());
    drag.dragged('1', { kind: 'drop' });
    const torn = windows.get('3');
    assert.ok(torn);
    assert.deepStrictEqual(
      { opacity: torn.opacity, onTop: torn.onTop },
      { opacity: 1, onTop: false },
    );
    assert.ok(moving.length > 0);
    for (const moved of moving) {
      moved();
    }
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(
      { opacity: torn.opacity, onTop: torn.onTop },
      { opacity: 1, onTop: false },
    );
  });
});
