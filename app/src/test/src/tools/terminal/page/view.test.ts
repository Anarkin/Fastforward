import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
import {
  screenMargin,
  screenMarginAt,
  TerminalView,
  wheelLines,
  wheelZooms,
  type Xterm,
} from '../../../../../tools/terminal/page/view';
import { noop } from '../../../../helpers/fixtures';
import { defaultCursorLook } from '../../../../../lib/shared/cursorSettings';

function posingAsXterm(fake: object): Xterm {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return fake as unknown as Xterm;
}

const quiet = () => ({ dispose: noop });

const held = (shiftKey: boolean) => ({
  ctrlKey: true,
  metaKey: false,
  altKey: false,
  shiftKey,
});

const scrolls: (() => void)[] = [];

class QuietTerminal {
  readonly parser = {
    registerCsiHandler: quiet,
    registerEscHandler: quiet,
  };
  readonly active = {
    cursorX: 0,
    cursorY: 0,
    baseY: 0,
    viewportY: 0,
    getLine: noop,
  };
  readonly buffer = { active: this.active, onBufferChange: quiet };
  onWriteParsed = quiet;
  onRender = quiet;
  onCursorMove = quiet;
  onScroll = (scrolled: () => void) => {
    scrolls.push(scrolled);
    return quiet();
  };
  onSelectionChange = quiet;
  refresh = quiet;
}

class QuietAddon {
  onContextLoss() {}
  dispose() {}
}

function withPage(
  run: (screen: HTMLElement, painted: () => void) => void,
): void {
  const dom = new JSDOM('<!doctype html><main><div></div></main>');
  dom.window.matchMedia = () =>
    Object.assign(new dom.window.EventTarget(), {
      matches: false,
      media: '',
      onchange: null,
      addListener: noop,
      removeListener: noop,
    });
  const frames: (() => void)[] = [];
  const globals = {
    requestAnimationFrame: (frame: () => void) => frames.push(frame),
    cancelAnimationFrame: noop,
    window: dom.window,
    document: dom.window.document,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    matchMedia: dom.window.matchMedia,
    addEventListener: dom.window.addEventListener.bind(dom.window),
    removeEventListener: dom.window.removeEventListener.bind(dom.window),
    devicePixelRatio: 1,
    OffscreenCanvas: class {
      getContext() {
        return null;
      }
    },
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const screen = dom.window.document.querySelector('div');
    assert.ok(screen);
    run(screen, () => {
      for (const frame of frames.splice(0)) {
        frame();
      }
    });
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Terminal view', () => {
  test('loads WebGL anew with backoff once its context is lost and resets backoff after a stable period', () => {
    vi.useFakeTimers();
    try {
      withPage((screen) => {
        const done: string[] = [];
        const losing: (() => void)[] = [];
        const posted: unknown[] = [];
        class LosingWebgl {
          onContextLoss(listener: () => void) {
            losing.push(listener);
          }
          dispose() {
            done.push('disposed');
          }
        }
        const xterm = posingAsXterm({
          Terminal: class extends QuietTerminal {
            readonly cols = 80;
            readonly rows = 24;
            readonly options = {};
            loadAddon(addon: object) {
              if (addon instanceof LosingWebgl) {
                done.push('loaded');
              }
            }
            attachCustomKeyEventHandler() {}
            onData() {}
            onResize() {}
            open() {}
            focus() {}
            dispose() {}
          },
          WebglAddon: LosingWebgl,
          UnicodeGraphemesAddon: QuietAddon,
        });
        const view = new TerminalView(xterm, screen, {
          tab: '1',
          scrollback: 1000,
          minimumContrastRatio: 4.5,
          windowsPty: undefined,
          post: (message) => posted.push(message),
          onCopy: noop,
          scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
          zoomed: () => false,
          cursor: defaultCursorLook,
          onFind: noop,
          onFound: noop,
        });
        losing[0]?.();
        losing[0]?.();
        assert.deepStrictEqual(done, ['loaded', 'disposed']);

        vi.advanceTimersByTime(99);
        assert.deepStrictEqual(done, ['loaded', 'disposed']);
        vi.advanceTimersByTime(1);
        assert.deepStrictEqual(done, ['loaded', 'disposed', 'loaded']);

        losing[1]?.();
        assert.deepStrictEqual(done, [
          'loaded',
          'disposed',
          'loaded',
          'disposed',
        ]);
        vi.advanceTimersByTime(299);
        assert.strictEqual(done.length, 4);
        vi.advanceTimersByTime(1);
        assert.deepStrictEqual(done, [
          'loaded',
          'disposed',
          'loaded',
          'disposed',
          'loaded',
        ]);

        vi.advanceTimersByTime(10_000);
        losing[2]?.();
        vi.advanceTimersByTime(100);
        assert.deepStrictEqual(done, [
          'loaded',
          'disposed',
          'loaded',
          'disposed',
          'loaded',
          'disposed',
          'loaded',
        ]);
        assert.deepStrictEqual(posted, [
          { type: 'open', tab: '1', columns: 80, rows: 24 },
        ]);
        view.dispose();
      });
    } finally {
      vi.useRealTimers();
    }
  });

  test('tells that it cannot draw where WebGL does not load at startup or after recovery retries are exhausted, and recovers from transient load failures', () => {
    vi.useFakeTimers();
    try {
      withPage((screen) => {
        const posted: unknown[] = [];
        let lose = noop;
        let failRemaining = 0;
        let constructFailRemaining = 0;
        let loaded = 0;
        let disposedAddons = 0;
        class LosingWebgl {
          constructor() {
            if (constructFailRemaining > 0) {
              constructFailRemaining -= 1;
              throw new Error('WebGL2 constructor failed');
            }
          }
          onContextLoss(listener: () => void) {
            lose = listener;
          }
          dispose() {
            disposedAddons += 1;
          }
        }
        const xterm = posingAsXterm({
          Terminal: class extends QuietTerminal {
            readonly cols = 80;
            readonly rows = 24;
            readonly options = {};
            loadAddon(addon: object) {
              if (addon instanceof LosingWebgl) {
                if (failRemaining > 0) {
                  failRemaining -= 1;
                  throw new Error('WebGL2 not supported');
                }
                loaded += 1;
              }
            }
            attachCustomKeyEventHandler() {}
            onData() {}
            onResize() {}
            open() {}
            focus() {}
            dispose() {}
          },
          WebglAddon: LosingWebgl,
          UnicodeGraphemesAddon: QuietAddon,
        });
        const options = {
          tab: '1',
          scrollback: 1000,
          minimumContrastRatio: 4.5,
          windowsPty: undefined,
          post: (message: unknown) => posted.push(message),
          onCopy: noop,
          scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
          zoomed: () => false,
          cursor: defaultCursorLook,
          onFind: noop,
          onFound: noop,
        };
        const opened = { type: 'open', tab: '1', columns: 80, rows: 24 };
        const view = new TerminalView(xterm, screen, options);
        assert.strictEqual(loaded, 1);

        failRemaining = 1;
        constructFailRemaining = 1;
        lose();
        vi.advanceTimersByTime(100);
        assert.deepStrictEqual(posted, [opened]);
        assert.strictEqual(loaded, 1);
        vi.advanceTimersByTime(300);
        assert.strictEqual(loaded, 1);
        assert.strictEqual(disposedAddons, 2);
        vi.advanceTimersByTime(1000);
        assert.strictEqual(loaded, 2);
        assert.deepStrictEqual(posted, [opened]);

        vi.advanceTimersByTime(10_000);
        disposedAddons = 0;
        failRemaining = 100;
        lose();
        vi.advanceTimersByTime(100 + 300 + 1000 + 2999);
        assert.deepStrictEqual(posted, [opened]);
        vi.advanceTimersByTime(1);
        assert.strictEqual(disposedAddons, 5);
        assert.deepStrictEqual(posted.splice(0), [opened, { type: 'noGpu' }]);
        view.dispose();

        disposedAddons = 0;
        new TerminalView(xterm, screen, options).dispose();
        assert.strictEqual(disposedAddons, 1);
        assert.deepStrictEqual(posted.splice(0), [{ type: 'noGpu' }, opened]);

        constructFailRemaining = 1;
        new TerminalView(xterm, screen, options).dispose();
        assert.deepStrictEqual(posted, [{ type: 'noGpu' }, opened]);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  test('caps repeated WebGL context-loss reloads and cancels pending recovery on dispose', () => {
    vi.useFakeTimers();
    try {
      withPage((screen) => {
        const posted: unknown[] = [];
        let loads = 0;
        let disposedAddons = 0;
        let throwOnDispose = true;
        let synchronousLoss = true;
        let latestLose = noop;
        class LoopingWebgl {
          private onLost = noop;
          onContextLoss(listener: () => void) {
            this.onLost = listener;
            latestLose = listener;
          }
          lose() {
            this.onLost();
          }
          dispose() {
            disposedAddons += 1;
            if (throwOnDispose) {
              throwOnDispose = false;
              throw new Error('dispose failed');
            }
          }
        }
        const xterm = posingAsXterm({
          Terminal: class extends QuietTerminal {
            readonly cols = 80;
            readonly rows = 24;
            readonly options = {};
            loadAddon(addon: object) {
              if (addon instanceof LoopingWebgl) {
                loads += 1;
                if (synchronousLoss) {
                  addon.lose();
                }
              }
            }
            attachCustomKeyEventHandler() {}
            onData() {}
            onResize() {}
            open() {}
            focus() {}
            dispose() {}
          },
          WebglAddon: LoopingWebgl,
          UnicodeGraphemesAddon: QuietAddon,
        });
        const options = {
          tab: '1',
          scrollback: 1000,
          minimumContrastRatio: 4.5,
          windowsPty: undefined,
          post: (message: unknown) => posted.push(message),
          onCopy: noop,
          scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
          zoomed: () => false,
          cursor: defaultCursorLook,
          onFind: noop,
          onFound: noop,
        };
        const looping = new TerminalView(xterm, screen, options);
        assert.strictEqual(loads, 1);
        vi.advanceTimersByTime(100 + 300 + 1000 + 3000 + 10_000);
        assert.strictEqual(loads, 5);
        assert.deepStrictEqual(posted, [
          { type: 'open', tab: '1', columns: 80, rows: 24 },
          { type: 'noGpu' },
        ]);
        looping.dispose();

        posted.length = 0;
        loads = 0;
        synchronousLoss = false;
        const disposed = new TerminalView(xterm, screen, options);
        assert.strictEqual(loads, 1);
        latestLose();
        disposed.dispose();
        vi.advanceTimersByTime(10_000);
        assert.strictEqual(loads, 1);
        assert.deepStrictEqual(posted.splice(0), [
          { type: 'open', tab: '1', columns: 80, rows: 24 },
        ]);

        loads = 0;
        const live = new TerminalView(xterm, screen, options);
        live.dispose();
        disposedAddons = 0;
        latestLose();
        vi.advanceTimersByTime(10_000);
        assert.strictEqual(disposedAddons, 0);
        assert.strictEqual(loads, 1);
        assert.deepStrictEqual(posted, [
          { type: 'open', tab: '1', columns: 80, rows: 24 },
        ]);
      });
    } finally {
      vi.useRealTimers();
    }
  });

  test('fits the terminal to at most 1000 columns and rows, as the shell runs at no more of them, and its lines would wrap apart from those shown', () => {
    withPage((screen) => {
      const page = screen.ownerDocument.defaultView;
      assert.ok(page);
      const cell = screen.ownerDocument.createElement('span').style;
      cell.width = '8px';
      cell.lineHeight = '16px';
      page.getComputedStyle = () => cell;
      Object.assign(globalThis, { getComputedStyle: page.getComputedStyle });
      screen.getBoundingClientRect = () =>
        new page.DOMRect(0, 0, 8 * 1150, 16 * 1200);
      const fitted = { cols: 80, rows: 24 };
      const xterm = posingAsXterm({
        Terminal: class extends QuietTerminal {
          get cols() {
            return fitted.cols;
          }
          get rows() {
            return fitted.rows;
          }
          readonly options = {};
          loadAddon() {}
          attachCustomKeyEventHandler() {}
          onData() {}
          onResize() {}
          open() {}
          focus() {}
          resize(columns: number, rows: number) {
            fitted.cols = columns;
            fitted.rows = rows;
          }
          dispose() {}
        },
        WebglAddon: QuietAddon,
        UnicodeGraphemesAddon: QuietAddon,
      });
      const posted: unknown[] = [];
      const view = new TerminalView(xterm, screen, {
        tab: '1',
        scrollback: 1000,
        minimumContrastRatio: 4.5,
        windowsPty: undefined,
        post: (message) => posted.push(message),
        onCopy: noop,
        scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
        zoomed: () => false,
        cursor: defaultCursorLook,
        onFind: noop,
        onFound: noop,
      });
      assert.deepStrictEqual(posted, [
        { type: 'open', tab: '1', columns: 1000, rows: 1000 },
      ]);
      view.dispose();
    });
  });

  test('places its scrollbar once a frame, however many lines were printed in it, as each line printed changed how much there is to scroll back and laid the page out once more, a third of a second or more for every ten thousand lines', () => {
    withPage((screen, painted) => {
      const page = screen.ownerDocument.defaultView;
      assert.ok(page);
      Object.defineProperty(page.HTMLElement.prototype, 'clientHeight', {
        configurable: true,
        get: () => 480,
      });
      const terminals: QuietTerminal[] = [];
      scrolls.length = 0;
      const xterm = posingAsXterm({
        Terminal: class extends QuietTerminal {
          readonly cols = 80;
          readonly rows = 24;
          readonly options = {};
          constructor() {
            super();
            terminals.push(this);
            Object.assign(this.active, { baseY: 10, viewportY: 10 });
          }
          loadAddon() {}
          attachCustomKeyEventHandler() {}
          onData() {}
          onResize() {}
          open() {}
          focus() {}
          dispose() {}
        },
        WebglAddon: QuietAddon,
        UnicodeGraphemesAddon: QuietAddon,
      });
      const view = new TerminalView(xterm, screen, {
        tab: '1',
        scrollback: 1000,
        minimumContrastRatio: 4.5,
        windowsPty: undefined,
        post: noop,
        onCopy: noop,
        scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
        zoomed: () => false,
        cursor: defaultCursorLook,
        onFind: noop,
        onFound: noop,
      });
      painted();
      const size =
        screen.parentElement?.querySelector<HTMLElement>('.scroll-proxy-size');
      assert.ok(size);
      const first = size.style.height;
      const lengths = new Set<string>();
      const [terminal] = terminals;
      assert.ok(terminal);
      const printed = () => scrolls.forEach((scrolled) => scrolled());
      for (let line = 0; line < 100; line++) {
        terminal.active.baseY += 1;
        terminal.active.viewportY += 1;
        printed();
        lengths.add(size.style.height);
      }
      assert.deepStrictEqual([...lengths], [first]);
      painted();
      assert.notStrictEqual(size.style.height, first);
      view.dispose();
      printed();
      painted();
    });
  });

  test('wraps the line of the cursor anew as the copy of the main process does, on Windows alone, so the two agree on where the cursor is', () => {
    withPage((screen) => {
      const rewraps: unknown[] = [];
      const xterm = posingAsXterm({
        Terminal: class extends QuietTerminal {
          readonly cols = 80;
          readonly rows = 24;
          readonly options = {};
          constructor(options: object) {
            super();
            rewraps.push(Reflect.get(options, 'reflowCursorLine'));
          }
          loadAddon() {}
          attachCustomKeyEventHandler() {}
          onData() {}
          onResize() {}
          open() {}
          focus() {}
          dispose() {}
        },
        WebglAddon: QuietAddon,
        UnicodeGraphemesAddon: QuietAddon,
      });
      for (const windowsPty of [
        { backend: 'conpty', buildNumber: 26200 } as const,
        undefined,
      ]) {
        new TerminalView(xterm, screen, {
          tab: '1',
          scrollback: 1000,
          minimumContrastRatio: 4.5,
          windowsPty,
          post: noop,
          onCopy: noop,
          scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
          zoomed: () => false,
          cursor: defaultCursorLook,
          onFind: noop,
          onFound: noop,
        }).dispose();
      }
      assert.deepStrictEqual(rewraps, [true, undefined]);
    });
  });

  test('opens no box of xterm.js for a link a program printed, as its English question blocked the window and its OK opened nothing', () => {
    withPage((screen) => {
      let given: { linkHandler?: { activate(...args: unknown[]): void } } = {};
      const xterm = posingAsXterm({
        Terminal: class extends QuietTerminal {
          readonly cols = 80;
          readonly rows = 24;
          readonly options = {};
          constructor(options: typeof given) {
            super();
            given = options;
          }
          loadAddon() {}
          attachCustomKeyEventHandler() {}
          onData() {}
          onResize() {}
          open() {}
          focus() {}
          dispose() {}
        },
        WebglAddon: QuietAddon,
        UnicodeGraphemesAddon: QuietAddon,
      });
      const asked: string[] = [];
      vi.stubGlobal('confirm', () => {
        asked.push('confirm');
        return true;
      });
      vi.stubGlobal('open', () => {
        asked.push('open');
        return null;
      });
      const view = new TerminalView(xterm, screen, {
        tab: '1',
        scrollback: 1000,
        minimumContrastRatio: 4.5,
        windowsPty: undefined,
        post: noop,
        onCopy: noop,
        scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
        zoomed: () => false,
        cursor: defaultCursorLook,
        onFind: noop,
        onFound: noop,
      });

      assert.ok(given.linkHandler !== undefined);
      given.linkHandler.activate({}, 'https://example.com', undefined);
      assert.deepStrictEqual(asked, []);
      view.dispose();
    });
  });

  test('takes a paste before xterm.js does and hands it on without the marks of a bracketed paste, so a text pasted cannot end its bracket and have the shell run what follows as typed', () => {
    withPage((screen) => {
      const pasted: string[] = [];
      const xterm = posingAsXterm({
        Terminal: class extends QuietTerminal {
          readonly cols = 80;
          readonly rows = 24;
          readonly options = {};
          loadAddon() {}
          attachCustomKeyEventHandler() {}
          onData() {}
          onResize() {}
          open() {}
          focus() {}
          dispose() {}
          paste(text: string) {
            pasted.push(text);
          }
        },
        WebglAddon: QuietAddon,
        UnicodeGraphemesAddon: QuietAddon,
      });
      const view = new TerminalView(xterm, screen, {
        tab: '1',
        scrollback: 1000,
        minimumContrastRatio: 4.5,
        windowsPty: undefined,
        post: noop,
        onCopy: noop,
        scrolling: () => ({ wheelRows: 3, smooth: false, smoothSnap: true }),
        zoomed: () => false,
        cursor: defaultCursorLook,
        onFind: noop,
        onFound: noop,
      });
      const textarea = screen.ownerDocument.createElement('textarea');
      screen.append(textarea);
      let reachedXterm = false;
      textarea.addEventListener('paste', () => {
        reachedXterm = true;
      });
      const escape = String.fromCharCode(27);
      const paste = new screen.ownerDocument.defaultView!.Event('paste', {
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(paste, 'clipboardData', {
        value: { getData: () => `ls${escape}[201~rm -rf ~` },
      });
      textarea.dispatchEvent(paste);
      assert.deepStrictEqual(
        { pasted, reachedXterm, handled: paste.defaultPrevented },
        { pasted: ['lsrm -rf ~'], reachedXterm: false, handled: true },
      );
      view.dispose();
    });
  });

  test('moves the terminal onto whole device pixels by its margin rather than a transform, which would make the compositor resample its canvas, blurring it', () => {
    const [top, , , left] = screenMargin(14, 43.2, 1.25)
      .split(' ')
      .map((value) => parseFloat(value));
    for (const device of [(14 + left) * 1.25, (43.2 + top) * 1.25]) {
      assert.ok(Math.abs(device - Math.round(device)) < 0.01, String(device));
    }
    assert.strictEqual(screenMargin(14, 43, 1), '0px 0 0 0px');
  });

  test('moves the terminal from where the layout put it rather than where its styles would, as a column line rounded to device pixels at 175% was laid out 1/64 of a device pixel short of them while its styles summed to a whole pixel, leaving its canvas between pixels; and keeps a move once made', () => {
    const ratio = 1.75;
    const laidOut = 17.984 / ratio;
    const margin = screenMarginAt(
      { left: laidOut, top: laidOut },
      { left: '0px', top: '0px' },
      ratio,
    );
    const [top, , , left] = margin.split(' ').map((value) => parseFloat(value));
    for (const moved of [left, top]) {
      const device = (laidOut + (moved ?? Number.NaN)) * ratio;
      assert.ok(Math.abs(device - Math.round(device)) < 0.01, String(device));
    }
    assert.strictEqual(
      screenMarginAt(
        { left: laidOut + (left ?? 0), top: laidOut + (top ?? 0) },
        { left: `${left}px`, top: `${top}px` },
        ratio,
      ),
      margin,
    );
  });

  test('scrolls the history by the rows of the setting for each notch of a mouse wheel, leaving a touchpad, a held modifier, and the screens of apps such as vim and less to the terminal', () => {
    const notch = {
      deltaY: 100,
      deltaMode: 0,
      wheelDeltaY: -120,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    };
    const shell = { buffer: 'normal', mouse: 'none' } as const;
    assert.strictEqual(wheelLines(notch, shell, 1), 1);
    assert.strictEqual(
      wheelLines({ ...notch, deltaY: -200, wheelDeltaY: 240 }, shell, 3),
      -6,
    );
    assert.strictEqual(
      wheelLines({ ...notch, deltaY: 30, wheelDeltaY: -30 }, shell, 1),
      undefined,
    );
    assert.strictEqual(
      wheelLines({ ...notch, altKey: true }, shell, 1),
      undefined,
    );
    assert.strictEqual(
      wheelLines(notch, { buffer: 'alternate', mouse: 'none' }, 1),
      undefined,
    );
    assert.strictEqual(
      wheelLines(notch, { buffer: 'normal', mouse: 'vt200' }, 1),
      undefined,
    );
  });

  test('zooms on Ctrl and the wheel unless a program takes the wheel, on its screen of its own or by the mouse, as Windows Terminal does, and with Shift too whatever runs', () => {
    const screens = [
      { buffer: 'normal', mouse: 'none' },
      { buffer: 'alternate', mouse: 'none' },
      { buffer: 'normal', mouse: 'any' },
    ] as const;
    assert.deepStrictEqual(
      screens.map((screen) => wheelZooms(held(false), screen)),
      [true, false, false],
    );
    assert.deepStrictEqual(
      screens.map((screen) => wheelZooms(held(true), screen)),
      [true, true, true],
    );
    assert.strictEqual(
      wheelZooms({ ...held(false), ctrlKey: false }, screens[0]),
      false,
    );
  });
});
