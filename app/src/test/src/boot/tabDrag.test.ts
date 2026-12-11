import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { Bounds } from '../../../boot/windowPlacement';
import {
  TabDrag,
  tearsOffTabs,
  type DragHost,
  type DragWindow,
} from '../../../boot/tabDrag';
import type { DragStart, Strip, Visit } from '../../../shell/main/dragEvents';

const strip: Strip = {
  left: 8,
  right: 700,
  top: 0,
  bottom: 32,
  firstTabLeft: 8,
  tabTop: 4,
  tabs: 1,
};

const drawn: Strip = { ...strip, tabTop: 6, tabs: 1 };

class FakeWindow implements DragWindow {
  hidden = false;
  readonly moves: (readonly [number, number])[] = [];

  told: Strip | undefined = strip;

  constructor(
    readonly id: string,
    private place: Bounds,
    private visible = true,
    private readonly frame = 0,
  ) {}

  bounds(): Bounds {
    return {
      x: this.place.x - this.frame,
      y: this.place.y,
      width: this.place.width + 2 * this.frame,
      height: this.place.height + this.frame,
    };
  }

  contentBounds(): Bounds {
    return this.place;
  }

  strip(): Strip | undefined {
    return this.told;
  }

  shown(): boolean {
    return this.visible && !this.hidden;
  }

  moveContentTo(x: number, y: number): void {
    this.moves.push([x, y]);
    this.place = { ...this.place, x, y };
  }

  hide(hidden: boolean): void {
    this.hidden = hidden;
    this.visible = true;
  }

  veil(): void {
    this.hidden = true;
    this.visible = true;
  }
}

function hostOf(
  windows: FakeWindow[],
  torn = new FakeWindow('9', { x: 0, y: 0, width: 900, height: 600 }, false),
) {
  const visits: (readonly [string, Visit | undefined])[] = [];
  const moved: (readonly [string, string, number])[] = [];
  const closed: string[] = [];
  const focused: string[] = [];
  const calls: string[] = [];
  const later: (() => void)[] = [];
  torn.told = { ...strip, tabs: 0 };
  const host: DragHost = {
    windows: () => windows,
    tearOff: () => {
      windows.unshift(torn);
      return torn;
    },
    visit: (window, visit) => {
      visits.push([window, visit]);
      calls.push(`visit ${window} ${visit === undefined ? 'ends' : visit.x}`);
    },
    move: (tab, into, index) => {
      moved.push([tab, into, index]);
      calls.push(`move ${tab} ${into} ${index}`);
    },
    close: (window) => closed.push(window),
    focus: (window) => focused.push(window),
    soon: (run) => later.push(run),
  };
  return { host, visits, moved, closed, focused, calls, torn, later };
}

const start = (at: { x: number; y: number }, alone = false): DragStart => ({
  tab: '3',
  index: alone ? 0 : 1,
  grab: { x: 20, y: 10 },
  at,
  alone,
});

suite('Dragging a tab between windows', () => {
  test('tears a tab off into a window of its own, placing it so the tab stays under the pointer where it was grabbed, and follows the pointer', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const { host, torn } = hostOf([source]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    torn.told = drawn;
    drag.stripped('9');
    assert.deepStrictEqual(torn.moves.at(-1), [272, 104]);
    assert.strictEqual(torn.shown(), true);
    drag.move({ x: 1000, y: 700 });
    assert.deepStrictEqual(torn.moves.at(-1), [972, 684]);
  });

  test('keeps the window a tab is torn into unseen until its row tells it shows the tab, then places it by that row and shows it, so it never shows before its tab and content are drawn', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const { host, torn } = hostOf([source]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    assert.strictEqual(torn.shown(), false);
    drag.move({ x: 320, y: 140 });
    drag.stripped('1');
    drag.stripped('9');
    assert.strictEqual(torn.shown(), false);
    torn.told = drawn;
    drag.stripped('9');
    assert.strictEqual(torn.shown(), true);
    assert.deepStrictEqual(torn.moves.at(-1), [292, 124]);
  });

  test('shows the window a tab is torn into anyway once its row has not told it shows the tab for a while', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const { host, torn, later } = hostOf([source]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    assert.strictEqual(torn.shown(), false);
    for (const run of later) {
      run();
    }
    assert.strictEqual(torn.shown(), true);
  });

  test('places and shows nothing once the drag ends before its row told it shows the tab, as the window the tab was torn into is closed by then', () => {
    for (const end of ['cancel', 'drop'] as const) {
      const source = new FakeWindow('1', {
        x: 0,
        y: 0,
        width: 900,
        height: 600,
      });
      const other = new FakeWindow('2', {
        x: 1000,
        y: 0,
        width: 900,
        height: 600,
      });
      const { host, torn, later, closed } = hostOf([source, other]);
      const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
      assert.ok(drag);
      if (end === 'drop') {
        drag.move({ x: 1300, y: 16 });
      }
      drag[end]();
      assert.deepStrictEqual(closed, ['9'], end);
      const moves = torn.moves.length;
      for (const run of later) {
        run();
      }
      assert.deepStrictEqual(
        [torn.moves.length, torn.shown()],
        [moves, false],
        end,
      );
    }
  });

  test('moves the tab into the window whose strip is under the pointer, showing it there under the pointer while the window it was torn into hides, and back into that window once the pointer leaves the strip, before the strip stops showing it, so it never shows there at another place', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const other = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const { host, visits, moved, calls, torn } = hostOf([source, other]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    drag.move({ x: 1300, y: 16 });
    drag.move({ x: 1310, y: 16 });
    assert.strictEqual(torn.hidden, true);
    assert.deepStrictEqual(moved, [['3', '2', Number.MAX_SAFE_INTEGER]]);
    assert.deepStrictEqual(visits, [
      ['2', { tab: '3', x: 300, grabX: 20 }],
      ['2', { tab: '3', x: 310, grabX: 20 }],
    ]);
    torn.told = { ...strip, tabs: 0 };
    drag.stripped('9');
    drag.move({ x: 1300, y: 300 });
    assert.strictEqual(torn.shown(), false);
    assert.deepStrictEqual(calls.slice(-2), ['move 3 9 0', 'visit 2 ends']);
    torn.told = drawn;
    drag.stripped('9');
    assert.strictEqual(torn.shown(), true);
  });

  test('takes the strip of the window in front where windows overlap, and none where another window covers it, a pointer a little above or below a strip counting as over it', () => {
    const source = new FakeWindow('1', {
      x: 0,
      y: 400,
      width: 900,
      height: 600,
    });
    const front = new FakeWindow('2', {
      x: 500,
      y: 0,
      width: 900,
      height: 600,
    });
    const behind = new FakeWindow('3', {
      x: 0,
      y: 20,
      width: 900,
      height: 600,
    });
    const { host, visits, moved, calls } = hostOf([front, behind, source]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 420 }));
    assert.ok(drag);
    drag.move({ x: 600, y: 30 });
    assert.deepStrictEqual(visits.at(-1)?.[0], '2');
    drag.move({ x: 300, y: 30 });
    assert.deepStrictEqual(visits.at(-1)?.[0], '3');
    assert.deepStrictEqual(calls.slice(-3), [
      `move 3 3 ${Number.MAX_SAFE_INTEGER}`,
      'visit 2 ends',
      'visit 3 300',
    ]);
    drag.move({ x: 300, y: 80 });
    assert.deepStrictEqual(visits.at(-1), ['3', undefined]);
    drag.move({ x: 600, y: 100 });
    assert.strictEqual(
      visits.filter(([window, visit]) => window === '2' && visit).length,
      1,
    );
    assert.deepStrictEqual(moved, [
      ['3', '2', Number.MAX_SAFE_INTEGER],
      ['3', '3', Number.MAX_SAFE_INTEGER],
      ['3', '9', 0],
    ]);
  });

  test('moves the tab within the strip under the pointer to the place the strip tells, so it is where the strip shows it, and drops it there, closing the window it was torn into and bringing the one it is dropped on to the front', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const other = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const { host, visits, moved, closed, focused } = hostOf([source, other]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    drag.move({ x: 1300, y: 16 });
    drag.index('2', 2);
    drag.index('2', 2);
    drag.index('1', 0);
    assert.deepStrictEqual(moved, [
      ['3', '2', Number.MAX_SAFE_INTEGER],
      ['3', '2', 2],
    ]);
    drag.drop();
    assert.strictEqual(moved.length, 2);
    assert.deepStrictEqual(visits.at(-1), ['2', undefined]);
    assert.deepStrictEqual(closed, ['9']);
    assert.deepStrictEqual(focused, ['2']);
  });

  test('leaves the tab in the window it was torn into when dropped over no strip, bringing that window to the front', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const { host, moved, closed, focused, torn } = hostOf([source]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    drag.drop();
    assert.deepStrictEqual(moved, []);
    assert.deepStrictEqual(closed, []);
    assert.deepStrictEqual(focused, ['9']);
    assert.strictEqual(torn.shown(), true);
  });

  test('puts the tab back where it was once the drag is cancelled, from the window torn into or the strip it shows in, bringing the window it came from to the front', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    const other = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const { host, visits, moved, closed, focused } = hostOf([source, other]);
    const drag = TabDrag.start(host, source, start({ x: 300, y: 120 }));
    assert.ok(drag);
    drag.move({ x: 1300, y: 16 });
    drag.cancel();
    assert.deepStrictEqual(visits.at(-1), ['2', undefined]);
    assert.deepStrictEqual(moved, [
      ['3', '2', Number.MAX_SAFE_INTEGER],
      ['3', '1', 1],
    ]);
    assert.deepStrictEqual(closed, ['9']);
    assert.deepStrictEqual(focused, ['1']);
  });

  test('moves the window itself when its only tab is dragged, moving the tab into a strip and back, closing the window once the tab is dropped into another, or putting it back where it was with its tab once cancelled', () => {
    const source = new FakeWindow('1', {
      x: 100,
      y: 100,
      width: 900,
      height: 600,
    });
    const other = new FakeWindow('2', {
      x: 1200,
      y: 0,
      width: 900,
      height: 600,
    });
    const { host, moved, closed, focused } = hostOf([source, other]);
    const drag = TabDrag.start(host, source, start({ x: 400, y: 116 }, true));
    assert.ok(drag);
    assert.strictEqual(drag.window, '1');
    drag.move({ x: 500, y: 216 });
    assert.deepStrictEqual(source.moves.at(-1), [472, 202]);
    drag.cancel();
    assert.deepStrictEqual(source.moves.at(-1), [100, 100]);
    assert.deepStrictEqual(moved, []);
    assert.deepStrictEqual(focused, ['1']);

    const back = TabDrag.start(host, source, start({ x: 400, y: 116 }, true));
    assert.ok(back);
    back.move({ x: 1500, y: 16 });
    back.move({ x: 1500, y: 300 });
    assert.strictEqual(source.hidden, false);
    back.move({ x: 1500, y: 16 });
    back.cancel();
    assert.deepStrictEqual(moved, [
      ['3', '2', Number.MAX_SAFE_INTEGER],
      ['3', '1', 0],
      ['3', '2', Number.MAX_SAFE_INTEGER],
      ['3', '1', 0],
    ]);
    assert.deepStrictEqual(source.moves.at(-1), [100, 100]);
    assert.strictEqual(source.hidden, false);
    assert.deepStrictEqual(closed, []);
    moved.length = 0;

    const again = TabDrag.start(host, source, start({ x: 400, y: 116 }, true));
    assert.ok(again);
    again.move({ x: 1500, y: 16 });
    assert.strictEqual(source.hidden, true);
    again.index('2', 0);
    again.drop();
    assert.deepStrictEqual(moved, [
      ['3', '2', Number.MAX_SAFE_INTEGER],
      ['3', '2', 0],
    ]);
    assert.deepStrictEqual(closed, ['1']);
  });

  test('moves the window of its only tab by its content, so the tab stays under the pointer whatever frame the system draws around the window, and puts its content back where it was once cancelled', () => {
    const source = new FakeWindow(
      '1',
      { x: 100, y: 100, width: 900, height: 600 },
      true,
      9,
    );
    const other = new FakeWindow('2', {
      x: 1200,
      y: 0,
      width: 900,
      height: 600,
    });
    const { host } = hostOf([source, other]);
    const drag = TabDrag.start(host, source, start({ x: 400, y: 116 }, true));
    assert.ok(drag);
    drag.move({ x: 500, y: 216 });
    const { x, y } = source.contentBounds();
    assert.deepStrictEqual([x, y], [472, 202]);
    drag.cancel();
    const back = source.contentBounds();
    assert.deepStrictEqual([back.x, back.y], [100, 100]);
  });

  test('starts no drag while the window dragged from has not told where its strip is', () => {
    const source = new FakeWindow('1', { x: 0, y: 0, width: 900, height: 600 });
    source.told = undefined;
    const { host } = hostOf([source]);
    assert.strictEqual(
      TabDrag.start(host, source, start({ x: 300, y: 120 })),
      undefined,
    );
  });

  test('forgets closed source, floating, or target windows cleanly and recovers when drop sees a dead target', () => {
    const sourceA = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const otherA = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const a = hostOf([sourceA, otherA]);
    const dragA = TabDrag.start(a.host, sourceA, start({ x: 300, y: 120 }));
    assert.ok(dragA);
    assert.strictEqual(dragA.involves('999'), false);
    dragA.move({ x: 1300, y: 16 });
    assert.strictEqual(dragA.involves('1'), true);
    dragA.forget('1');
    assert.deepStrictEqual(a.visits.at(-1), ['2', undefined]);
    assert.deepStrictEqual(a.closed, ['9']);
    assert.deepStrictEqual(a.focused, ['2']);

    const sourceSelf = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const selfHost = hostOf([sourceSelf]);
    const dragSelf = TabDrag.start(
      selfHost.host,
      sourceSelf,
      start({ x: 300, y: 120 }),
    );
    assert.ok(dragSelf);
    dragSelf.move({ x: 300, y: 16 });
    const visitsBefore = selfHost.visits.length;
    dragSelf.forget('1');
    assert.strictEqual(selfHost.visits.length, visitsBefore);
    assert.deepStrictEqual(selfHost.closed, ['9']);
    assert.deepStrictEqual(selfHost.focused, []);

    const sourceNoTarget = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const noTarget = hostOf([sourceNoTarget]);
    const dragNoTarget = TabDrag.start(
      noTarget.host,
      sourceNoTarget,
      start({ x: 300, y: 120 }),
    );
    assert.ok(dragNoTarget);
    dragNoTarget.forget('1');
    assert.strictEqual(noTarget.torn.shown(), true);
    assert.deepStrictEqual(noTarget.focused, ['9']);
    assert.deepStrictEqual(noTarget.closed, []);

    const sourceAlone = new FakeWindow('1', {
      x: 100,
      y: 100,
      width: 900,
      height: 600,
    });
    const aloneHost = hostOf([sourceAlone]);
    const dragAlone = TabDrag.start(
      aloneHost.host,
      sourceAlone,
      start({ x: 400, y: 116 }, true),
    );
    assert.ok(dragAlone);
    dragAlone.forget('1');
    assert.deepStrictEqual(aloneHost.moved, []);
    assert.deepStrictEqual(aloneHost.closed, []);
    assert.deepStrictEqual(aloneHost.focused, []);

    const sourceB = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const otherB = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const b = hostOf([sourceB, otherB]);
    const dragB = TabDrag.start(b.host, sourceB, start({ x: 300, y: 120 }));
    assert.ok(dragB);
    dragB.move({ x: 1300, y: 16 });
    dragB.forget('9');
    assert.deepStrictEqual(b.closed, []);
    assert.deepStrictEqual(b.visits.at(-1), ['2', undefined]);
    assert.deepStrictEqual(b.moved.at(-1), ['3', '1', 1]);
    assert.deepStrictEqual(b.focused, ['1']);

    const sourceFloatAlone = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const floatAlone = hostOf([sourceFloatAlone]);
    const dragFloatAlone = TabDrag.start(
      floatAlone.host,
      sourceFloatAlone,
      start({ x: 300, y: 120 }),
    );
    assert.ok(dragFloatAlone);
    dragFloatAlone.forget('9');
    assert.deepStrictEqual(floatAlone.closed, []);
    assert.deepStrictEqual(floatAlone.moved, [['3', '1', 1]]);
    assert.deepStrictEqual(floatAlone.focused, ['1']);

    const sourceTargetAlone = new FakeWindow('1', {
      x: 100,
      y: 100,
      width: 900,
      height: 600,
    });
    const otherTargetAlone = new FakeWindow('2', {
      x: 1200,
      y: 0,
      width: 900,
      height: 600,
    });
    const targetAlone = hostOf([sourceTargetAlone, otherTargetAlone]);
    const dragTargetAlone = TabDrag.start(
      targetAlone.host,
      sourceTargetAlone,
      start({ x: 400, y: 116 }, true),
    );
    assert.ok(dragTargetAlone);
    dragTargetAlone.move({ x: 1500, y: 16 });
    dragTargetAlone.forget('2');
    assert.deepStrictEqual(targetAlone.moved.at(-1), ['3', '1', 0]);
    assert.deepStrictEqual(targetAlone.visits.at(-1), ['2', undefined]);
    assert.deepStrictEqual(sourceTargetAlone.moves.at(-1), [100, 100]);
    assert.strictEqual(sourceTargetAlone.hidden, false);
    assert.deepStrictEqual(targetAlone.closed, []);
    assert.deepStrictEqual(targetAlone.focused, ['1']);

    const sourceTargetTorn = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const otherTargetTorn = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const targetTorn = hostOf([sourceTargetTorn, otherTargetTorn]);
    const dragTargetTorn = TabDrag.start(
      targetTorn.host,
      sourceTargetTorn,
      start({ x: 300, y: 120 }),
    );
    assert.ok(dragTargetTorn);
    dragTargetTorn.move({ x: 1300, y: 16 });
    dragTargetTorn.forget('2');
    assert.deepStrictEqual(targetTorn.moved.at(-1), ['3', '1', 1]);
    assert.deepStrictEqual(targetTorn.visits.at(-1), ['2', undefined]);
    assert.deepStrictEqual(targetTorn.closed, ['9']);
    assert.deepStrictEqual(targetTorn.focused, ['1']);

    const sourceDeadDrop = new FakeWindow('1', {
      x: 0,
      y: 0,
      width: 900,
      height: 600,
    });
    const otherDeadDrop = new FakeWindow('2', {
      x: 1000,
      y: 0,
      width: 900,
      height: 600,
    });
    const windowsDeadDrop = [sourceDeadDrop, otherDeadDrop];
    const deadDrop = hostOf(windowsDeadDrop);
    const dragDeadDrop = TabDrag.start(
      deadDrop.host,
      sourceDeadDrop,
      start({ x: 1300, y: 16 }),
    );
    assert.ok(dragDeadDrop);
    assert.strictEqual(deadDrop.torn.hidden, true);
    assert.deepStrictEqual(deadDrop.torn.moves, []);
    windowsDeadDrop.splice(windowsDeadDrop.indexOf(otherDeadDrop), 1);
    dragDeadDrop.drop();
    assert.deepStrictEqual(deadDrop.moved.at(-1), ['3', '9', 0]);
    assert.deepStrictEqual(deadDrop.torn.moves.at(-1), [1272, 2]);
    assert.strictEqual(deadDrop.torn.shown(), true);
    assert.deepStrictEqual(deadDrop.closed, []);
    assert.deepStrictEqual(deadDrop.focused, ['9']);
  });
});

suite('Tearing tabs off', () => {
  test('tears tabs off into windows of their own but on Wayland, where a window can neither place itself nor know where the pointer is', () => {
    assert.strictEqual(tearsOffTabs('win32', {}), true);
    assert.strictEqual(tearsOffTabs('darwin', {}), true);
    assert.strictEqual(
      tearsOffTabs('linux', { XDG_SESSION_TYPE: 'x11' }),
      true,
    );
    assert.strictEqual(
      tearsOffTabs('linux', { XDG_SESSION_TYPE: 'wayland' }),
      false,
    );
    assert.strictEqual(
      tearsOffTabs('linux', { WAYLAND_DISPLAY: 'wayland-0' }),
      false,
    );
    assert.strictEqual(tearsOffTabs('linux', {}, 'wayland'), false);
    assert.strictEqual(
      tearsOffTabs('linux', { WAYLAND_DISPLAY: 'wayland-0' }, 'x11'),
      true,
    );
  });
});
