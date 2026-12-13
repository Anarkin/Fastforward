import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { defaultCursorLook } from '../../../../../lib/shared/cursorSettings';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import type { MatchesFound } from '../../../../../lib/shared/textMatches';
import {
  FindMarks,
  screenMarks,
} from '../../../../../tools/terminal/page/findMarks';
import {
  TerminalView,
  type Xterm,
} from '../../../../../tools/terminal/page/view';
import { noop } from '../../../../helpers/fixtures';

function posingAsXterm(fake: object): Xterm {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return fake as unknown as Xterm;
}

const quiet = () => ({ dispose: noop });
const listenQuiet = (_listener: () => void) => quiet();

const lineOf = (text: string) => ({
  isWrapped: false,
  length: text.length,
  getCell: (x: number) =>
    x >= 0 && x < text.length
      ? { getChars: () => text[x] ?? '', getWidth: () => 1 }
      : undefined,
});

class QuietAddon {
  onContextLoss() {}
  dispose() {}
}

function withMarkedTerminal(
  initialLines: string[],
  run: (harness: {
    readonly view: TerminalView;
    readonly painted: () => void;
    readonly setLines: (next: string[]) => void;
    readonly printPastScrollback: (next: string[]) => void;
    readonly found: () => MatchesFound | undefined;
    readonly setRows: (next: number) => void;
    readonly setTrackHeight: (next: number) => void;
    readonly setScreenWidth: (next: number) => void;
    readonly emitWrite: () => void;
    readonly emitResize: () => void;
    readonly emitBufferChange: () => void;
    readonly readMarks: () => {
      readonly seen: string;
      readonly items: { readonly className: string; readonly top: string }[];
    };
  }) => void,
  onResize?: (nextCols: number, nextRows: number) => string[] | undefined,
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
    const page = dom.window;
    const cell = page.document.createElement('span').style;
    cell.width = '8px';
    cell.lineHeight = '16px';
    page.getComputedStyle = () => cell;
    Object.assign(globalThis, { getComputedStyle: page.getComputedStyle });
    let screenWidth = 8 * 80;
    screen.getBoundingClientRect = () =>
      new page.DOMRect(0, 0, screenWidth, 16 * 20);
    const writeListeners: (() => void)[] = [];
    const resizeListeners: (() => void)[] = [];
    const bufferListeners: (() => void)[] = [];
    let lines = initialLines;
    let found: MatchesFound | undefined;
    const markers = new Set<{ line: number }>();
    let cols = 80;
    let rows = 20;
    let trackHeight = 400;
    const xterm = posingAsXterm({
      Terminal: class {
        readonly parser = {
          registerCsiHandler: quiet,
          registerEscHandler: quiet,
        };
        readonly active = {
          cursorX: 0,
          cursorY: 0,
          get length() {
            return lines.length;
          },
          get baseY() {
            return Math.max(0, lines.length - rows);
          },
          get viewportY() {
            return Math.max(0, lines.length - rows);
          },
          getLine: (y: number) => {
            const text = lines[y];
            return text === undefined ? undefined : lineOf(text);
          },
        };
        readonly buffer = {
          active: this.active,
          onBufferChange: (listener: () => void) => {
            bufferListeners.push(listener);
            return quiet();
          },
        };
        get cols() {
          return cols;
        }
        get rows() {
          return rows;
        }
        readonly options = {};
        onWriteParsed = (listener: () => void) => {
          writeListeners.push(listener);
          return quiet();
        };
        onRender = quiet;
        onCursorMove = quiet;
        onScroll = listenQuiet;
        onSelectionChange = quiet;
        refresh = quiet;
        loadAddon() {}
        attachCustomKeyEventHandler() {}
        onData() {}
        onBinary() {}
        onResize(listener: () => void) {
          resizeListeners.push(listener);
          return quiet();
        }
        resize(nextCols: number, nextRows: number) {
          cols = nextCols;
          rows = nextRows;
          lines = onResize?.(nextCols, nextRows) ?? lines;
          resizeListeners.forEach((listener) => listener());
        }
        open() {}
        focus() {}
        scrollToLine() {}
        registerMarker(offset: number) {
          const marker = {
            line: this.active.baseY + this.active.cursorY + offset,
            dispose: () => markers.delete(marker),
          };
          markers.add(marker);
          return marker;
        }
        registerDecoration() {
          return undefined;
        }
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
      onFound: (next) => {
        found = next;
      },
    });
    const marks = screen.parentElement?.querySelector<HTMLElement>(
      '.scroll-proxy-frame.vertical > .scrollbar-marks',
    );
    assert.ok(marks);
    Object.defineProperty(marks, 'clientHeight', {
      configurable: true,
      get: () => trackHeight,
    });
    try {
      run({
        view,
        painted: () => {
          for (const frame of frames.splice(0)) {
            frame();
          }
        },
        setLines: (next) => {
          lines = next;
        },
        printPastScrollback: (next) => {
          lines = [...lines.slice(next.length), ...next];
          for (const marker of markers) {
            marker.line = Math.max(-1, marker.line - next.length);
          }
          writeListeners.forEach((listener) => listener());
        },
        found: () => found,
        setRows: (next) => {
          rows = next;
        },
        setTrackHeight: (next) => {
          trackHeight = next;
        },
        setScreenWidth: (next) => {
          screenWidth = next;
        },
        emitWrite: () => writeListeners.forEach((listener) => listener()),
        emitResize: () => resizeListeners.forEach((listener) => listener()),
        emitBufferChange: () =>
          bufferListeners.forEach((listener) => listener()),
        readMarks: () => ({
          seen: marks.style.getPropertyValue('--share-seen'),
          items: [...marks.children].map((child) => ({
            className: child.className,
            top:
              child instanceof page.HTMLElement
                ? child.style.getPropertyValue('--mark-top')
                : '',
          })),
        }),
      });
    } finally {
      view.dispose();
    }
  } finally {
    Object.assign(globalThis, saved);
  }
}

const needles = (from: number) =>
  Array.from({ length: 10 }, (_, at) => `needle ${from + at}`);

suite('Marks of terminal search on the scrollbar', () => {
  beforeEach(() => vi.useFakeTimers());

  afterEach(() => vi.useRealTimers());

  test('marks each row with a match at its share of the scrollback and screen, spanning wrapped matches across their rows, deduplicating matches on the same row, and placing the current match over them', () => {
    assert.deepStrictEqual(
      screenMarks(
        [
          [{ row: 0, column: 2, width: 4 }],
          [{ row: 0, column: 9, width: 4 }],
          [{ row: 64, column: 10, width: 2 }],
          [
            { row: 64, column: 78, width: 2 },
            { row: 65, column: 0, width: 2 },
          ],
          [{ row: 127, column: 0, width: 4 }],
        ],
        3,
        128,
        512,
      ),
      [
        { kind: 'match', top: 0, height: 1 / 128 },
        { kind: 'match', top: 0.5, height: 2 / 128 },
        { kind: 'match', top: 127 / 128, height: 1 / 128 },
        { kind: 'current', top: 0.5, height: 2 / 128 },
      ],
    );
  });

  test('joins nearby matches on a tall scrollback to at least two pixels on the track, and draws nothing without matches or rows', () => {
    assert.deepStrictEqual(
      screenMarks(
        [
          [{ row: 8, column: 0, width: 3 }],
          [{ row: 12, column: 0, width: 3 }],
          [{ row: 512, column: 0, width: 3 }],
        ],
        0,
        1024,
        128,
      ),
      [
        { kind: 'match', top: 8 / 1024, height: 20 / 1024 },
        { kind: 'match', top: 0.5, height: 16 / 1024 },
        { kind: 'current', top: 8 / 1024, height: 16 / 1024 },
      ],
    );
    assert.deepStrictEqual(screenMarks([], 0, 128, 512), []);
    assert.deepStrictEqual(
      screenMarks([[{ row: 0, column: 0, width: 1 }]], 0, 0, 512),
      [],
    );
  });

  test('paints the marks onto its scrollbar-marks element with the share of rows shown, skips unchanged repaints, repaints on track height changes, and clears them when the search ends', () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    const saved = globalThis.document;
    Object.assign(globalThis, { document: dom.window.document });
    try {
      const marks = new FindMarks();
      let trackHeight = 512;
      Object.defineProperty(marks.element, 'clientHeight', {
        configurable: true,
        get: () => trackHeight,
      });
      assert.strictEqual(marks.element.className, 'scrollbar-marks');

      const found = [
        [{ row: 16, column: 0, width: 5 }],
        [{ row: 112, column: 0, width: 5 }],
      ];
      marks.show(found, 1, 128, 32);
      const firstChild = marks.element.firstElementChild;
      assert.strictEqual(
        marks.element.style.getPropertyValue('--share-seen'),
        '0.25',
      );
      assert.deepStrictEqual(
        [...marks.element.children].map((child) => ({
          className: child.className,
          top:
            child instanceof dom.window.HTMLElement
              ? child.style.getPropertyValue('--mark-top')
              : '',
          height:
            child instanceof dom.window.HTMLElement
              ? child.style.getPropertyValue('--mark-height')
              : '',
        })),
        [
          {
            className: 'scrollbar-mark match',
            top: String(16 / 128),
            height: String(1 / 128),
          },
          {
            className: 'scrollbar-mark match',
            top: String(112 / 128),
            height: String(1 / 128),
          },
          {
            className: 'scrollbar-mark current',
            top: String(112 / 128),
            height: String(1 / 128),
          },
        ],
      );

      marks.show(found, 1, 128, 32);
      assert.strictEqual(marks.element.firstElementChild, firstChild);

      trackHeight = 64;
      marks.show(found, 1, 128, 32);
      assert.notStrictEqual(marks.element.firstElementChild, firstChild);
      assert.strictEqual(
        marks.element.firstElementChild instanceof dom.window.HTMLElement
          ? marks.element.firstElementChild.style.getPropertyValue(
              '--mark-height',
            )
          : '',
        String(2 / 64),
      );

      marks.show([], 0, 128, 32);
      assert.strictEqual(
        marks.element.style.getPropertyValue('--share-seen'),
        '1',
      );
      assert.strictEqual(marks.element.children.length, 0);
    } finally {
      Object.assign(globalThis, { document: saved });
    }
  });

  test('marks the matches of a search and the current one on the terminal scrollbar track, updating them as it steps, prints, resizes or switches buffers, and clears them once the search ends', () => {
    const initial = Array.from({ length: 100 }, (_, row) =>
      row === 10 || row === 90 ? 'needle' : 'plain',
    );
    withMarkedTerminal(
      initial,
      ({
        view,
        painted,
        setLines,
        setRows,
        emitWrite,
        emitResize,
        emitBufferChange,
        readMarks,
      }) => {
        view.find('needle', plainSearch, 0);
        assert.deepStrictEqual(readMarks(), {
          seen: '0.2',
          items: [
            { className: 'scrollbar-mark match', top: '0.1' },
            { className: 'scrollbar-mark match', top: '0.9' },
            { className: 'scrollbar-mark current', top: '0.9' },
          ],
        });

        view.find('needle', plainSearch, 1);
        assert.deepStrictEqual(readMarks().items.at(-1), {
          className: 'scrollbar-mark current',
          top: '0.1',
        });

        setLines([...initial, ...Array.from({ length: 100 }, () => 'plain')]);
        emitWrite();
        painted();
        assert.deepStrictEqual(readMarks(), {
          seen: '0.1',
          items: [
            { className: 'scrollbar-mark match', top: '0.05' },
            { className: 'scrollbar-mark match', top: '0.45' },
            { className: 'scrollbar-mark current', top: '0.05' },
          ],
        });

        setRows(40);
        emitResize();
        painted();
        assert.strictEqual(readMarks().seen, '0.2');

        setLines(
          Array.from({ length: 40 }, (_, row) =>
            row === 20 ? 'needle' : 'plain',
          ),
        );
        emitBufferChange();
        painted();
        assert.deepStrictEqual(readMarks(), {
          seen: '1',
          items: [
            { className: 'scrollbar-mark match', top: '0.5' },
            { className: 'scrollbar-mark current', top: '0.5' },
          ],
        });

        view.stopFinding();
        assert.deepStrictEqual(readMarks(), { seen: '1', items: [] });
      },
    );
  });

  test('repaints scrollbar marks on layout height changes without a pending refind, and waits for the refind frame instead of painting stale match rows when a resize reflows the buffer', () => {
    withMarkedTerminal(
      Array.from({ length: 200 }, (_, row) =>
        row === 10 || row === 12 || row === 180 ? 'needle' : 'plain',
      ),
      ({ view, painted, setTrackHeight, setScreenWidth, readMarks }) => {
        view.find('needle', plainSearch, 0);
        assert.strictEqual(
          readMarks().items.filter(
            (mark) => mark.className === 'scrollbar-mark match',
          ).length,
          3,
        );

        setTrackHeight(100);
        view.refit();
        const afterTrackResize = readMarks();
        assert.strictEqual(
          afterTrackResize.items.filter(
            (mark) => mark.className === 'scrollbar-mark match',
          ).length,
          2,
        );

        setScreenWidth(8 * 100);
        view.refit();
        assert.deepStrictEqual(readMarks(), afterTrackResize);
        assert.ok(readMarks().items.every((mark) => Number(mark.top) < 1));

        painted();
        assert.deepStrictEqual(readMarks().items, [
          { className: 'scrollbar-mark match', top: '0.5' },
          { className: 'scrollbar-mark current', top: '0.5' },
        ]);
      },
      () =>
        Array.from({ length: 40 }, (_, row) =>
          row === 20 ? 'needle' : 'plain',
        ),
    );
  });

  test('stays on the match it is on as lines printed past a full scrollback push it up, and goes to the oldest match left once it is dropped, as it moved on to later ones by itself', () => {
    withMarkedTerminal(
      Array.from({ length: 100 }, (_, row) => `needle ${row}`),
      ({ view, painted, printPastScrollback, found }) => {
        view.find('needle', plainSearch, 0);
        view.find('needle', plainSearch, -1);
        assert.strictEqual(found()?.current, 79);
        for (const [pushed, current] of [
          [100, 69],
          [110, 59],
        ]) {
          printPastScrollback(needles(pushed));
          painted();
          assert.strictEqual(found()?.current, current);
        }
        for (let pushed = 120; pushed < 190; pushed += 10) {
          printPastScrollback(needles(pushed));
          painted();
        }
        assert.strictEqual(found()?.current, 0);
      },
    );
  });

  test('waits between searches of a long scrollback as output keeps arriving, for as long as the last one took several times over, rather than searching it in every frame', () => {
    withMarkedTerminal(
      Array.from({ length: 40 }, () => 'plain'),
      ({ view, painted, setLines, emitWrite, found }) => {
        view.find('needle', plainSearch, 0);
        const slow = Array.from({ length: 40 }, () => 'needle');
        Object.defineProperty(slow, 0, {
          get: () => {
            vi.advanceTimersByTime(50);
            return 'needle';
          },
        });
        setLines(slow);
        emitWrite();
        painted();
        assert.strictEqual(found()?.matches, 40);
        setLines(['needle']);
        emitWrite();
        painted();
        assert.strictEqual(found()?.matches, 40);
        vi.advanceTimersByTime(1000);
        painted();
        assert.strictEqual(found()?.matches, 1);
      },
    );
  });
});
