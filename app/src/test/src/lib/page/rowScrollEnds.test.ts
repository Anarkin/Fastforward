import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
  followRows,
  rowPadding,
  type RowFollower,
} from '../../../../lib/page/rowScroll';
import { revealedIn, rowRoom } from '../../../../lib/page/listRows';
import { furthestScroll } from '../../../../lib/page/scrollbarParts';
import { diffScrollTop } from '../../../../components/diff/page/scrolling';
import {
  movedInto,
  shownSpan,
} from '../../../../components/editing/page/reveal';
import { scrolledThrough } from '../../../../components/editing/page/scroll';

const ratios = [1, 1.25, 1.5, 1.75, 2, 2.34];
const rowPixels = [20, 32];
const stepsAPixel = 4;
const rows = 60;
const firstRows = 20;
const start = 70.27678680419922;

type Consumer = 'editor' | 'diff' | 'list';
type Way = 'key' | 'wheel';

interface Page {
  readonly dom: JSDOM;
  readonly frames: (() => void)[];
  now: number;
}

interface Scroller {
  readonly element: HTMLElement;
  readonly following: RowFollower;
  readonly furthest: number;
  readonly top: () => number;
}

let page: Page;
let saved: Record<string, unknown>;

beforeAll(() => {
  const dom = new JSDOM('<!doctype html><body></body>');
  page = { dom, frames: [], now: 0 };
  const globals = {
    requestAnimationFrame: (run: () => void) => page.frames.push(run),
    cancelAnimationFrame: () => page.frames.splice(0),
    performance: { now: () => page.now },
  };
  saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
});

afterAll(() => {
  Object.assign(globalThis, saved);
  page.dom.window.close();
});

function scrollerOf(
  consumer: Consumer,
  ratio: number,
  row: number,
  view: number,
  smooth: boolean,
): Scroller {
  Object.defineProperty(page.dom.window, 'devicePixelRatio', {
    value: ratio,
    configurable: true,
  });
  const element = page.dom.window.document.createElement('div');
  page.dom.window.document.body.append(element);
  const text = rows * row;
  const content = text + rowPadding(view, row, 1 / ratio);
  const snapped = (length: number) =>
    Math.round((start + length) * ratio) - Math.round(start * ratio);
  const furthest = furthestScroll({ start, content, view }, ratio);
  let top = 0;
  Object.defineProperties(element, {
    scrollHeight: { value: Math.round(snapped(content) / ratio) },
    clientHeight: { value: Math.round(snapped(view) / ratio) },
    getBoundingClientRect: {
      value: () => ({ top: start, bottom: start + view, height: view }),
    },
    scrollTop: {
      get: () => top,
      set: (value: number) => {
        top =
          Math.max(0, Math.min(furthest * ratio, Math.round(value * ratio))) /
          ratio;
      },
    },
  });
  const following = followRows(element, () => row, {
    limit: () =>
      consumer === 'editor'
        ? scrolledThrough({ contentHeight: content, scrollDOM: element })
        : text +
          rowPadding(rowRoom(element), row, 1 / ratio) -
          rowRoom(element),
    perNotch: () => 10,
    smooth: () => smooth,
  });
  return { element, following, furthest, top: () => top };
}

function scrolled(element: HTMLElement): void {
  element.dispatchEvent(new page.dom.window.Event('scroll'));
}

function glided(element: HTMLElement): void {
  for (let step = 0; step < 100 && page.frames.length > 0; step++) {
    page.now += 16;
    for (const run of page.frames.splice(0)) {
      run();
    }
    scrolled(element);
  }
  scrolled(element);
}

async function byKey(
  consumer: Consumer,
  { element, following }: Scroller,
  row: number,
): Promise<void> {
  const last = { start: (rows - 1) * row, end: rows * row };
  if (consumer === 'editor') {
    following.reveals();
    element.scrollTop += movedInto(
      shownSpan(element),
      { from: start + last.start, to: start + last.end },
      'nearest',
      0,
      1,
    );
    await Promise.resolve();
  } else {
    const to =
      consumer === 'diff'
        ? diffScrollTop(
            'last',
            element.scrollTop,
            element.clientHeight,
            following.end(),
            row,
          )
        : revealedIn(element, last, element.scrollTop, 0);
    assert.ok(to !== undefined);
    following.scrollTo(to, true);
  }
  glided(element);
}

function byWheel({ element, top }: Scroller): void {
  element.scrollTop = Math.max(
    0,
    element.scrollHeight - 2 * element.clientHeight,
  );
  glided(element);
  for (let turn = 0; turn < 40; turn++) {
    const was = top();
    const event = new page.dom.window.WheelEvent('wheel', {
      deltaY: 100,
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(event, 'wheelDeltaY', { value: -120 });
    element.dispatchEvent(event);
    glided(element);
    if (top() === was) {
      return;
    }
  }
}

async function short(consumer: Consumer, way: Way): Promise<string[]> {
  const missed: string[] = [];
  for (const ratio of ratios) {
    for (const pixels of rowPixels) {
      const row = pixels / ratio;
      for (let step = 0; step < pixels * stepsAPixel; step++) {
        const view = firstRows * row + step / stepsAPixel / ratio;
        for (const smooth of [true, false]) {
          const scroller = scrollerOf(consumer, ratio, row, view, smooth);
          try {
            if (way === 'key') {
              await byKey(consumer, scroller, row);
            } else {
              byWheel(scroller);
            }
            if (Math.abs(scroller.top() - scroller.furthest) > 1e-6) {
              missed.push(
                `${ratio} ${pixels} ${view.toFixed(4)} ${smooth ? 'gliding' : 'not gliding'}: ${scroller.top().toFixed(4)} of ${scroller.furthest.toFixed(4)}`,
              );
            }
          } finally {
            scroller.following.stop();
            scroller.element.remove();
            page.frames.splice(0);
          }
        }
      }
    }
  }
  return missed;
}

suite('Scrolling by whole rows to the end', () => {
  for (const consumer of ['editor', 'diff', 'list'] as const) {
    for (const way of ['key', 'wheel'] as const) {
      test(`takes the ${consumer} by the ${way} as far as the browser scrolls it, at every scale, row and height of a view a quarter of a device pixel apart, gliding or not, as the padding below the rows and the snap to a row took a fraction of a row for less than a pixel apart`, async () => {
        const missed = await short(consumer, way);
        assert.deepStrictEqual(missed.slice(0, 5), [], `${missed.length}`);
      });
    }
  }

  test('reaches the end of tall thumbnail rows on a whole row across scales when the viewport falls within a few pixels of a row boundary', async () => {
    const missed: string[] = [];
    for (const ratio of ratios) {
      const row = Math.round(214 * ratio) / ratio;
      for (let quarter = -16; quarter <= 16; quarter++) {
        const view = 3 * row + quarter / stepsAPixel / ratio;
        for (const smooth of [true, false]) {
          const scroller = scrollerOf('list', ratio, row, view, smooth);
          try {
            await byKey('list', scroller, row);
            const rem = scroller.top() % row;
            const offRow = Math.min(rem, row - rem);
            if (
              Math.abs(scroller.top() - scroller.furthest) > 1e-6 ||
              (quarter % stepsAPixel === 0 && offRow > 1e-6)
            ) {
              missed.push(
                `${ratio} ${view.toFixed(4)} ${smooth ? 'gliding' : 'not'}: top=${scroller.top().toFixed(4)} furthest=${scroller.furthest.toFixed(4)} offRow=${offRow.toFixed(4)}`,
              );
            }
          } finally {
            scroller.following.stop();
            scroller.element.remove();
            page.frames.splice(0);
          }
        }
      }
    }
    assert.deepStrictEqual(missed.slice(0, 5), [], `${missed.length}`);
  });

  test('steps one row down and back up without skipping or sticking when a tall thumbnail row does not fall on whole device pixels', () => {
    const cases = [
      { ratio: 1.25, row: Math.fround(261.2), startRow: 0 },
      { ratio: 1.5, row: 195, startRow: 0 },
      { ratio: 1.75, row: Math.fround(220.857147), startRow: 0 },
      { ratio: 2.34, row: Math.fround(213.848831), startRow: 15 },
    ] as const;
    for (const { ratio, row, startRow } of cases) {
      const view = Math.round(3 * row * ratio) / ratio;
      for (const smooth of [true, false]) {
        const scroller = scrollerOf('list', ratio, row, view, smooth);
        try {
          const atRow = (index: number) =>
            Math.round(index * row * ratio) / ratio;
          if (startRow > 0) {
            scroller.following.scrollTo(startRow * row, false);
            glided(scroller.element);
            assert.strictEqual(scroller.top(), atRow(startRow));
          }
          assert.strictEqual(scroller.following.stepBy?.(1), true);
          glided(scroller.element);
          assert.strictEqual(
            scroller.top(),
            atRow(startRow + 1),
            `${ratio} ${row} ${smooth} step down`,
          );
          assert.strictEqual(scroller.following.stepBy?.(-1), true);
          glided(scroller.element);
          assert.strictEqual(
            scroller.top(),
            atRow(startRow),
            `${ratio} ${row} ${smooth} step up`,
          );
        } finally {
          scroller.following.stop();
          scroller.element.remove();
          page.frames.splice(0);
        }
      }
    }
  });
});
