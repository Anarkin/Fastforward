import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterEach, suite, test, vi } from 'vitest';
import {
  cellBox,
  cursorCellOf,
  cursorOptions,
  drawnByPage,
  gridOf,
  PageCursor,
  type CursorTerminal,
} from '../../../../../tools/terminal/page/pageCursor';
import { cursorBlinkInterval } from '../../../../../lib/page/cursor';
import {
  defaultCursorLook,
  type CursorLook,
} from '../../../../../lib/shared/cursorSettings';

const buffer = (
  at: { x: number; y: number; base: number; viewport: number },
  width = 1,
) => ({
  cursorX: at.x,
  cursorY: at.y,
  baseY: at.base,
  viewportY: at.viewport,
  getLine: () => ({ getCell: () => ({ getWidth: () => width }) }),
});

function mountedCursor(look: CursorLook) {
  const dom = new JSDOM(
    '<!doctype html><div class="xterm"><div class="xterm-screen"><canvas width="800" height="432"></canvas></div><textarea class="xterm-helper-textarea"></textarea></div><input class="other" type="text">',
    { pretendToBeVisual: true },
  );
  const { window } = dom;
  let windowFocused = true;
  Object.assign(window.document, { hasFocus: () => windowFocused });
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', window.document);
  vi.stubGlobal('devicePixelRatio', 1);
  const element = window.document.querySelector<HTMLElement>('.xterm');
  const screen = window.document.querySelector<HTMLElement>('.xterm-screen');
  const canvas = window.document.querySelector<HTMLCanvasElement>('canvas');
  const textarea = window.document.querySelector<HTMLTextAreaElement>(
    '.xterm-helper-textarea',
  );
  const other = window.document.querySelector<HTMLInputElement>('.other');
  assert.ok(element && screen && canvas && textarea && other);
  const rect = {
    left: 0,
    top: 0,
    right: 800,
    bottom: 432,
    width: 800,
    height: 432,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
  screen.getBoundingClientRect = () => rect;
  canvas.getBoundingClientRect = () => rect;
  const options: CursorTerminal['options'] = {
    cursorBlink: look.blink,
    cursorInactiveStyle: 'none',
  };
  let refreshes = 0;
  let restyles = 0;
  let csiQ:
    ((params: (number | number[])[]) => boolean | Promise<boolean>) | undefined;
  const disposable = { dispose: () => undefined };
  const terminal: CursorTerminal = {
    parser: {
      registerCsiHandler: (ident, handler) => {
        if (ident.intermediates === ' ' && ident.final === 'q') {
          csiQ = handler;
        }
        return disposable;
      },
      registerEscHandler: () => disposable,
    },
    onRender: () => disposable,
    onCursorMove: () => disposable,
    onScroll: () => disposable,
    textarea,
    element,
    buffer: { active: buffer({ x: 3, y: 2, base: 0, viewport: 0 }) },
    rows: 24,
    cols: 80,
    options,
    refresh: () => {
      refreshes += 1;
    },
  };
  const cursor = new PageCursor(terminal, look, () => {
    restyles += 1;
  });
  return {
    window,
    screen,
    textarea,
    other,
    options,
    cursor,
    refreshes: () => refreshes,
    restyles: () => restyles,
    sendCsiQ: (params: (number | number[])[]) => {
      void csiQ?.(params);
    },
    setWindowFocused: (focused: boolean) => {
      windowFocused = focused;
    },
  };
}

suite('Cursor the page draws over the terminal', () => {
  test('outlines the cell of the cursor where the screen shows it, two cells wide on a wide character, and none while the screen is scrolled away from it', () => {
    assert.deepStrictEqual(
      cursorCellOf(buffer({ x: 3, y: 5, base: 100, viewport: 100 }), 80, 24),
      { column: 3, row: 5, cells: 1 },
    );
    assert.deepStrictEqual(
      cursorCellOf(buffer({ x: 3, y: 5, base: 100, viewport: 98 }, 2), 80, 24),
      { column: 3, row: 7, cells: 2 },
    );
    assert.strictEqual(
      cursorCellOf(buffer({ x: 3, y: 5, base: 100, viewport: 60 }), 80, 24),
      undefined,
    );
  });

  test('outlines the last column for a cursor past the end of a row, waiting to wrap, as xterm.js draws it there', () => {
    assert.deepStrictEqual(
      cursorCellOf(buffer({ x: 80, y: 5, base: 0, viewport: 0 }), 80, 24),
      { column: 79, row: 5, cells: 1 },
    );
  });

  test('places the cell on the screen by the size of its columns and rows', () => {
    assert.deepStrictEqual(
      cellBox({ left: 10, top: 20, width: 720, height: 432 }, 80, 24, {
        column: 3,
        row: 5,
        cells: 2,
      }),
      { left: 37, top: 110, width: 18, height: 18 },
    );
  });

  test('draws the underline and the outline itself, as xterm.js draws its underline a CSS pixel thick and an outline only without the focus, leaving the block and the bar to xterm.js', () => {
    assert.deepStrictEqual(
      ['block', 'bar', 'underline', 'outline'].filter((style) =>
        drawnByPage(style),
      ),
      ['underline', 'outline'],
    );
  });

  test('places the cells by the size of the canvas in device pixels, which xterm.js lays its rows out by, rather than by its screen, which it rounds to whole CSS pixels', () => {
    assert.deepStrictEqual(
      gridOf(
        { left: 10, top: 20, width: 600, height: 691 },
        { width: 900, height: 1036 },
        1.5,
      ),
      { left: 10, top: 20, width: 600, height: 1036 / 1.5 },
    );
  });

  test('hands xterm.js the style, the width of the bar in whole CSS pixels and the blinking of the setting, keeping cursorInactiveStyle none until PageCursor manages unfocused window display', () => {
    assert.deepStrictEqual(cursorOptions(defaultCursorLook), {
      cursorStyle: 'bar',
      cursorWidth: 2,
      cursorBlink: true,
      cursorInactiveStyle: 'none',
    });
    assert.deepStrictEqual(
      cursorOptions({ style: 'block', width: 3, blink: false }),
      {
        cursorStyle: 'block',
        cursorWidth: 3,
        cursorBlink: false,
        cursorInactiveStyle: 'none',
      },
    );
    for (const style of ['underline', 'outline'] as const) {
      const { cursorStyle, cursorInactiveStyle } = cursorOptions({
        style,
        width: 2,
        blink: false,
      });
      assert.deepStrictEqual(
        [cursorStyle, cursorInactiveStyle],
        ['underline', 'none'],
        style,
      );
    }
  });

  suite('PageCursor focus visibility', () => {
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    test('hides xterm block/bar inactive cursor when another control has focus, and keeps blinking it when the OS window loses focus', () => {
      vi.useFakeTimers();
      const env = mountedCursor({ style: 'block', width: 2, blink: true });
      try {
        env.cursor.draw();
        assert.strictEqual(env.options.cursorInactiveStyle, 'none');

        env.textarea.focus();
        assert.strictEqual(env.window.document.activeElement, env.textarea);

        env.setWindowFocused(false);
        env.textarea.dispatchEvent(new env.window.FocusEvent('blur'));
        assert.strictEqual(env.window.document.activeElement, env.textarea);
        assert.strictEqual(env.options.cursorInactiveStyle, 'block');

        vi.advanceTimersByTime(cursorBlinkInterval);
        assert.strictEqual(env.options.cursorInactiveStyle, 'none');
        vi.advanceTimersByTime(cursorBlinkInterval);
        assert.strictEqual(env.options.cursorInactiveStyle, 'block');

        env.setWindowFocused(true);
        env.other.focus();
        assert.strictEqual(env.window.document.activeElement, env.other);
        assert.strictEqual(env.options.cursorInactiveStyle, 'none');

        vi.advanceTimersByTime(cursorBlinkInterval * 3);
        assert.strictEqual(env.options.cursorInactiveStyle, 'none');
      } finally {
        env.cursor.dispose();
      }
    });

    test('hides page-drawn underline/outline cursor when another control has focus, and keeps it visible when the OS window loses focus', () => {
      const env = mountedCursor({ style: 'outline', width: 2, blink: true });
      try {
        env.cursor.draw();
        assert.strictEqual(env.screen.querySelector('.terminal-cursor'), null);

        env.textarea.focus();
        assert.ok(env.screen.querySelector('.terminal-cursor') !== null);

        env.setWindowFocused(false);
        env.textarea.dispatchEvent(new env.window.FocusEvent('blur'));
        assert.strictEqual(env.window.document.activeElement, env.textarea);
        assert.ok(env.screen.querySelector('.terminal-cursor') !== null);

        env.setWindowFocused(true);
        env.other.focus();
        assert.strictEqual(env.window.document.activeElement, env.other);
        assert.strictEqual(env.screen.querySelector('.terminal-cursor'), null);
      } finally {
        env.cursor.dispose();
      }
    });

    test('notifies onStyle only when switching between xterm-drawn and page-drawn cursors, not between block and bar', () => {
      const env = mountedCursor({ style: 'block', width: 2, blink: true });
      try {
        env.sendCsiQ([6]);
        env.sendCsiQ([2]);
        assert.strictEqual(env.restyles(), 0);
        env.sendCsiQ([4]);
        assert.strictEqual(env.restyles(), 1);
        env.sendCsiQ([3]);
        assert.strictEqual(env.restyles(), 1);
        env.sendCsiQ([6]);
        assert.strictEqual(env.restyles(), 2);
      } finally {
        env.cursor.dispose();
      }
    });
  });
});
