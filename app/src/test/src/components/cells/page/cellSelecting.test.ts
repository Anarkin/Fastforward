import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { CellSelecting } from '../../../../../components/cells/page/cellSelecting';
import type { ScreenRow } from '../../../../../components/cells/page/lines';
import {
  hexLine,
  hexRow,
  hexShape,
} from '../../../../../components/viewer/page/hex';
import { noop } from '../../../../helpers/fixtures';
import { metrics, rowOf, shown } from './cellFixtures';

const texts = [
  'first word',
  'second word',
  'third',
  'fourth word',
  'fifth',
  'sixth word',
];

function rowsOf(): ScreenRow[] {
  let start = 0;
  return texts.map((text) => {
    const row = rowOf(text, start);
    start = row.end;
    return row;
  });
}

const all = rowsOf();

const at = (row: number, char: number) => ({ start: all[row]?.start, char });

function makeHexRow(offset: number, text: string): ScreenRow {
  const line = hexLine(hexRow(offset, [...Buffer.from(text)], 8)).text;
  return {
    start: offset,
    end: offset + 16,
    row: { start: offset, end: offset + 16, text: line },
    index: 0,
    from: 0,
    to: line.length,
    indent: 0,
    breakAt: undefined,
    hanging: [],
  };
}

const pointer = (row: number, char: number, more: MouseEventInit = {}) => ({
  clientX: char * metrics.advance,
  clientY: (row + 0.5) * metrics.rowHeight,
  bubbles: true,
  detail: 1,
  ...more,
});

const rectOf = (top: number, height: number): DOMRect => ({
  x: 0,
  y: top,
  left: 0,
  top,
  width: 200,
  height,
  right: 200,
  bottom: top + height,
  toJSON: () => ({}),
});

function selectingIn(
  partial: boolean,
  options: {
    readonly area?: () => DOMRect | undefined;
    readonly onMove?: (rows: number) => void;
    readonly onHeld?: () => void;
    readonly onChanged?: () => void;
    readonly unread?: () => boolean;
  } = {},
) {
  const { window } = new JSDOM('<!doctype html><main></main>');
  const { document } = window;
  const host = document.createElement('div');
  const canvas = document.createElement('canvas');
  host.append(canvas);
  document.body.append(host);
  let held: readonly ScreenRow[] = all.slice(0, 3);
  const chosen: (string | undefined)[] = [];
  const kept: unknown[] = [];
  let copiedWhole = 0;
  const selecting = new CellSelecting(host, canvas, {
    copiedWhole: () => {
      copiedWhole += 1;
    },
    shown: () => shown(held),
    held: () => {
      options.onHeld?.();
      return held;
    },
    partial: () => partial,
    ...(options.unread !== undefined && { unread: options.unread }),
    cell: () => metrics,
    area: options.area ?? (() => undefined),
    pressedAs: (press) => (press.shiftKey ? 'extend' : 'start'),
    changed: options.onChanged ?? noop,
    began: noop,
    chosen: (copy) => chosen.push(copy),
    kept: (selection) => kept.push(selection),
    move: options.onMove ?? noop,
  });
  return {
    window,
    canvas,
    selecting,
    chosen,
    kept,
    copiedWhole: () => copiedWhole,
    press: (row: number, char: number, more: MouseEventInit = {}) =>
      host.dispatchEvent(
        new window.MouseEvent('mousedown', pointer(row, char, more)),
      ),
    drag: (row: number, char: number, more: MouseEventInit = {}) =>
      document.dispatchEvent(
        new window.MouseEvent('mousemove', pointer(row, char, more)),
      ),
    release: () => document.dispatchEvent(new window.MouseEvent('mouseup')),
    hold: (rows: readonly ScreenRow[]) => {
      held = rows;
      selecting.rowsChanged();
    },
    copied: () => {
      let copied: string | undefined;
      document.dispatchEvent(
        Object.assign(new window.Event('copy'), {
          clipboardData: {
            setData: (_: string, text: string) => {
              copied = text;
            },
          },
        }),
      );
      return copied;
    },
  };
}

suite('Text selected in cells', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  test('selects the whole text on Ctrl+A, copying the text it is given, or leaving the copy to the view that holds a part of its text, which copies what it does not hold itself', () => {
    const { selecting, copied, copiedWhole } = selectingIn(true);
    const whole = {
      anchor: { start: 0, char: 0 },
      focus: { start: 1000, char: 0 },
    };

    selecting.selectAll(whole, 'all of it');
    assert.deepStrictEqual(selecting.selection, whole);
    assert.strictEqual(copied(), 'all of it');
    assert.strictEqual(copiedWhole(), 0);

    selecting.selectAll(whole, undefined);
    assert.deepStrictEqual(selecting.selection, whole);
    assert.strictEqual(copied(), undefined);
    assert.strictEqual(copiedWhole(), 1);

    selecting.clear();
    assert.strictEqual(copied(), undefined);
    assert.strictEqual(copiedWhole(), 1);
  });

  test('extends a selection begun by a double click by whole words as it is dragged, either way from the word, and one begun by a triple click by whole lines, as the editor extends them', () => {
    const words = selectingIn(true);
    words.press(1, 8, { detail: 2 });
    assert.deepStrictEqual(words.selecting.selection, {
      anchor: at(1, 7),
      focus: at(1, 11),
    });
    words.drag(0, 2);
    assert.deepStrictEqual(words.selecting.selection, {
      anchor: at(1, 11),
      focus: at(0, 0),
    });
    words.drag(2, 2);
    assert.deepStrictEqual(words.selecting.selection, {
      anchor: at(1, 7),
      focus: at(2, 5),
    });
    words.release();

    const lines = selectingIn(true);
    lines.press(1, 3, { detail: 3 });
    lines.drag(2, 1);
    assert.deepStrictEqual(lines.selecting.selection, {
      anchor: at(1, 0),
      focus: at(2, 5),
    });
    lines.drag(0, 3);
    assert.deepStrictEqual(lines.selecting.selection, {
      anchor: at(1, 11),
      focus: at(0, 0),
    });
    lines.release();
  });

  test('marks the copies of what is selected at once once the selection is done, by a double click or a drag let go, and none while a drag goes on, rather than a quarter of a second after the selection rested, mid drag too', () => {
    const clicked = selectingIn(true);
    clicked.press(1, 8, { detail: 2 });
    clicked.release();

    assert.deepStrictEqual(clicked.chosen, ['word']);

    const dragged = selectingIn(true);
    dragged.press(1, 7);
    dragged.drag(1, 9);
    vi.advanceTimersByTime(1000);

    assert.deepStrictEqual(dragged.chosen, []);

    dragged.drag(1, 11);
    dragged.release();

    assert.deepStrictEqual(dragged.chosen, ['word']);
  });

  test('keeps what is selected, and its copies marked, once a view that holds only a part of its text holds its line no longer, and copies it as it was selected, as a file viewed dropped the selection and marked its copies no longer once scrolled a few pages on', () => {
    const view = selectingIn(true);
    const word = { anchor: at(1, 7), focus: at(1, 11) };

    view.press(1, 8, { detail: 2 });
    view.release();
    vi.advanceTimersByTime(250);
    view.hold(all.slice(3));

    assert.deepStrictEqual(view.selecting.selection, word);
    assert.deepStrictEqual(view.chosen, ['word']);
    assert.strictEqual(view.copied(), 'word');

    view.hold(all.slice(0, 3));

    assert.deepStrictEqual(view.selecting.selection, word);
    assert.deepStrictEqual(view.chosen, ['word']);
    assert.strictEqual(view.copied(), 'word');
  });

  test('drops what is selected once no row is held, as the text is another one then, and in a view that holds its whole text once the selection reaches past the rows it holds', () => {
    const part = selectingIn(true);
    part.press(1, 8, { detail: 2 });
    part.release();
    vi.advanceTimersByTime(250);
    part.hold([]);

    assert.strictEqual(part.selecting.selection, undefined);
    assert.deepStrictEqual(part.chosen, ['word', undefined]);
    assert.strictEqual(part.copied(), undefined);

    const whole = selectingIn(false);
    whole.press(2, 1, { detail: 2 });
    whole.release();
    vi.advanceTimersByTime(250);
    whole.hold(all.slice(0, 2));

    assert.strictEqual(whole.selecting.selection, undefined);
    assert.deepStrictEqual(whole.chosen, ['third', undefined]);
  });

  test('drops what is selected in a view that holds its whole text once the rows it falls on hold other text, as folding a file above a selection in a diff marked and copied the lines that came to its rows, and keeps it while they hold the same', () => {
    const whole = selectingIn(false);
    whole.press(1, 8, { detail: 2 });
    whole.release();
    vi.advanceTimersByTime(250);
    const selected = whole.selecting.selection;
    whole.hold(rowsOf());
    assert.deepStrictEqual(whole.selecting.selection, selected);

    let start = 0;
    whole.hold(
      ['first word', 'other text', 'third'].map((text) => {
        const row = rowOf(text, start);
        start = row.end;
        return row;
      }),
    );
    assert.strictEqual(whole.selecting.selection, undefined);
    assert.deepStrictEqual(whole.chosen, ['word', undefined]);
    assert.strictEqual(whole.copied(), undefined);
  });

  test('keeps the text of a selection dragged on past the rows held when it began, as far as the view moves under the pointer, and leaves out what a drag back gives up, so it is copied whole, as a file viewed dropped a selection dragged over more than the few screens it holds', () => {
    const view = selectingIn(true);

    view.press(0, 6);
    view.drag(2, 5);
    assert.strictEqual(view.copied(), 'word\nsecond word\nthird');

    view.hold(all.slice(1, 4));
    assert.deepStrictEqual(view.selecting.selection, {
      anchor: at(0, 6),
      focus: at(3, 5),
    });
    assert.strictEqual(view.copied(), 'word\nsecond word\nthird\nfourt');

    view.hold(all.slice(3, 6));
    assert.strictEqual(
      view.copied(),
      'word\nsecond word\nthird\nfourth word\nfifth\nsixth',
    );

    view.drag(0, 6);
    view.release();
    assert.deepStrictEqual(view.selecting.selection, {
      anchor: at(0, 6),
      focus: at(3, 6),
    });
    assert.strictEqual(view.copied(), 'word\nsecond word\nthird\nfourth');
  });

  test('starts a selection anew where a press with Shift lands once the text between it and where the selection ended is held no longer, as what it would reach over is not known', () => {
    const view = selectingIn(true);
    view.press(0, 6);
    view.drag(1, 6);
    view.release();
    view.hold(all.slice(4));

    view.press(1, 2, { shiftKey: true });
    view.release();

    assert.deepStrictEqual(view.selecting.selection, {
      anchor: at(5, 2),
      focus: at(5, 2),
    });
    assert.strictEqual(view.copied(), undefined);
  });

  test('tells the selection to keep once a press or a drag is done, its text with it, and nothing while it is dragged, and that there is none once it is gone, so a view shown again can bring it back', () => {
    const view = selectingIn(true);

    view.press(0, 6);
    view.drag(1, 6);
    assert.deepStrictEqual(view.kept, []);
    view.release();
    view.press(1, 8, { detail: 2 });
    view.release();
    view.hold([]);

    assert.deepStrictEqual(view.kept, [
      {
        selection: { anchor: at(0, 6), focus: at(1, 6) },
        text: 'word\nsecond',
      },
      { selection: { anchor: at(1, 7), focus: at(1, 11) }, text: 'word' },
      undefined,
    ]);
  });

  test('brings back a selection kept, its copies marked at once rather than after it rests, its text copied though its rows are held no longer, and none for a selection that is not there', () => {
    const view = selectingIn(true);
    view.hold(all.slice(4));

    view.selecting.restore({
      selection: { anchor: at(1, 7), focus: at(1, 11) },
      text: 'word',
    });

    assert.deepStrictEqual(view.selecting.selection, {
      anchor: at(1, 7),
      focus: at(1, 11),
    });
    assert.deepStrictEqual(view.chosen, ['word']);
    assert.strictEqual(view.copied(), 'word');
    view.selecting.restore(undefined);
    assert.strictEqual(view.selecting.selection, undefined);
    assert.deepStrictEqual(view.chosen, ['word', undefined]);
  });

  test('keeps autoscrolling across continuous pointer moves, stops on window blur or external mouseup, and defers whole-text scanning until release', () => {
    const moved: number[] = [];
    let heldCalls = 0;
    let changedCalls = 0;
    const area = rectOf(0, metrics.rowHeight * 2);
    const view = selectingIn(false, {
      area: () => area,
      onMove: (rows) => moved.push(rows),
      onHeld: () => {
        heldCalls += 1;
      },
      onChanged: () => {
        changedCalls += 1;
      },
    });
    view.hold(all);
    heldCalls = 0;
    let canvasTop = 0;
    view.canvas.width = 200;
    view.canvas.getBoundingClientRect = () =>
      rectOf(canvasTop, metrics.rowHeight * all.length);

    view.press(0, 0, { buttons: 1 });
    assert.strictEqual(heldCalls, 0);

    for (let step = 0; step < 5; step += 1) {
      view.drag(3, 2, { buttons: 1 });
      vi.advanceTimersByTime(20);
    }
    assert.ok(
      moved.length >= 2,
      `expected autoscroll ticks, got ${moved.length}`,
    );
    assert.strictEqual(heldCalls, 0);
    assert.deepStrictEqual(view.selecting.selection, {
      anchor: at(0, 0),
      focus: at(3, 2),
    });

    const beforeRefocus = changedCalls;
    canvasTop = -metrics.rowHeight;
    view.selecting.refocusDrag();
    assert.ok(changedCalls > beforeRefocus);
    assert.deepStrictEqual(view.selecting.selection, {
      anchor: at(0, 0),
      focus: at(4, 2),
    });

    const movedBeforeBlur = moved.length;
    view.window.dispatchEvent(new view.window.Event('blur'));
    vi.advanceTimersByTime(200);
    assert.strictEqual(moved.length, movedBeforeBlur);
    assert.ok(heldCalls > 0);
    assert.strictEqual(view.kept.length, 1);

    const externalMoved: number[] = [];
    const external = selectingIn(false, {
      area: () => area,
      onMove: (rows) => externalMoved.push(rows),
    });
    external.press(0, 0, { buttons: 1 });
    external.drag(4, 2, { buttons: 1 });
    vi.advanceTimersByTime(60);
    assert.ok(externalMoved.length > 0);
    const beforeExternalUp = externalMoved.length;
    external.drag(4, 2, { buttons: 0 });
    vi.advanceTimersByTime(200);
    assert.strictEqual(externalMoved.length, beforeExternalUp);
    assert.strictEqual(external.kept.length, 1);

    const restartedMoved: number[] = [];
    const restarted = selectingIn(false, {
      area: () => area,
      onMove: (rows) => restartedMoved.push(rows),
    });
    restarted.press(0, 0, { buttons: 1 });
    restarted.drag(4, 2, { buttons: 1 });
    vi.advanceTimersByTime(60);
    const beforeRestart = restartedMoved.length;
    assert.ok(beforeRestart > 0);
    restarted.press(0, 0, { buttons: 1 });
    vi.advanceTimersByTime(200);
    assert.strictEqual(restartedMoved.length, beforeRestart);
    restarted.release();
  });

  test('keeps what is selected in a view that reads parts of its text while the rows it falls on hold the same text, and drops it once they hold another, as a log written to kept a selection over other words', () => {
    const part = selectingIn(true);
    part.press(1, 8, { detail: 2 });
    part.release();
    vi.advanceTimersByTime(250);
    const selected = part.selecting.selection;
    part.hold(all);
    assert.deepStrictEqual(part.selecting.selection, selected);
    part.hold(all.slice(3));
    assert.deepStrictEqual(part.selecting.selection, selected);

    let start = 0;
    part.hold(
      ['first word', 'other text', 'third'].map((text) => {
        const row = rowOf(text, start);
        start = row.end;
        return row;
      }),
    );
    assert.strictEqual(part.selecting.selection, undefined);
    assert.strictEqual(part.copied(), undefined);
  });

  test('keeps what is selected while the rows it falls on are not read yet, comparing it only with their own text', () => {
    let unread = false;
    const part = selectingIn(true, { unread: () => unread });
    part.press(1, 8, { detail: 2 });
    part.release();
    vi.advanceTimersByTime(250);
    const selected = part.selecting.selection;
    const blank = all.map((row) => ({ ...row, row: { ...row.row, text: '' } }));
    unread = true;
    part.hold(blank);
    assert.deepStrictEqual(part.selecting.selection, selected);
    unread = false;
    part.hold(all);
    assert.deepStrictEqual(part.selecting.selection, selected);
    part.hold(blank);
    assert.strictEqual(part.selecting.selection, undefined);
  });

  test('keeps what is selected while none of its rows is read yet, as of a file of one row that grew', () => {
    let unread = false;
    const part = selectingIn(true, { unread: () => unread });
    part.press(1, 8, { detail: 2 });
    part.release();
    vi.advanceTimersByTime(250);
    const selected = part.selecting.selection;
    unread = true;
    part.hold([]);
    assert.deepStrictEqual(part.selecting.selection, selected);
    unread = false;
    part.hold(all);
    assert.deepStrictEqual(part.selecting.selection, selected);
  });

  test('keeps double-click-drag locked to the starting hex or text column across the boundary and across buffered windows', () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    try {
      const { window } = dom;
      const { document } = window;
      const host = document.createElement('div');
      const canvas = document.createElement('canvas');
      host.append(canvas);
      document.body.append(host);
      const hexRows = [
        makeHexRow(0x00, 'alpha beta gamma'),
        makeHexRow(0x10, 'delta epsil zeta'),
        makeHexRow(0x20, 'theta iota kappa'),
        makeHexRow(0x30, 'lambd mu nu xi!!'),
      ];
      let held: readonly ScreenRow[] = hexRows.slice(0, 2);
      const { bytesAt, textAt } = hexLine(hexRow(0, [...Buffer.from('x')], 8));
      const hexAt = (byte: number) => bytesAt + byte * 3 + (byte >= 8 ? 1 : 0);
      const selecting = new CellSelecting(host, canvas, {
        shown: () => ({ ...shown(held), shape: hexShape }),
        held: () => held,
        partial: () => true,
        cell: () => metrics,
        area: () => undefined,
        pressedAs: () => 'start',
        changed: noop,
        began: noop,
        chosen: noop,
        move: noop,
      });
      const copied = () => {
        let text: string | undefined;
        document.dispatchEvent(
          Object.assign(new window.Event('copy'), {
            clipboardData: {
              setData: (_: string, value: string) => {
                text = value;
              },
            },
          }),
        );
        return text;
      };

      host.dispatchEvent(
        new window.MouseEvent(
          'mousedown',
          pointer(0, hexAt(2) + 0.5, { detail: 2 }),
        ),
      );
      document.dispatchEvent(
        new window.MouseEvent('mousemove', pointer(0, textAt + 0.2)),
      );
      document.dispatchEvent(new window.MouseEvent('mouseup'));
      assert.strictEqual(copied(), '61 6C 70');

      held = hexRows.slice(0, 2);
      host.dispatchEvent(
        new window.MouseEvent(
          'mousedown',
          pointer(0, textAt + 1.5, { detail: 2 }),
        ),
      );
      document.dispatchEvent(
        new window.MouseEvent('mousemove', pointer(1, textAt + 1.5)),
      );
      held = hexRows.slice(1, 4);
      selecting.rowsChanged();
      document.dispatchEvent(
        new window.MouseEvent('mousemove', pointer(2, hexAt(2) + 0.5)),
      );
      document.dispatchEvent(new window.MouseEvent('mouseup'));
      assert.strictEqual(
        copied(),
        'alpha beta gammadelta epsil zetatheta iota kappalambd',
      );
      selecting.dispose();
    } finally {
      dom.window.close();
    }
  });
});
