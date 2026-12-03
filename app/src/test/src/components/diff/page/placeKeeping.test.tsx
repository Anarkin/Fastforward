import * as assert from 'node:assert';
import { Virtualizer } from '@tanstack/react-virtual';
import { JSDOM } from 'jsdom';
import { act, type RefObject } from 'react';
import { suite, test } from 'vitest';
import { useKeptPlace } from '../../../../../components/diff/page/placeKeeping';
import {
  unplaced,
  type DiffPlace,
} from '../../../../../components/diff/page/place';
import { noop } from '../../../../helpers/fixtures';

const line = 18;
const rowCount = 300;
const viewHeight = 570;

const rowsShown = () =>
  Array.from({ length: rowCount }, (_, index) => [`0:${index}`]);

function Placed({
  list,
  virtualizer,
  place,
  shown,
  diff,
}: {
  list: RefObject<HTMLDivElement | null>;
  virtualizer: Virtualizer<HTMLDivElement, Element>;
  place: DiffPlace;
  shown: readonly (readonly string[])[];
  diff: number;
}) {
  useKeptPlace({
    list,
    place,
    onPlace: noop,
    settled: true,
    virtualizer,
    anchors: shown,
    reveal: noop,
    line,
    split: true,
    wordWrap: false,
    columns: undefined,
    diff,
  });
  return null;
}

async function placedDiff(
  check: (
    draw: (
      shown: readonly (readonly string[])[],
      diff: number,
    ) => Promise<void>,
    scrolled: () => number,
  ) => Promise<void>,
  place: DiffPlace,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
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
    const element = dom.window.document.createElement('div');
    main.append(element);
    let top = 0;
    const most = rowCount * line - viewHeight;
    Object.defineProperty(element, 'scrollTop', {
      get: () => top,
      set: (to: number) => {
        top = Math.max(0, Math.min(most, to));
      },
    });
    Object.defineProperty(element, 'scrollHeight', {
      get: () => rowCount * line,
    });
    Object.defineProperty(element, 'clientHeight', { get: () => viewHeight });
    const virtualizer = new Virtualizer<HTMLDivElement, Element>({
      count: rowCount,
      estimateSize: () => line,
      getScrollElement: () => element,
      observeElementRect: (_instance, report) => {
        report({ width: 800, height: viewHeight });
        return noop;
      },
      observeElementOffset: () => noop,
      scrollToFn: (offset) => {
        element.scrollTop = offset;
      },
    });
    virtualizer._willUpdate();
    const root = createRoot(main);
    const list = { current: element };
    await check(
      async (shown, diff) => {
        await act(async () => {
          root.render(
            <Placed
              list={list}
              virtualizer={virtualizer}
              place={place}
              shown={shown}
              diff={diff}
            />,
          );
        });
      },
      () => top,
    );
    await act(async () => {
      root.unmount();
    });
    virtualizer.cancelScroll();
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('The place a diff kept', () => {
  test('stays where it was put back once the rows of the same diff are drawn anew before the browser told of the scroll that put it back, as the scroll anchor still held the top the diff had before it, and sent a worktree reloaded back to the top of its diff one time in twenty', async () => {
    const kept = {
      ...unplaced,
      top: 187 * line,
      anchor: { shows: ['0:187'], fraction: 0 },
    };
    await placedDiff(async (draw, scrolled) => {
      await draw(rowsShown(), 2);
      assert.strictEqual(scrolled(), 187 * line, 'the place put back');
      await draw(rowsShown(), 2);
      assert.strictEqual(
        scrolled(),
        187 * line,
        'the place kept once the rows are drawn anew',
      );
    }, kept);
  });
});
