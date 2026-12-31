import * as assert from 'node:assert';
import { EditorSelection, EditorState } from '@codemirror/state';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { plainCells } from '../../../../../lib/page/cellTable';
import { reachEvery } from '../../../../../lib/page/dragReach';
import type { TextWidths } from '../../../../../lib/page/textWidths';
import { bracketPairs } from '../../../../../components/editing/page/brackets';
import {
  blockBetween,
  edgesReached,
  editorPointing,
} from '../../../../../components/editing/page/pointing';
import { pointerHeld } from '../../../../../components/editing/page/occurrences';
import {
  EditorSurface,
  linesWrapped,
} from '../../../../../components/editing/page/surface';

const wide: TextWidths = {
  char: 1,
  of: (cluster) => (/[中文]/.test(cluster) ? 2 : 1),
};

const stateOf = (text: string, cursor = 0) =>
  EditorState.create({
    doc: text,
    selection: EditorSelection.cursor(cursor),
  });

const ranged = (
  state: EditorState,
  from: [number, number],
  to: [number, number],
) =>
  blockBetween(
    state,
    { widths: wide },
    { line: from[0], column: from[1] },
    { line: to[0], column: to[1] },
  ).map(({ anchor, head }) => [anchor, head]);

suite('Pointing at the text edited', () => {
  test('selects a block of columns over the lines dragged across, a stretch of each from the column pressed at to the column under the pointer, by the columns its characters take rather than their count, leaving out a line that ends before the block starts', () => {
    const state = stateOf(['abcdef', 'a中cdef', 'ab', 'abcdefgh'].join('\n'));

    assert.deepStrictEqual(ranged(state, [1, 2], [4, 5]), [
      [2, 5],
      [9, 11],
      [16, 16],
      [19, 22],
    ]);
    assert.deepStrictEqual(ranged(state, [4, 5], [3, 3]), [[22, 20]]);
    assert.deepStrictEqual(ranged(state, [1, 3], [1, 3]), [[3, 3]]);

    const wrapped = stateOf('abcdefghij0123456789ABCDEFGHIJ');
    const wrappedBlock = blockBetween(
      wrapped,
      { widths: wide, columns: 10 },
      { line: 1, row: 1, column: 2 },
      { line: 1, row: 2, column: 5 },
    ).map(({ anchor, head }) => [anchor, head]);
    assert.deepStrictEqual(wrappedBlock, [
      [12, 15],
      [22, 25],
    ]);

    const wrappedBackwards = blockBetween(
      wrapped,
      { widths: wide, columns: 10 },
      { line: 1, row: 2, column: 5 },
      { line: 1, row: 1, column: 2 },
    ).map(({ anchor, head }) => [anchor, head]);
    assert.deepStrictEqual(wrappedBackwards, [
      [15, 12],
      [25, 22],
    ]);

    const wrappedRightEdge = blockBetween(
      wrapped,
      { widths: wide, columns: 10 },
      { line: 1, row: 0, column: 10 },
      { line: 1, row: 2, column: 10 },
    ).map(({ anchor, head, assoc }) => [anchor, head, assoc]);
    assert.deepStrictEqual(wrappedRightEdge, [
      [10, 10, -1],
      [20, 20, -1],
      [30, 30, 1],
    ]);

    const hanging = stateOf('    abcdefghij0123456789');
    const hangingLeftOfIndent = blockBetween(
      hanging,
      { widths: wide, columns: 10 },
      { line: 1, row: 0, column: 1 },
      { line: 1, row: 1, column: 3 },
    ).map(({ anchor, head }) => [anchor, head]);
    assert.deepStrictEqual(hangingLeftOfIndent, [[1, 3]]);
  });

  test('pairs the bracket beside each cursor with the one that matches it, the one before the cursor first, and marks none beside a bracket that matches nothing or while text is selected', () => {
    assert.deepStrictEqual(bracketPairs(stateOf('a(b[c])d', 2)), [
      { from: 1, to: 2 },
      { from: 6, to: 7 },
    ]);
    assert.deepStrictEqual(bracketPairs(stateOf('a(b[c])d', 7)), [
      { from: 1, to: 2 },
      { from: 6, to: 7 },
    ]);
    assert.deepStrictEqual(bracketPairs(stateOf('a(b', 2)), []);
    assert.deepStrictEqual(
      bracketPairs(
        EditorState.create({
          doc: 'a(b)c',
          selection: EditorSelection.range(1, 2),
        }),
      ),
      [],
    );
  });

  test('scrolls a drag on once the pointer leaves the text where the text ends, to a fraction of a pixel, rather than where its height rounded to a whole pixel ends it, as at 175% the pointer passed the last row onto the scrollbar below by four tenths of a pixel and the text stood still', () => {
    const scroller = {
      getBoundingClientRect: () => ({ top: 70.25, bottom: 526.84, left: 0 }),
      clientWidth: 800,
      clientHeight: 457,
    };
    const reached = (y: number) =>
      edgesReached({ x: 100, y }, scroller, 40, {
        row: 32 / 1.75,
        column: 8,
      }).rows;
    assert.deepStrictEqual(
      [reached(526.5), reached(527.1), reached(560), reached(70)],
      [0, 1, 2, -1],
    );
  });
});

function mountedEditor(wrapped = false) {
  const { window } = new JSDOM('<!doctype html><main></main>');
  Reflect.set(
    globalThis,
    'getComputedStyle',
    window.getComputedStyle.bind(window),
  );
  const main = window.document.querySelector('main');
  assert.ok(main);
  const heldChanges: boolean[] = [];
  let charWidth = 10;
  let rowHeight = 20;
  const view = new EditorSurface(
    main,
    EditorState.create({
      doc: Array.from(
        { length: 20 },
        (_, i) => `line ${i} abcdefghijklmnopqrstuvwxyz0123456789`,
      ).join('\n'),
      extensions: [
        EditorState.allowMultipleSelections.of(true),
        ...(wrapped ? [linesWrapped.of(true)] : []),
        editorPointing,
        EditorState.transactionExtender.of((tr) => {
          for (const effect of tr.effects) {
            if (effect.is(pointerHeld)) {
              heldChanges.push(effect.value);
            }
          }
          return null;
        }),
      ],
    }),
    plainCells,
  );
  const setMetrics = (width: number, height: number) => {
    charWidth = width;
    rowHeight = height;
    view.contentDOM.style.lineHeight = `${height}px`;
  };
  setMetrics(10, 20);
  view.contentDOM.style.paddingLeft = '0px';
  view.contentDOM.style.marginLeft = '0px';
  Object.defineProperty(view, 'defaultCharacterWidth', {
    configurable: true,
    get: () => charWidth,
  });
  Object.defineProperty(view, 'defaultLineHeight', {
    configurable: true,
    get: () => rowHeight,
  });
  const rect = {
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    width: 200,
    height: 100,
    right: 200,
    bottom: 100,
    toJSON: () => ({}),
  };
  view.contentDOM.getBoundingClientRect = () => rect;
  view.scrollDOM.getBoundingClientRect = () => rect;
  Object.defineProperty(view.scrollDOM, 'clientWidth', {
    configurable: true,
    value: 200,
  });
  const scrolled: [number, number][] = [];
  view.scrollDOM.scrollBy = (x?: number | ScrollToOptions, y?: number) => {
    if (typeof x === 'number' && typeof y === 'number') {
      scrolled.push([x, y]);
    }
  };
  const mouse = (type: string, init: MouseEventInit) =>
    new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init });
  return { view, window, mouse, scrolled, heldChanges, setMetrics };
}

function restoreGlobal(
  key: string,
  descriptor: PropertyDescriptor | undefined,
): void {
  if (descriptor === undefined) {
    Reflect.deleteProperty(globalThis, key);
  } else {
    Object.defineProperty(globalThis, key, descriptor);
  }
}

suite('Pointing drag lifecycle and auto-scroll', () => {
  let savedRatio: PropertyDescriptor | undefined;
  let savedComputedStyle: PropertyDescriptor | undefined;

  beforeEach(() => {
    vi.useFakeTimers();
    savedRatio = Object.getOwnPropertyDescriptor(
      globalThis,
      'devicePixelRatio',
    );
    savedComputedStyle = Object.getOwnPropertyDescriptor(
      globalThis,
      'getComputedStyle',
    );
    Reflect.set(globalThis, 'devicePixelRatio', 1);
  });

  afterEach(() => {
    vi.useRealTimers();
    restoreGlobal('devicePixelRatio', savedRatio);
    restoreGlobal('getComputedStyle', savedComputedStyle);
  });

  test('ends an active drag and stops auto-scroll on window blur or when mousemove reports buttons === 0', () => {
    const { view, window, mouse, scrolled, heldChanges } = mountedEditor();
    try {
      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 50, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 1);
      const afterDrag = view.state.selection.main;
      assert.deepStrictEqual(heldChanges, [true]);

      window.dispatchEvent(new window.Event('blur'));
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));
      assert.deepStrictEqual(heldChanges, [true, false]);
      vi.advanceTimersByTime(reachEvery * 3);
      assert.strictEqual(scrolled.length, 1);
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 10, clientY: 10 }),
      );
      assert.strictEqual(view.state.selection.main.head, afterDrag.head);

      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 60, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 2);
      const beforeRelease = view.state.selection.main;
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 0, clientX: 10, clientY: 10 }),
      );
      window.dispatchEvent(new window.Event('blur'));
      assert.deepStrictEqual(heldChanges, [true, false, true, false]);
      assert.strictEqual(view.state.selection.main.head, beforeRelease.head);
      vi.advanceTimersByTime(reachEvery * 3);
      assert.strictEqual(scrolled.length, 2);
    } finally {
      view.destroy();
    }
  });

  test('keeps auto-scrolling vertically and horizontally during continuous mousemove without timer starvation and uses updated grid metrics', () => {
    const { view, window, mouse, scrolled, setMetrics } = mountedEditor();
    try {
      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 205, clientY: 110 }),
      );
      vi.advanceTimersByTime(reachEvery / 2);
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 206, clientY: 112 }),
      );
      vi.advanceTimersByTime(reachEvery / 2);
      assert.deepStrictEqual(scrolled, [[10, 20]]);

      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 250, clientY: 150 }),
      );
      setMetrics(12, 24);
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 2);
      assert.ok((scrolled[1]?.[0] ?? 0) > (scrolled[0]?.[0] ?? 0));
      assert.ok((scrolled[1]?.[1] ?? 0) > (scrolled[0]?.[1] ?? 0));
      assert.strictEqual((scrolled[1]?.[0] ?? 0) % 12, 0);
      assert.strictEqual((scrolled[1]?.[1] ?? 0) % 24, 0);

      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 55, clientY: 50 }),
      );
      vi.advanceTimersByTime(reachEvery * 3);
      assert.strictEqual(scrolled.length, 2);
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));
    } finally {
      view.destroy();
    }
  });

  test('clears active auto-scroll on restarted mousedown, addCursor toggle-off, and view destroy without dispatching during teardown', () => {
    const { view, window, mouse, scrolled, heldChanges } = mountedEditor();
    try {
      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 50, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 1);

      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 20, clientY: 10 }),
      );
      assert.deepStrictEqual(heldChanges, [true]);
      vi.advanceTimersByTime(reachEvery * 3);
      assert.strictEqual(scrolled.length, 1);

      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 50, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 2);
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));
      assert.deepStrictEqual(heldChanges, [true, false]);

      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));

      view.contentDOM.dispatchEvent(
        mouse('mousedown', {
          button: 0,
          buttons: 1,
          altKey: true,
          clientX: 40,
          clientY: 10,
        }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 50, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 3);
      assert.strictEqual(view.state.selection.ranges.length, 2);

      view.contentDOM.dispatchEvent(
        mouse('mousedown', {
          button: 0,
          buttons: 1,
          altKey: true,
          clientX: 40,
          clientY: 10,
        }),
      );
      assert.strictEqual(view.state.selection.ranges.length, 1);
      assert.deepStrictEqual(heldChanges, [
        true,
        false,
        true,
        false,
        true,
        false,
      ]);
      const afterToggle = view.state.selection.main;
      vi.advanceTimersByTime(reachEvery * 3);
      assert.strictEqual(scrolled.length, 3);
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 10, clientY: 10 }),
      );
      assert.strictEqual(view.state.selection.main.head, afterToggle.head);

      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 50, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.strictEqual(scrolled.length, 4);
      const heldBeforeDestroy = [...heldChanges];
      view.destroy();
      assert.deepStrictEqual(heldChanges, heldBeforeDestroy);
      vi.advanceTimersByTime(reachEvery * 3);
      assert.strictEqual(scrolled.length, 4);
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 10, clientY: 10 }),
      );
      window.dispatchEvent(new window.Event('blur'));
      assert.deepStrictEqual(heldChanges, heldBeforeDestroy);
    } finally {
      view.destroy();
    }
  });

  test('allows synthetic drag events that omit buttons on mousedown and mousemove until mouseup', () => {
    const { view, window, mouse, heldChanges } = mountedEditor();
    try {
      view.contentDOM.dispatchEvent(
        mouse('mousedown', { button: 0, buttons: 0, clientX: 10, clientY: 10 }),
      );
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 0, clientX: 70, clientY: 10 }),
      );
      assert.strictEqual(heldChanges.at(-1), true);
      assert.ok(
        view.state.selection.main.head > view.state.selection.main.anchor,
      );
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));
      assert.strictEqual(heldChanges.at(-1), false);
    } finally {
      view.destroy();
    }
  });

  test('maps active range, word, line, and block drag grips across concurrent document edits without throwing RangeError', () => {
    const { view, window, mouse } = mountedEditor();
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      errors.push(event.error);
    };
    window.addEventListener('error', onError);
    try {
      view.contentDOM.dispatchEvent(
        mouse('mousedown', {
          button: 0,
          buttons: 1,
          shiftKey: true,
          altKey: true,
          clientX: 40,
          clientY: 360,
        }),
      );
      view.dispatch({
        changes: { from: 0, to: view.state.doc.length, insert: 'short' },
      });
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 60, clientY: 130 }),
      );
      vi.advanceTimersByTime(reachEvery);
      assert.deepStrictEqual(errors, []);
      assert.ok(view.state.selection.main.head <= view.state.doc.length);
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));

      view.dispatch({
        changes: {
          from: 0,
          to: view.state.doc.length,
          insert: 'alpha beta gamma\ndelta epsilon zeta\neta theta iota',
        },
      });
      view.dispatch({
        selection: EditorSelection.create([
          EditorSelection.cursor(5),
          EditorSelection.cursor(30),
        ]),
      });
      view.contentDOM.dispatchEvent(
        mouse('mousedown', {
          button: 0,
          buttons: 1,
          altKey: true,
          clientX: 50,
          clientY: 50,
        }),
      );
      view.dispatch({
        changes: { from: 10, to: view.state.doc.length, insert: '' },
      });
      window.document.dispatchEvent(
        mouse('mousemove', { buttons: 1, clientX: 30, clientY: 10 }),
      );
      assert.deepStrictEqual(errors, []);
      assert.ok(
        view.state.selection.ranges.every(
          (range) => range.from >= 0 && range.to <= view.state.doc.length,
        ),
      );
      window.document.dispatchEvent(mouse('mouseup', { button: 0 }));

      for (const detail of [2, 3]) {
        view.dispatch({
          changes: {
            from: 0,
            to: view.state.doc.length,
            insert: 'first word line\nsecond word line\nthird word line',
          },
        });
        view.contentDOM.dispatchEvent(
          mouse('mousedown', {
            button: 0,
            buttons: 1,
            detail,
            clientX: 60,
            clientY: 50,
          }),
        );
        view.dispatch({
          changes: { from: 5, to: view.state.doc.length, insert: '' },
        });
        window.document.dispatchEvent(
          mouse('mousemove', { buttons: 1, clientX: 20, clientY: 10 }),
        );
        assert.deepStrictEqual(errors, []);
        assert.ok(view.state.selection.main.to <= view.state.doc.length);
        window.document.dispatchEvent(mouse('mouseup', { button: 0 }));
      }
    } finally {
      window.removeEventListener('error', onError);
      view.destroy();
    }

    const wrapped = mountedEditor(true);
    const wrappedErrors: unknown[] = [];
    const onWrappedError = (event: ErrorEvent) => {
      event.preventDefault();
      wrappedErrors.push(event.error);
    };
    wrapped.window.addEventListener('error', onWrappedError);
    try {
      Object.defineProperty(wrapped.view.contentDOM, 'clientWidth', {
        configurable: true,
        value: 100,
      });
      wrapped.view.refit();
      wrapped.view.contentDOM.dispatchEvent(
        wrapped.mouse('mousedown', {
          button: 0,
          buttons: 1,
          shiftKey: true,
          altKey: true,
          clientX: 40,
          clientY: 60,
        }),
      );
      wrapped.view.dispatch({
        changes: {
          from: 0,
          to: wrapped.view.state.doc.length,
          insert: 'short',
        },
      });
      wrapped.window.document.dispatchEvent(
        wrapped.mouse('mousemove', { buttons: 1, clientX: 60, clientY: 10 }),
      );
      assert.deepStrictEqual(wrappedErrors, []);
      assert.ok(
        wrapped.view.state.selection.main.head <= wrapped.view.state.doc.length,
      );
      wrapped.window.document.dispatchEvent(
        wrapped.mouse('mouseup', { button: 0 }),
      );
    } finally {
      wrapped.window.removeEventListener('error', onWrappedError);
      wrapped.view.destroy();
    }
  });
});
