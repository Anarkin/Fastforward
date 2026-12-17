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
  destroyed = false;
  private visible = true;

  constructor(private readonly place: Bounds) {}

  isDestroyed(): boolean {
    return this.destroyed;
  }

  getBounds(): Bounds {
    if (this.destroyed) {
      throw new Error('Object has been destroyed');
    }
    return this.place;
  }

  getContentBounds(): Bounds {
    if (this.destroyed) {
      throw new Error('Object has been destroyed');
    }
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

function dragOf(
  count = 2,
  moving = () => Promise.resolve(),
  onClose?: (id: string) => void,
) {
  const windows = new Map(
    Array.from({ length: count }, (_, at) => [
      String(at + 1),
      placed(at * 1000),
    ]),
  );
  const calls: string[] = [];
  const tabMoves: (readonly [string, string, number])[] = [];
  const visits: (readonly [string, unknown])[] = [];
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
    close: (id) => {
      calls.push(`close ${id}`);
      onClose?.(id);
    },
    moveContent: (window, x, y) => {
      calls.push(`move ${nameOf(window)} ${x} ${y}`);
      return moving();
    },
    asking: () => ({
      tearOff: (tab, into) => {
        calls.push(`tear ${tab} into ${into}`);
        return Promise.resolve(true);
      },
      visit: (window, visit) => {
        visits.push([window, visit]);
      },
      moveTab: (tab, into, index) => {
        tabMoves.push([tab, into, index]);
        return Promise.resolve();
      },
    }),
  });
  for (const id of windows.keys()) {
    drag.dragged(id, { kind: 'strip', strip });
  }
  const taken = (): string[] => calls.splice(0);
  return { drag, taken, windows, tabMoves, visits };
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

  test('clears an active drag when the source, floating, or target window closes without throwing on destroyed windows, re-entering, or stranding an invisible sole-tab window', () => {
    const fromClosed = dragOf(2);
    fromClosed.drag.dragged('1', start());
    fromClosed.taken();
    const source1 = fromClosed.windows.get('1');
    const torn1 = fromClosed.windows.get('3');
    assert.ok(source1 && torn1);
    source1.destroyed = true;
    fromClosed.windows.delete('1');
    fromClosed.drag.forget('1');
    assert.deepStrictEqual(
      { opacity: torn1.opacity, onTop: torn1.onTop },
      { opacity: 1, onTop: false },
    );
    assert.strictEqual(
      fromClosed.taken().filter((call) => call === 'keep spare').length,
      1,
    );
    fromClosed.drag.dragged('2', start());
    assert.strictEqual(fromClosed.taken()[0], 'spare 3 for 2');

    const soleTargetClosed = dragOf(2);
    soleTargetClosed.drag.dragged('1', {
      kind: 'strip',
      strip: { ...strip, tabs: 1 },
    });
    soleTargetClosed.drag.dragged('1', start(true));
    soleTargetClosed.drag.dragged('1', {
      kind: 'move',
      at: { x: 1300, y: 16 },
    });
    const sole = soleTargetClosed.windows.get('1');
    const target2 = soleTargetClosed.windows.get('2');
    assert.ok(sole && target2);
    assert.strictEqual(sole.opacity, 0);
    soleTargetClosed.taken();
    target2.destroyed = true;
    soleTargetClosed.windows.delete('2');
    soleTargetClosed.drag.forget('2');
    assert.deepStrictEqual(
      { opacity: sole.opacity, onTop: sole.onTop },
      { opacity: 1, onTop: false },
    );
    assert.deepStrictEqual(soleTargetClosed.tabMoves.at(-1), ['3', '1', 0]);
    const soleCalls = soleTargetClosed.taken();
    assert.strictEqual(soleCalls.includes('close 1'), false);
    assert.strictEqual(soleCalls.includes('keep spare'), true);

    const floatingDestroyed = dragOf(2);
    floatingDestroyed.drag.dragged('1', start());
    const torn3 = floatingDestroyed.windows.get('3');
    assert.ok(torn3);
    torn3.destroyed = true;
    assert.doesNotThrow(() => floatingDestroyed.drag.dragged('1', far));
    floatingDestroyed.windows.delete('3');
    floatingDestroyed.drag.forget('3');
    assert.deepStrictEqual(floatingDestroyed.tabMoves.at(-1), ['3', '1', 1]);
    floatingDestroyed.taken();
    floatingDestroyed.drag.dragged('2', start());
    assert.strictEqual(floatingDestroyed.taken()[0], 'spare 3 for 2');

    let reentrantRef!: ReturnType<typeof dragOf>;
    reentrantRef = dragOf(2, undefined, (closedId) => {
      const closing = reentrantRef.windows.get(closedId);
      if (closing !== undefined) {
        closing.destroyed = true;
        reentrantRef.windows.delete(closedId);
        reentrantRef.drag.forget(closedId);
      }
    });
    reentrantRef.drag.dragged('1', start());
    reentrantRef.drag.dragged('1', { kind: 'move', at: { x: 1300, y: 16 } });
    reentrantRef.taken();
    const src = reentrantRef.windows.get('1');
    assert.ok(src);
    src.destroyed = true;
    reentrantRef.windows.delete('1');
    reentrantRef.drag.forget('1');
    const reentrantCalls = reentrantRef.taken();
    assert.strictEqual(
      reentrantCalls.filter((call) => call === 'keep spare').length,
      1,
    );
    assert.strictEqual(reentrantCalls.includes('close 3'), true);

    const lastClosed = dragOf(2);
    lastClosed.drag.dragged('1', {
      kind: 'strip',
      strip: { ...strip, tabs: 1 },
    });
    lastClosed.drag.dragged('1', start(true));
    lastClosed.taken();
    lastClosed.windows.clear();
    lastClosed.drag.forget('1');
    assert.strictEqual(lastClosed.taken().includes('keep spare'), false);

    const cancelClose = dragOf(2);
    cancelClose.drag.closing('2');
    cancelClose.drag.dragged('2', start());
    assert.strictEqual(cancelClose.taken()[0], 'spare 3 for 2');
    cancelClose.drag.closing('2');
    cancelClose.drag.dragged('2', far);
    assert.deepStrictEqual(cancelClose.taken(), ['move 3 472 486']);
    cancelClose.drag.dragged('2', { kind: 'move', at: { x: 300, y: 16 } });
    cancelClose.taken();
    cancelClose.drag.closing('1');
    assert.deepStrictEqual(cancelClose.tabMoves.at(-1), ['3', '2', 1]);
    assert.strictEqual(cancelClose.taken().includes('close 3'), true);
    cancelClose.drag.dragged('1', start());
    assert.strictEqual(cancelClose.taken()[0], 'spare 4 for 1');
  });

  test('cancels an active cross-window drag cleanly without refilling a spare window on quit', () => {
    const soleHover = dragOf(2);
    soleHover.drag.dragged('1', {
      kind: 'strip',
      strip: { ...strip, tabs: 1 },
    });
    soleHover.drag.dragged('1', start(true));
    soleHover.drag.dragged('1', { kind: 'move', at: { x: 1300, y: 16 } });
    const win1 = soleHover.windows.get('1');
    assert.ok(win1);
    assert.strictEqual(win1.opacity, 0);
    soleHover.taken();
    soleHover.drag.cancel(false);
    assert.deepStrictEqual(
      { opacity: win1.opacity, onTop: win1.onTop },
      { opacity: 1, onTop: false },
    );
    assert.deepStrictEqual(soleHover.tabMoves.at(-1), ['3', '1', 0]);
    assert.deepStrictEqual(soleHover.visits.at(-1), ['2', undefined]);
    assert.strictEqual(soleHover.taken().includes('keep spare'), false);

    const tornHover = dragOf(2);
    tornHover.drag.dragged('1', start(false));
    tornHover.drag.dragged('1', { kind: 'move', at: { x: 1300, y: 16 } });
    tornHover.taken();
    tornHover.drag.cancel(false);
    const tornCalls = tornHover.taken();
    assert.strictEqual(tornCalls.includes('close 3'), true);
    assert.strictEqual(tornCalls.includes('keep spare'), false);
    assert.deepStrictEqual(tornHover.tabMoves.at(-1), ['3', '1', 1]);
    assert.deepStrictEqual(tornHover.visits.at(-1), ['2', undefined]);
  });
});
