import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import { act, useCallback, useLayoutEffect, useRef } from 'react';
import { JSDOM } from 'jsdom';
import { Virtualizer } from '@tanstack/react-virtual';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import { CommitHistory } from '../../../../../tools/git/page/commitHistory';
import { laidOutElement } from '../../../../helpers/elementFixtures';
import { noop, unchangingMedia } from './commitListFixtures';
import {
  keptPlace,
  ReportedPlaces,
  trailing,
  useListPlace,
  useScrollReports,
  movingPlaces,
  workingTreeShift,
  listTop,
  listScroll,
} from '../../../../../tools/git/page/commitListScrolling';
import {
  bubbleLineHeight,
  commitRowHeight,
  workingTreeRowHeight,
} from '../../../../../tools/git/page/commitListRows';
import { renderIn } from '../../../../helpers/componentFixtures';
import { commitInfo } from '../../../../helpers/gitValues';

async function pageLoaded() {
  vi.resetModules();
  const loaded =
    await import('../../../../../tools/git/page/commitListScrolling');
  return new loaded.ReportedPlaces();
}

suite('Commit list top', () => {
  const rows = [0, 1, 2].map((index) => ({
    index,
    start: index * commitRowHeight,
    end: (index + 1) * commitRowHeight,
  }));

  test('is the commit scrolled into, once it is loaded', () => {
    const history = new CommitHistory(2);
    const scrollTop = commitRowHeight + 10;
    assert.strictEqual(listTop(rows, scrollTop, history, 1), undefined);
    history.add(0, [commitInfo('a'), commitInfo('b')]);
    assert.deepStrictEqual(listTop(rows, scrollTop, history, 1), {
      hash: 'a',
      offset: 10,
    });
  });

  test('is the working tree all the way up and within its row, as far into it as it is scrolled, so a new history keeps that place', () => {
    const history = new CommitHistory(2);
    assert.deepStrictEqual(listTop(rows, 0, history, 1), {
      hash: workingTreeHash,
      offset: 0,
    });
    assert.deepStrictEqual(listTop(rows, 10, history, 1), {
      hash: workingTreeHash,
      offset: 10,
    });
  });

  test('is the row a scroll ends exactly at, a first commit without a working tree, and nothing past the rows', () => {
    const history = new CommitHistory(3);
    history.add(0, [commitInfo('a'), commitInfo('b'), commitInfo('c')]);
    assert.deepStrictEqual(listTop(rows, commitRowHeight, history, 1), {
      hash: 'a',
      offset: 0,
    });
    assert.deepStrictEqual(listTop(rows, 10, history, 0), {
      hash: 'a',
      offset: 10,
    });
    assert.strictEqual(
      listTop(rows, 3 * commitRowHeight + 1, history, 0),
      undefined,
    );
  });

  test('keeps its place by what was scrolled since the place it last told', () => {
    assert.strictEqual(keptPlace(1000, 7, 400, 400), 1007);
    assert.strictEqual(keptPlace(1000, 7, 900, 400), 1507);
    assert.strictEqual(keptPlace(1000, 7, 900, undefined), 1007);
  });

  test('keeps its place by what was scrolled since it was told, not by how far the browser pulled a list grown shorter up to its new end', () => {
    assert.strictEqual(keptPlace(1500, 0, 1500, 2000, 1500), 1500);
    assert.strictEqual(keptPlace(1500, 0, 1200, 2000, 1500), 700);
    const places = new ReportedPlaces();
    const told = places.told(2000);
    assert.strictEqual(places.kept(1500, 0, 1500, told, 1500), 1500);
  });

  test('keeps its place only once when another history comes before its own scroll is told', () => {
    const places = new ReportedPlaces();
    const told = places.told(400);
    const first = places.kept(1000, 7, 900, told);
    assert.strictEqual(places.kept(1300, 7, first, told), 1807);
    const unscrolled = places.kept(1000, 7, 0, undefined);
    assert.strictEqual(places.kept(1300, 7, unscrolled, undefined), 1307);
  });
});

suite('Places told', () => {
  test('keeps its place by what was scrolled since the place a history kept was told, though a later one was told since', () => {
    const places = new ReportedPlaces();
    const kept = places.told(400);
    places.told(2400);
    assert.strictEqual(places.kept(1000, 7, 2400, kept), 3007);
  });

  test('moves the places told since by as much as keeping a place scrolled, as the rows above them moved too', () => {
    const places = new ReportedPlaces();
    const kept = places.told(400);
    const later = places.told(2400);
    places.kept(1000, 7, 2400, kept);
    assert.strictEqual(places.kept(3307, 0, 3007, later), 3307);
  });

  test('keeps a place told before it was forgotten, or never told, as it is', () => {
    const places = new ReportedPlaces();
    const kept = places.told(400);
    places.forget();
    assert.strictEqual(places.kept(1000, 7, 900, kept), 1007);
    assert.strictEqual(places.kept(1000, 7, 900, undefined), 1007);
  });

  test('keeps a place it never told as it is once, and by what was scrolled since when the same place comes again, as a list whose page loaded again was sent the place its page before told twice and went back to it after it was scrolled', () => {
    const places = new ReportedPlaces();
    const first = places.kept(1000, 7, 0, 12);
    assert.strictEqual(first, 1007);
    assert.strictEqual(places.kept(1000, 7, first + 30, 12), 1037);
  });

  test('keeps a place its page before told by what was scrolled since it was kept, though the page loaded again told a place under the same number since, as a page loaded again counted its places from the first again and took the place it told for the one sent, which took a list a wheel had moved back on a busy machine', async () => {
    const before = await pageLoaded();
    before.told(500);
    const report = before.told(1000);
    const places = await pageLoaded();
    const first = places.kept(1000, 7, 0, report);
    places.told(first + 10);
    places.told(first + 30);
    assert.strictEqual(places.kept(1000, 7, first + 30, report), 1037);
  });

  test('keeps a place told since its page before told one sent again by what was scrolled since, as a page loaded again that told fewer places than the one before took its own for older and forgot them', async () => {
    const before = await pageLoaded();
    const report = [1000, 1001, 1002, 1003, 1004]
      .map((top) => before.told(top))
      .at(-1);
    const places = await pageLoaded();
    const first = places.kept(1000, 7, 0, report);
    const told = places.told(first + 30);
    places.kept(1000, 7, first + 30, report);
    assert.strictEqual(places.kept(1030, 7, first + 70, told), 1077);
  });

  test('keeps its place by what was scrolled since the place told, not by the list moving the rows in view down as the working tree row appears above them', () => {
    const top = 20 * commitRowHeight;
    const places = new ReportedPlaces();
    const told = places.told(top);
    const shifted = workingTreeShift(top, 1, workingTreeRowHeight) ?? 0;
    places.moved(shifted - top);
    const start = workingTreeRowHeight + 20 * commitRowHeight;
    assert.strictEqual(places.kept(start, 0, shifted, told), shifted);
    const later = places.told(shifted + 200);
    places.moved(bubbleLineHeight);
    assert.strictEqual(
      places.kept(start + 200, 0, shifted + 200 + bubbleLineHeight, later),
      start + 200,
    );
  });

  test('keeps its place by what was scrolled since the place told, not by the list keeping its rows in view as one above them is measured taller', () => {
    const top = 20 * commitRowHeight;
    const places = new ReportedPlaces();
    const scroller = laidOutElement({ clientHeight: 500, scrollTop: top });
    const virtualizer = new Virtualizer<Element, Element>({
      count: 100,
      estimateSize: () => commitRowHeight,
      initialOffset: scroller.scrollTop,
      getScrollElement: () => scroller,
      observeElementRect: (_instance, report) => {
        report({ width: 300, height: scroller.clientHeight });
        return noop;
      },
      observeElementOffset: () => noop,
      scrollToFn: movingPlaces(places, (offset, { adjustments = 0 }) => {
        scroller.scrollTop = offset + adjustments;
      }),
    });
    virtualizer._willUpdate();
    virtualizer.getVirtualItems();
    const told = places.told(scroller.scrollTop);
    virtualizer.resizeItem(5, commitRowHeight + bubbleLineHeight);
    assert.strictEqual(scroller.scrollTop, top + bubbleLineHeight);
    const start = 20 * commitRowHeight + bubbleLineHeight;
    assert.strictEqual(
      places.kept(start, 0, scroller.scrollTop, told),
      scroller.scrollTop,
    );
  });
});

suite('Telling the place scrolled to', () => {
  test('tells once scrolling stops, and at once when its list changes before then', async () => {
    let told = 0;
    const tell = trailing(() => told++, 10);
    tell.schedule();
    tell.schedule();
    tell.flush();
    assert.strictEqual(told, 1);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(told, 1);
    tell.flush();
    assert.strictEqual(told, 1);
    tell.schedule();
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.strictEqual(told, 2);
  });

  test('tells a scroll made as another history is drawn as a place in that history, as the browser scrolls a list emptied or replaced before effects run, which told the place as one in the history shown before', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = unchangingMedia(dom.window);
    const globals = {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const before = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const told: string[] = [];
      const listOf = () => dom.window.document.querySelector('main > div');
      function List({ history }: { history: string }) {
        const list = useRef<HTMLDivElement>(null);
        const topNow = useCallback(
          () => () => {
            told.push(history);
            return true;
          },
          [history],
        );
        useScrollReports(list, topNow);
        return <div ref={list} />;
      }
      function ScrolledAsDrawn() {
        useLayoutEffect(() => {
          listOf()?.dispatchEvent(new dom.window.Event('scroll'));
        }, []);
        return null;
      }
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        renderIn(root, <List history="before" />);
      });
      await act(async () => {
        renderIn(
          root,
          <>
            <List history="after" />
            <ScrolledAsDrawn />
          </>,
        );
      });
      await act(async () => {
        root.unmount();
      });
      assert.deepStrictEqual(told, ['after']);
    } finally {
      Object.assign(globalThis, before);
    }
  });
});

suite('Commit list working tree row', () => {
  test('keeps a scrolled list in place when the working tree row appears above it', () => {
    assert.strictEqual(
      workingTreeShift(500, 1, workingTreeRowHeight),
      500 + workingTreeRowHeight,
    );
    assert.strictEqual(
      workingTreeShift(500 + workingTreeRowHeight, -1, workingTreeRowHeight),
      500,
    );
    assert.strictEqual(workingTreeShift(0, 1, workingTreeRowHeight), undefined);
  });

  test('shifts the list rather than scrolling to its target again when only the working tree row comes or goes', () => {
    const target = { index: 3 };
    assert.deepStrictEqual(
      listScroll({ target, offset: 0 }, { target, offset: 1 }),
      { shiftBy: 1 },
    );
  });

  test('scrolls to a new target without shifting, even when the working tree row appears with it', () => {
    const target = { index: 3 };
    assert.deepStrictEqual(
      listScroll({ target: { index: 3 }, offset: 0 }, { target, offset: 1 }),
      { target },
    );
  });

  test('leaves the list alone when neither its target nor the working tree row changes', () => {
    const target = { index: 3 };
    assert.strictEqual(
      listScroll({ target, offset: 1 }, { target, offset: 1 }),
      undefined,
    );
  });

  test('resets scroll to 0 on entering or updating filtered history and restores full-history place without jumping to stale scrollTarget on exit', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = unchangingMedia(dom.window);
    const globals = {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const before = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const places = new ReportedPlaces();
      let currentTop = 0;
      let totalSize = 50_000;
      const viewportHeight = 500;
      const offsetCalls: number[] = [];
      const indexCalls: number[] = [];
      const virtualizer = {
        scrollToOffset: (next: number) => {
          offsetCalls.push(next);
          currentTop = Math.max(
            0,
            Math.min(next, Math.max(0, totalSize - viewportHeight)),
          );
        },
        scrollToIndex: (index: number) => {
          indexCalls.push(index);
          currentTop = Math.max(
            0,
            Math.min(
              index * commitRowHeight,
              Math.max(0, totalSize - viewportHeight),
            ),
          );
        },
        getOffsetForIndex: (index: number) =>
          [index * commitRowHeight, 'start'] as const,
        getTotalSize: () => totalSize,
        getVirtualItems: () => [],
      };
      const fullHistory = new CommitHistory(1000);
      const filtered1 = new CommitHistory(20);
      const filtered2 = new CommitHistory(5);
      const initialTarget = { index: 0 };

      interface ProbeProps {
        readonly history: CommitHistory | undefined;
        readonly offset: number;
        readonly filtered: boolean;
        readonly scrollTarget:
          | {
              readonly index: number;
              readonly offset?: number;
              readonly report?: number;
            }
          | undefined;
        readonly totalHeight: number;
      }

      function Probe(props: ProbeProps) {
        const list = useRef<HTMLDivElement>(null);
        totalSize = props.totalHeight;
        useLayoutEffect(() => {
          const maxTop = Math.max(0, props.totalHeight - viewportHeight);
          if (currentTop > maxTop) {
            currentTop = maxTop;
            list.current?.dispatchEvent(new dom.window.Event('scroll'));
          }
        }, [props.totalHeight]);
        useListPlace({
          listRef: list,
          virtualizer,
          history: props.history,
          offset: props.offset,
          line: workingTreeRowHeight,
          places,
          worktree: '/repo',
          scrollTarget: props.scrollTarget,
          filtered: props.filtered,
          scrollTop: () => currentTop,
          onScrolled: () => undefined,
          version: 0,
        });
        return <div ref={list} />;
      }

      const root = createRoot(main);
      await act(async () => {
        renderIn(
          root,
          <Probe
            history={fullHistory}
            offset={1}
            filtered={false}
            scrollTarget={initialTarget}
            totalHeight={50_000}
          />,
        );
      });
      const listEl = dom.window.document.querySelector('main > div');
      assert.ok(listEl);
      currentTop = 18_000;
      listEl.dispatchEvent(new dom.window.Event('scroll'));
      offsetCalls.length = 0;
      indexCalls.length = 0;

      await act(async () => {
        renderIn(
          root,
          <Probe
            history={filtered1}
            offset={0}
            filtered={true}
            scrollTarget={initialTarget}
            totalHeight={200}
          />,
        );
      });
      assert.strictEqual(currentTop, 0);
      assert.deepStrictEqual(indexCalls, []);

      await act(async () => {
        renderIn(
          root,
          <Probe
            history={filtered2}
            offset={0}
            filtered={true}
            scrollTarget={initialTarget}
            totalHeight={1000}
          />,
        );
      });
      currentTop = 400;
      listEl.dispatchEvent(new dom.window.Event('scroll'));
      await act(async () => {
        renderIn(
          root,
          <Probe
            history={filtered1}
            offset={0}
            filtered={true}
            scrollTarget={initialTarget}
            totalHeight={1000}
          />,
        );
      });
      assert.strictEqual(currentTop, 0);

      await act(async () => {
        renderIn(
          root,
          <Probe
            history={fullHistory}
            offset={1}
            filtered={false}
            scrollTarget={initialTarget}
            totalHeight={50_000}
          />,
        );
      });
      assert.strictEqual(currentTop, 18_000);
      assert.deepStrictEqual(indexCalls, []);

      const report = places.told(18_000);
      await act(async () => {
        renderIn(
          root,
          <Probe
            history={filtered1}
            offset={0}
            filtered={true}
            scrollTarget={initialTarget}
            totalHeight={200}
          />,
        );
      });
      assert.strictEqual(currentTop, 0);
      const keepPlaceTarget = { index: 500, offset: 12, report };
      await act(async () => {
        renderIn(
          root,
          <Probe
            history={filtered1}
            offset={0}
            filtered={true}
            scrollTarget={keepPlaceTarget}
            totalHeight={200}
          />,
        );
      });
      await act(async () => {
        renderIn(
          root,
          <Probe
            history={fullHistory}
            offset={1}
            filtered={false}
            scrollTarget={keepPlaceTarget}
            totalHeight={50_000}
          />,
        );
      });
      assert.strictEqual(currentTop, 501 * commitRowHeight + 12);

      await act(async () => {
        renderIn(
          root,
          <Probe
            history={filtered1}
            offset={0}
            filtered={true}
            scrollTarget={keepPlaceTarget}
            totalHeight={200}
          />,
        );
      });
      const revealedTarget = { index: 42 };
      await act(async () => {
        renderIn(
          root,
          <Probe
            history={fullHistory}
            offset={1}
            filtered={false}
            scrollTarget={revealedTarget}
            totalHeight={50_000}
          />,
        );
      });
      assert.deepStrictEqual(indexCalls, [43]);

      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, before);
    }
  });

  test('still reports scroll anchor when an unloaded commit page arrives within the 150ms trailing delay', async () => {
    vi.useFakeTimers();
    const dom = new JSDOM('<!doctype html><main></main>');
    dom.window.matchMedia = unchangingMedia(dom.window);
    const globals = {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const before = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const history = new CommitHistory(100);
      const places = new ReportedPlaces();
      const reported: { hash: string; offset: number }[] = [];
      let currentTop = 0;
      const virtualizer = {
        getVirtualItems: () => [
          {
            index: 10,
            start: 10 * commitRowHeight,
            end: 11 * commitRowHeight,
          },
        ],
        scrollToIndex: () => undefined,
        scrollToOffset: () => undefined,
        getOffsetForIndex: () => [0, 'start'] as const,
        getTotalSize: () => 100 * commitRowHeight,
        measure: () => undefined,
      };
      let listElement: HTMLDivElement | null = null;
      function Probe({ version }: { version: number }) {
        const listRef = useRef<HTMLDivElement>(null);
        useListPlace({
          listRef,
          worktree: '/repo',
          history,
          version,
          offset: 1,
          filtered: false,
          scrollTarget: undefined,
          line: commitRowHeight,
          virtualizer,
          scrollTop: () => currentTop,
          places,
          onScrolled: (hash, offset) => reported.push({ hash, offset }),
        });
        return (
          <div
            ref={(el) => {
              listRef.current = el;
              listElement = el;
            }}
          />
        );
      }

      await act(async () => {
        renderIn(root, <Probe version={0} />);
      });
      currentTop = 10 * commitRowHeight + 5;
      await act(async () => {
        listElement?.dispatchEvent(new dom.window.Event('scroll'));
      });
      vi.advanceTimersByTime(50);
      history.add(9, [commitInfo('loaded-commit')]);
      await act(async () => {
        renderIn(root, <Probe version={1} />);
      });
      vi.advanceTimersByTime(150);
      assert.deepStrictEqual(reported, [{ hash: 'loaded-commit', offset: 5 }]);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, before);
      vi.useRealTimers();
    }
  });
});
