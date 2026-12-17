import * as assert from 'node:assert';
import { Virtualizer } from '@tanstack/react-virtual';
import { JSDOM } from 'jsdom';
import { act, type RefObject } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { noop } from '../../../../helpers/fixtures';
import { diffLookOf, diffMeasuring } from '../../../../helpers/diffFixtures';
import { usePinnedEnd } from '../../../../../components/diff/page/follow';
import { unmeasuredDiff } from '../../../../../components/diff/page/measures';
import { DiffView } from '../../../../../components/diff/page/view';
import { unplaced } from '../../../../../components/diff/page/place';
import type { RowFollower } from '../../../../../lib/page/rowScroll';
import { scrollbarHeldAttribute } from '../../../../../lib/page/scrollbars';

const shown = (sideBySide: boolean, wordWrap: boolean) =>
  renderToStaticMarkup(
    <DiffView
      error={null}
      keptPlace={{ ...unplaced, sideways: 40 }}
      placeNow={() => undefined}
      onPlace={noop}
      files={[]}
      whole={undefined}
      origin={undefined}
      loading={false}
      diff={1}
      onLoad={noop}
      texts={new Map()}
      onLoadTexts={noop}
      matches={[]}
      current={0}
      jump={0}
      firstChange={undefined}
      look={{ ...diffLookOf(), sideBySide, wordWrap }}
      measures={unmeasuredDiff}
      measuring={diffMeasuring}
    />,
  );

function PinnedEndHarness({
  list,
  followerRef,
  virtualizer,
  rows,
  totalHeight,
  onResize,
}: {
  readonly list: RefObject<HTMLDivElement | null>;
  readonly followerRef: RefObject<RowFollower | undefined>;
  readonly virtualizer: Virtualizer<HTMLDivElement, Element>;
  readonly rows: readonly unknown[];
  readonly totalHeight: number;
  readonly onResize: (fn: (index: number, height: number) => void) => void;
}) {
  onResize(usePinnedEnd({ list, followerRef, virtualizer, rows, totalHeight }));
  return null;
}

async function withPinnedEnd(
  run: (harness: {
    readonly element: HTMLDivElement;
    readonly virtualizer: Virtualizer<HTMLDivElement, Element>;
    readonly followerCalls: {
      readonly top: number;
      readonly glides: boolean;
    }[];
    readonly setFollower: (present: boolean) => void;
    readonly render: (
      rows: readonly unknown[],
      totalHeight?: number,
    ) => Promise<void>;
    readonly resize: (index: number, height: number) => void;
    readonly scrollTop: () => number;
    readonly setScrollTop: (to: number) => void;
  }) => Promise<void>,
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
    let height = 2000;
    const viewHeight = 400;
    Object.defineProperty(element, 'scrollTop', {
      get: () => top,
      set: (to: number) => {
        top = Math.max(0, Math.min(Math.max(0, height - viewHeight), to));
      },
    });
    Object.defineProperty(element, 'scrollHeight', { get: () => height });
    Object.defineProperty(element, 'clientHeight', { get: () => viewHeight });
    const virtualizer = new Virtualizer<HTMLDivElement, Element>({
      count: 100,
      estimateSize: () => 20,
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
    const followerCalls: { readonly top: number; readonly glides: boolean }[] =
      [];
    const fakeFollower: RowFollower = {
      aim: () => top,
      end: () => Math.max(0, height - viewHeight),
      glidingTo: () => undefined,
      scrollTo: (to, glides) => {
        followerCalls.push({ top: to, glides });
        element.scrollTop = to;
      },
      reveals: noop,
      stop: noop,
      dragTo: noop,
      dragEnd: noop,
      stepBy: () => false,
    };
    const followerRef: RefObject<RowFollower | undefined> = {
      current: fakeFollower,
    };
    const list: RefObject<HTMLDivElement | null> = { current: element };
    let resizeFn: (index: number, height: number) => void = noop;
    const root = createRoot(main);
    try {
      await run({
        element,
        virtualizer,
        followerCalls,
        setFollower: (present) => {
          followerRef.current = present ? fakeFollower : undefined;
        },
        render: async (rows, totalHeight) => {
          const nextTotal = totalHeight ?? virtualizer.getTotalSize();
          height = nextTotal;
          await act(async () => {
            root.render(
              <PinnedEndHarness
                list={list}
                followerRef={followerRef}
                virtualizer={virtualizer}
                rows={rows}
                totalHeight={nextTotal}
                onResize={(fn) => {
                  resizeFn = fn;
                }}
              />,
            );
          });
        },
        resize: (index, rowHeight) => resizeFn(index, rowHeight),
        scrollTop: () => top,
        setScrollTop: (to) => {
          element.scrollTop = to;
        },
      });
    } finally {
      await act(async () => {
        root.unmount();
      });
    }
  } finally {
    Object.assign(globalThis, saved);
    dom.window.close();
  }
}

suite('A diff shown anew', () => {
  test('draws a diff with no rule and no variable for where it is scrolled sideways, inline or side by side, as a variable every element under the diff inherits had the browser work out the style of every element of the diff again each step, 31 ms a frame, and a rule for the code of every line 3.4 ms, the code of each line being moved on its own element instead', () => {
    for (const html of [
      shown(true, false),
      shown(false, false),
      shown(true, true),
      shown(false, true),
    ]) {
      assert.match(html, /diff-row diff-ruler.*class="(?:split-)?code"/);
      assert.doesNotMatch(html, /--split-scroll|<style>|data-split/);
    }
  });

  test('keeps a diff scrolled to the bottom pinned to the new end when wrapped rows measure taller, without jumping from the top, mid-list, held scrollbars, net-zero resizes, or a replaced row list', async () => {
    await withPinnedEnd(
      async ({
        element,
        followerCalls,
        setFollower,
        render,
        resize,
        scrollTop,
        setScrollTop,
      }) => {
        const rows = Array.from({ length: 100 }, (_, i) => i);
        await render(rows);

        setScrollTop(0);
        resize(0, 60);
        await render(rows);
        assert.strictEqual(scrollTop(), 0);

        setScrollTop(400);
        resize(1, 60);
        await render(rows);
        assert.strictEqual(scrollTop(), 400);

        setScrollTop(element.scrollHeight - element.clientHeight);
        element.setAttribute(scrollbarHeldAttribute, 'vertical-thumb');
        resize(2, 60);
        await render(rows);
        assert.strictEqual(followerCalls.length, 0);
        element.removeAttribute(scrollbarHeldAttribute);

        setScrollTop(element.scrollHeight - element.clientHeight);
        resize(90, 80);
        await render(rows);
        assert.strictEqual(
          scrollTop(),
          element.scrollHeight - element.clientHeight,
        );
        assert.deepStrictEqual(followerCalls.at(-1), {
          top: element.scrollHeight - element.clientHeight,
          glides: false,
        });

        setFollower(false);
        resize(91, 100);
        await render(rows);
        assert.strictEqual(
          scrollTop(),
          element.scrollHeight - element.clientHeight,
        );

        const atBeforeZero = scrollTop();
        resize(92, 40);
        resize(92, 20);
        await render(rows, element.scrollHeight + 100);
        assert.strictEqual(scrollTop(), atBeforeZero);

        setScrollTop(element.scrollHeight - element.clientHeight);
        const beforeSwap = scrollTop();
        resize(94, 120);
        await render([...rows]);
        assert.strictEqual(scrollTop(), beforeSwap);
      },
    );
  });
});
