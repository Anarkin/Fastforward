import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { TextBody } from '../../../../../tools/viewer/page/textBody';
import {
  ViewerStore,
  createViewerStore,
} from '../../../../../tools/viewer/page/store';
import type { Viewing } from '../../../../../tools/viewer/page/viewing';
import {
  maxRowsAsked,
  type ViewerToHost,
  type TextRow,
} from '../../../../../tools/viewer/shared/protocol';
import { renderIn } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';

type ReadRows = Extract<ViewerToHost, { type: 'readRows' }>;

interface File {
  readonly rows: readonly TextRow[];
  readonly size: number;
}

const screen = 10;

const barBelow = 2;

const page = screen - 1;

function fileOf(lengths: readonly number[]): File {
  const rows: TextRow[] = [];
  let start = 0;
  for (const length of lengths) {
    rows.push({ start, end: start + length, text: 'x'.repeat(length - 1) });
    start += length;
  }
  return { rows, size: start };
}

const evenLines = fileOf(Array.from({ length: 1000 }, () => 10));

function answerOf(file: File, ask: ReadRows) {
  const start = ask.exact
    ? Math.min(ask.anchor, file.size)
    : (file.rows.find((row) => ask.anchor < row.end)?.start ?? file.size);
  const found = file.rows.findIndex((row) => row.start >= start);
  const index = found === -1 ? file.rows.length : found;
  const earlier = file.rows.slice(Math.max(0, index - ask.before), index);
  const later = file.rows.slice(index, index + ask.after);
  return {
    type: 'rows' as const,
    tab: ask.tab,
    request: ask.request,
    size: file.size,
    rows: [...earlier, ...later],
    anchorIndex: earlier.length,
  };
}

async function viewing(
  check: (viewer: {
    readonly show: (version: string) => Promise<void>;
    readonly asked: () => readonly ReadRows[];
    readonly answer: (file: File, ask: ReadRows) => Promise<void>;
    readonly answerAll: (file: File) => Promise<void>;
    readonly press: (key: string) => Promise<void>;
    readonly resize: (rows: number) => Promise<void>;
    readonly place: () => number | undefined;
    readonly lead: () => string | undefined;
    readonly rest: () => Promise<void>;
    readonly error: () => string | undefined;
    readonly rows: () => string | null | undefined;
  }) => Promise<void>,
  from = 0,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  dom.window.matchMedia = () =>
    Object.assign(new dom.window.EventTarget(), {
      matches: false,
      media: '',
      onchange: null,
      addListener: noop,
      removeListener: noop,
    });
  let rowsShown = screen;
  const resized = new Set<() => void>();
  Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get(this: HTMLElement) {
      if (this.classList.contains('viewer-sideways')) {
        return rowsShown;
      }
      return this.classList.contains('viewer-body') ? rowsShown + barBelow : 0;
    },
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    matchMedia: dom.window.matchMedia,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    devicePixelRatio: 1,
    ResizeObserver: class {
      constructor(changed: () => void) {
        resized.add(changed);
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const posted: ViewerToHost[] = [];
    const store = createViewerStore((message) => posted.push(message), {
      tabs: new Map([['3', { cache: {} }]]),
    });
    const answered = new Set<number>();
    const places: number[] = [];
    const startAt = () => from;
    const asked = () =>
      posted.filter(
        (message): message is ReadRows =>
          message.type === 'readRows' && !answered.has(message.request),
      );
    const answer = async (file: File, ask: ReadRows) => {
      answered.add(ask.request);
      await act(async () => store.getState().receive(answerOf(file, ask)));
    };
    await check({
      show: (version) =>
        act(async () => {
          const shown: Viewing = { tab: '3', size: evenLines.size, version };
          renderIn(
            root,
            <ViewerStore value={store}>
              <TextBody
                encoding="utf-8"
                language={undefined}
                viewing={shown}
                place={startAt}
                onPlace={(byte) => places.push(byte)}
              />
            </ViewerStore>,
          );
        }),
      asked,
      answer,
      answerAll: async (file) => {
        for (let ask = asked()[0]; ask !== undefined; ask = asked()[0]) {
          await answer(file, ask);
        }
      },
      press: (key) =>
        act(async () => {
          main
            .querySelector('.viewer-body')
            ?.dispatchEvent(
              new dom.window.KeyboardEvent('keydown', { key, bubbles: true }),
            );
        }),
      resize: (rows) =>
        act(async () => {
          rowsShown = rows;
          for (const changed of resized) {
            changed();
          }
        }),
      place: () => places.at(-1),
      lead: () =>
        main
          .querySelector<HTMLElement>('.viewer-rows')
          ?.style.getPropertyValue('--viewer-lead'),
      rest: () =>
        act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 400));
        }),
      error: () => main.querySelector('.viewer-error')?.textContent,
      rows: () => main.querySelector('[data-rows]')?.getAttribute('data-rows'),
    });
    await act(async () => root.unmount());
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Text of a viewed file', () => {
  test('ends at the last screen of a file rewritten at the same size, as the place of the last screen was kept from before', async () => {
    const longEnd = fileOf([
      ...Array.from({ length: 500 }, () => 10),
      ...Array.from({ length: 250 }, () => 20),
    ]);
    assert.strictEqual(longEnd.size, evenLines.size);
    await viewing(async ({ show, answerAll, press, place }) => {
      await show('1');
      await answerAll(longEnd);
      await show('2');
      await answerAll(evenLines);

      await press('End');
      await answerAll(evenLines);

      assert.strictEqual(place(), evenLines.size - screen * 10);
    });
  });

  test('is back at the row it was at near its end once as few rows fit its screen as before, as zoomed out and in again, and scrolls from the rows it shows while more fit, as it took the row its end held it at for where it was', async () => {
    await viewing(async ({ show, answerAll, press, resize, place, lead }) => {
      const at = evenLines.size - screen * 10;
      await show('1');
      await answerAll(evenLines);
      await press('End');
      await answerAll(evenLines);
      assert.strictEqual(place(), at);

      for (const rows of [2, 3, 2]) {
        await resize(screen * rows);
        await answerAll(evenLines);
      }
      await resize(screen);
      await answerAll(evenLines);
      assert.strictEqual(place(), at);

      await resize(screen * 2);
      await answerAll(evenLines);
      const shown = lead();
      await press('ArrowUp');
      await answerAll(evenLines);
      assert.notStrictEqual(lead(), shown);
      assert.strictEqual(place(), evenLines.size - (screen * 2 + 1) * 10);
    });
  });

  test('moves from where a jump lands for the keys pressed before it was answered, as they moved from the place before it, and the rows they asked for took the place back there', async () => {
    for (const [keys, landed] of [
      [['PageUp', 'PageUp'], evenLines.size - (screen + page * 2) * 10],
      [['PageDown', 'PageDown'], evenLines.size - screen * 10],
    ] as const) {
      await viewing(
        async ({ show, asked, answer, answerAll, press, place }) => {
          await show('1');
          await answerAll(evenLines);
          assert.strictEqual(place(), 0);

          await press('End');
          const [jump] = asked();
          assert.ok(jump);
          for (const key of keys) {
            await press(key);
          }
          await answer(evenLines, jump);
          await answerAll(evenLines);

          assert.strictEqual(place(), landed, keys.join());
        },
      );
    }
  });

  test('goes to a place among the rows it holds at once, asking the main process for nothing, and asks for the rows around a place it holds few rows past, shown there meanwhile, as every step of a scrollbar dragged asked for the rows around it and showed them a frame or two behind the pointer', async () => {
    await viewing(async ({ show, asked, answerAll, press, place }) => {
      await show('1');
      await answerAll(evenLines);
      await press('PageDown');
      assert.strictEqual(place(), page * 10);
      assert.deepStrictEqual(asked(), []);

      await press('Home');

      assert.strictEqual(place(), 0);
      assert.deepStrictEqual(asked(), []);
    });
    await viewing(async ({ show, asked, answerAll, press, place }) => {
      await show('1');
      await answerAll(evenLines);
      await press('End');
      await answerAll(evenLines);
      const end = evenLines.size - screen * 10;
      assert.strictEqual(place(), end);
      await press('PageUp');
      await answerAll(evenLines);
      assert.strictEqual(place(), end - page * 10);

      await press('End');

      assert.strictEqual(place(), end);
      assert.deepStrictEqual(asked(), []);
    });
  });

  test('leaves its rows where they are in their box as it moves by whole rows, the box scrolled by instead, and gives the box its room of 64 rows above them back only once it has rested, as every row was laid out and painted again at each step of a scrollbar dragged, a wheel turned or a key held without gliding, 3 ms of paint a step rather than 0.75', async () => {
    await viewing(async ({ show, answerAll, press, place, lead, rest }) => {
      await show('1');
      await answerAll(evenLines);
      assert.strictEqual(lead(), '64');

      await press('PageDown');

      assert.strictEqual(place(), page * 10);
      assert.strictEqual(lead(), String(64 + page));

      await rest();

      assert.strictEqual(place(), page * 10);
      assert.strictEqual(lead(), '64');
    });
  });

  test('stays where it was moved while more rows around an earlier place were asked for, as their answer took the place back there', async () => {
    await viewing(async ({ show, asked, answer, answerAll, press, place }) => {
      await show('1');
      await answerAll(evenLines);
      assert.strictEqual(place(), 1000);

      await press('PageDown');
      await press('PageDown');
      const [refill] = asked();
      assert.ok(refill);
      for (const _ of [1, 2, 3]) {
        await press('PageUp');
      }
      await answer(evenLines, refill);
      await answerAll(evenLines);

      assert.strictEqual(place(), 1000 + page * 2 * 10 - page * 3 * 10);
    }, 1000);
  });

  test('asks for no more rows than the main process gives at once however many pages were asked meanwhile, going on with the rest once answered, as a bigger ask got no answer and the viewer moved no more', async () => {
    await viewing(async ({ show, asked, answer, answerAll, press, place }) => {
      await show('1');
      await answerAll(evenLines);

      for (let pressed = 0; pressed < 120; pressed++) {
        await press('PageDown');
      }
      for (let ask = asked()[0]; ask !== undefined; ask = asked()[0]) {
        assert.ok(
          ask.before <= maxRowsAsked && ask.after <= maxRowsAsked,
          JSON.stringify([ask.before, ask.after]),
        );
        await answer(evenLines, ask);
      }

      assert.strictEqual(place(), (1000 - screen) * 10);
    });
  });

  test('asks for rows only once it knows how many rows its screen holds, as rows asked for a screen of one row and answered after it was measured sized the thumb by those few rows for as long as the file was viewed', async () => {
    await viewing(async ({ show, asked }) => {
      await show('1');

      assert.deepStrictEqual(
        asked().map((ask) => [ask.before, ask.after]),
        [
          [screen, 0],
          [screen * 2, screen * 3],
        ],
      );
    });
  });

  test('moves a page for every page asked while rows past those read were asked for, as a page asked meanwhile was lost', async () => {
    await viewing(async ({ show, answerAll, press, place }) => {
      await show('1');
      await answerAll(evenLines);

      for (let pressed = 0; pressed < 4; pressed++) {
        await press('PageDown');
      }
      await answerAll(evenLines);

      assert.strictEqual(place(), page * 4 * 10);
    });
  });

  test('goes on showing the rows it has once the file changes until the new ones are read, as each line added to a log blinked the text away and dropped what was selected', async () => {
    await viewing(async ({ show, asked, answerAll, press, place, rows }) => {
      await show('1');
      await answerAll(evenLines);
      const drawn = rows();
      assert.ok(drawn);

      await show('2');
      assert.ok(asked().length > 0);
      assert.strictEqual(rows(), drawn);

      await press('PageDown');
      assert.strictEqual(place(), page * 10);
      await answerAll(evenLines);
      assert.strictEqual(place(), page * 10);
      assert.strictEqual(rows(), drawn);
    });
  });

  test('asks for no more rows than it may on a screen of more than 333 rows, as it got none and stayed empty', async () => {
    await viewing(async ({ show, asked, resize, answerAll, rows }) => {
      await resize(600);
      await show('1');
      for (const ask of asked()) {
        assert.ok(
          Math.max(ask.before, ask.after, ask.least) <= maxRowsAsked,
          JSON.stringify(ask),
        );
      }
      await answerAll(evenLines);
      assert.ok(rows());
    });
  });

  test('advances forward without deadlocking or scrolling backwards when main caps rows below screen height before EOF', async () => {
    const cap = 64;
    const tall = 80;
    const longLines = fileOf(Array.from({ length: 500 }, () => 60_000));
    const cappedAnswer = (ask: ReadRows) => {
      const full = answerOf(longLines, ask);
      const earlier = full.rows.slice(
        Math.max(0, full.anchorIndex - cap),
        full.anchorIndex,
      );
      const later = full.rows.slice(full.anchorIndex, full.anchorIndex + cap);
      return {
        ...full,
        rows: [...earlier, ...later],
        anchorIndex: earlier.length,
      };
    };
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    dom.window.matchMedia = () =>
      Object.assign(new dom.window.EventTarget(), {
        matches: false,
        media: '',
        onchange: null,
        addListener: noop,
        removeListener: noop,
      });
    Object.defineProperty(dom.window.HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get(this: HTMLElement) {
        if (this.classList.contains('viewer-sideways')) {
          return tall;
        }
        return this.classList.contains('viewer-body') ? tall + barBelow : 0;
      },
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      matchMedia: dom.window.matchMedia,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
      cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
      devicePixelRatio: 1,
      ResizeObserver: class {
        observe(): void {}
        unobserve(): void {}
        disconnect(): void {}
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const posted: ViewerToHost[] = [];
      const store = createViewerStore((message) => posted.push(message), {
        tabs: new Map([['3', { cache: {} }]]),
      });
      const answered = new Set<number>();
      const places: number[] = [];
      const answerPending = async () => {
        for (;;) {
          const ask = posted.find(
            (message): message is ReadRows =>
              message.type === 'readRows' && !answered.has(message.request),
          );
          if (ask === undefined) {
            break;
          }
          answered.add(ask.request);
          await act(async () => store.getState().receive(cappedAnswer(ask)));
        }
      };
      const pressKey = (key: string) =>
        act(async () => {
          main
            .querySelector('.viewer-body')
            ?.dispatchEvent(
              new dom.window.KeyboardEvent('keydown', { key, bubbles: true }),
            );
        });
      await act(async () => {
        renderIn(
          root,
          <ViewerStore value={store}>
            <TextBody
              encoding="utf-8"
              language={undefined}
              viewing={{ tab: '3', size: longLines.size, version: '1' }}
              place={() => 0}
              onPlace={(byte) => places.push(byte)}
            />
          </ViewerStore>,
        );
      });
      await answerPending();
      assert.strictEqual(places.at(-1), 0);

      await pressKey('ArrowDown');
      await answerPending();
      assert.strictEqual(places.at(-1), 60_000);

      for (let step = 0; step < 3; step++) {
        await pressKey('PageDown');
        await answerPending();
      }
      const mid = places.at(-1) ?? 0;
      assert.ok(mid >= 60_000 * 64, `expected mid-file position, got ${mid}`);
      await pressKey('ArrowDown');
      await answerPending();
      assert.strictEqual(places.at(-1), mid + 60_000);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
