import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { estimatedRowHeight } from '../../../../lib/page/listRows';
import { VirtualRows } from '../../../../lib/page/virtualRows';
import { noop } from '../../../helpers/fixtures';
import { defaultScrolling } from '../../../../lib/page/scrollSettings';
import { rowScrollerOf } from '../../../../lib/page/scrollbarLinks';

async function inWholeRows(
  run: (shown: {
    readonly main: Element;
    readonly scroller: Element;
    readonly window: JSDOM['window'];
    readonly select: (key: string) => void;
  }) => void | Promise<void>,
  recycled = false,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  for (const [side, size] of [
    ['offsetWidth', 400],
    ['offsetHeight', 240],
    ['clientWidth', 400],
    ['clientHeight', 240],
  ] as const) {
    Object.defineProperty(dom.window.HTMLElement.prototype, side, {
      get: () => size,
    });
  }
  dom.window.HTMLElement.prototype.getBoundingClientRect = function (
    this: HTMLElement,
  ) {
    const height = this.classList.contains('virtual-row')
      ? estimatedRowHeight
      : 240;
    return new dom.window.DOMRect(0, 0, 400, height);
  };
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
    cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
    ResizeObserver: class {
      observe = noop;
      unobserve = noop;
      disconnect = noop;
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const { act } = await import('react');
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const keys = Array.from({ length: 1000 }, (_, index) => `row:${index}`);
    const list = (selectedKey: string | undefined) => (
      <VirtualRows
        scrolling={{ ...defaultScrolling, smooth: false }}
        rows={{
          count: keys.length,
          keyOf: (index: number) => keys[index],
          indexOf: (key: string) => keys.indexOf(key),
        }}
        renderRow={(index) => keys[index]}
        selectedKey={selectedKey}
        initialRect={{ width: 400, height: 240 }}
        wholeRows
        recycled={recycled}
      />
    );
    await act(async () => root.render(list(undefined)));
    const scroller = main.querySelector('.virtual-rows');
    assert.ok(scroller);
    await run({
      main,
      scroller,
      window: dom.window,
      select: (key) => root.render(list(key)),
    });
    await act(async () => root.unmount());
  } finally {
    Object.assign(globalThis, saved);
  }
}

const shownOf = (main: Element) =>
  [...main.querySelectorAll('.virtual-row')].map((row) => ({
    row,
    index: Number(row.getAttribute('data-index')),
    text: row.textContent,
    top: row instanceof HTMLElement ? row.style.top : '',
  }));

suite('Virtual rows', () => {
  test('draws only the rows in view of a long list, not every row', () => {
    const drawn: number[] = [];
    const keys = Array.from({ length: 10_000 }, (_, index) => `row:${index}`);
    renderToStaticMarkup(
      <VirtualRows
        scrolling={defaultScrolling}
        rows={{
          count: keys.length,
          keyOf: (index) => keys[index],
          indexOf: (key) => keys.indexOf(key),
        }}
        renderRow={(index) => {
          drawn.push(index);
          return keys[index];
        }}
        selectedKey={undefined}
        initialRect={{ width: 400, height: 240 }}
      />,
    );
    const inView = Array.from({ length: 10 }, (_, index) => index);
    assert.deepStrictEqual(drawn.slice(0, inView.length), inView);
    assert.ok(drawn.length < 100, `${drawn.length} rows drawn`);
  });

  test('draws a row again only once the function that draws it changes, not each time the list is drawn again as it scrolls, as drawing every row each frame took most of the frame', async () => {
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    for (const [side, size] of [
      ['offsetWidth', 400],
      ['offsetHeight', 240],
      ['clientWidth', 400],
      ['clientHeight', 240],
    ] as const) {
      Object.defineProperty(dom.window.HTMLElement.prototype, side, {
        get: () => size,
      });
    }
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
      cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { act } = await import('react');
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      let drawn = 0;
      const keys = Array.from({ length: 1000 }, (_, index) => `row:${index}`);
      const listed = {
        count: keys.length,
        keyOf: (index: number) => keys[index],
        indexOf: (key: string) => keys.indexOf(key),
      };
      const drawRow = (index: number) => {
        drawn++;
        return keys[index];
      };
      const list = (renderRow: (index: number) => React.ReactNode) => (
        <VirtualRows
          scrolling={defaultScrolling}
          rows={listed}
          renderRow={renderRow}
          selectedKey={undefined}
          initialRect={{ width: 400, height: 240 }}
        />
      );
      await act(async () => root.render(list(drawRow)));
      const shown = main.querySelectorAll('.virtual-row').length;
      assert.ok(shown > 0);

      drawn = 0;
      await act(async () => root.render(list(drawRow)));
      assert.strictEqual(drawn, 0);

      await act(async () => root.render(list((index) => drawRow(index))));
      assert.strictEqual(drawn, main.querySelectorAll('.virtual-row').length);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('goes to the place kept for what it lists once that changes, the top for one with none kept, staying mounted, so a list of the files of each commit is not drawn anew from nothing as the commits are stepped through', async () => {
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
      cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { act } = await import('react');
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const keys = Array.from({ length: 1000 }, (_, index) => `row:${index}`);
      const list = (
        place: string,
        kept: number | undefined,
        selected?: string,
      ) => (
        <VirtualRows
          scrolling={defaultScrolling}
          rows={{
            count: keys.length,
            keyOf: (index: number) => keys[index],
            indexOf: (key: string) => keys.indexOf(key),
          }}
          renderRow={(index) => keys[index]}
          selectedKey={selected}
          initialRect={{ width: 400, height: 240 }}
          placeKey={place}
          initialOffset={kept}
          revealAtStart={kept === undefined}
        />
      );
      await act(async () => root.render(list('one', undefined)));
      const scroller = main.querySelector('.virtual-rows');
      assert.ok(scroller);
      Object.defineProperty(scroller, 'clientHeight', { value: 240 });
      Object.defineProperty(scroller, 'scrollHeight', { value: 20_000 });
      Reflect.set(
        scroller,
        'scrollTo',
        (first: number | { top?: number }, second?: number) => {
          scroller.scrollTop =
            typeof first === 'number' ? (second ?? 0) : (first.top ?? 0);
        },
      );
      scroller.scrollTop = 300;
      await act(async () => root.render(list('two', 120)));
      const placed = [scroller.scrollTop];
      await act(async () => root.render(list('three', undefined)));
      placed.push(scroller.scrollTop);
      await act(async () => root.render(list('four', 120, 'row:0')));
      await act(async () => root.render(list('five', undefined, 'row:50')));
      assert.ok(
        scroller.scrollTop > 0,
        `expected selected row to be revealed, got ${scroller.scrollTop}`,
      );
      assert.ok(
        main.querySelector('.virtual-rows') === scroller,
        'the list kept',
      );
      assert.deepStrictEqual(placed, [120, 0]);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('draws the rows of the place a list of whole rows is moved to as it is moved, by its wheel, its keys or its scrollbar, not a frame later once the browser tells of the scroll, as a page down showed half a list for a frame', async () => {
    const { act } = await import('react');
    await inWholeRows(({ main, scroller }) => {
      const moveTo = rowScrollerOf(scroller);
      assert.ok(moveTo);
      const row = 500;
      act(() => moveTo.dragTo(row * estimatedRowHeight));

      assert.strictEqual(scroller.scrollTop, row * estimatedRowHeight);
      assert.ok(
        main.querySelector(`.virtual-row[data-index="${row}"]`),
        [...main.querySelectorAll('.virtual-row')]
          .map((shown) => shown.getAttribute('data-index'))
          .join(' '),
      );
    });
  });

  test('draws the rows of the row selected far down a list of whole rows as it goes there without gliding, telling the rows where the list is only once React has committed, as telling them while it committed flushed nothing and printed an error', async () => {
    const { act } = await import('react');
    await inWholeRows(async ({ main, scroller, select }) => {
      const row = 500;
      await act(async () => select(`row:${row}`));

      assert.ok(scroller.scrollTop > 0, String(scroller.scrollTop));
      assert.ok(
        main.querySelector(`.virtual-row[data-index="${row}"]`),
        [...main.querySelectorAll('.virtual-row')]
          .map((shown) => shown.getAttribute('data-index'))
          .join(' '),
      );
    });
  });

  test('writes the rows a list comes to into the elements of the rows it left, once it is told its rows may be reused and none of those drawn stays, as dragged by its scrollbar, each with its own place, name and text, and takes the rows out and puts others in as before where some stay or it was not told so', async () => {
    const { act } = await import('react');
    for (const recycled of [true, false]) {
      await inWholeRows(({ main, scroller }) => {
        const moveTo = rowScrollerOf(scroller);
        assert.ok(moveTo);
        const before = shownOf(main);
        act(() => moveTo.dragTo(500 * estimatedRowHeight));
        const after = shownOf(main);
        assert.ok(before.length > 5 && after.length > 5);
        assert.deepStrictEqual(
          after.map(({ index, text, top }) => [index, text, top]),
          after.map(({ index }) => [
            index,
            `row:${index}`,
            `${index * estimatedRowHeight}px`,
          ]),
        );
        assert.deepStrictEqual(
          after.map(({ index }) => index),
          after.map(({ index }) => index).toSorted((a, b) => a - b),
        );
        const reused = after.filter(
          ({ row }, at) => before[at]?.row === row,
        ).length;
        assert.strictEqual(
          reused,
          recycled ? Math.min(before.length, after.length) : 0,
        );

        act(() => moveTo.dragTo(502 * estimatedRowHeight));
        const moved = shownOf(main);
        const stayed = moved.filter(({ index }) =>
          after.some((each) => each.index === index),
        );
        assert.ok(stayed.length > 0 && stayed.length < moved.length);
        for (const { row, index } of moved) {
          const was = after.find((each) => each.row === row);
          assert.strictEqual(was?.index, was && index, String(index));
        }
        assert.deepStrictEqual(
          moved.map(({ index }) => index),
          moved.map(({ index }) => index).toSorted((a, b) => a - b),
        );
      }, recycled);
    }
  });

  test('scrolls a list of whole rows down by the wheel turned alone and leaves the wheel turned with Shift held to scroll sideways, as it scrolled a diff down and across at once', async () => {
    const { act } = await import('react');
    await inWholeRows(({ scroller, window }) => {
      const turn = (shiftKey: boolean) =>
        act(() => {
          scroller.dispatchEvent(
            new window.WheelEvent('wheel', {
              deltaY: 3 * estimatedRowHeight,
              shiftKey,
              bubbles: true,
              cancelable: true,
            }),
          );
        });
      turn(true);
      const held = scroller.scrollTop;
      turn(false);

      assert.deepStrictEqual(
        [held, scroller.scrollTop],
        [0, 3 * estimatedRowHeight],
      );
    });
  });

  test('sizes the rows not drawn yet at the fixed height of a row, so the list is as long as it will be', () => {
    const html = renderToStaticMarkup(
      <VirtualRows
        scrolling={defaultScrolling}
        rows={{
          count: 1000,
          keyOf: (index) => `row:${index}`,
          indexOf: () => -1,
        }}
        renderRow={() => null}
        selectedKey={undefined}
      />,
    );
    const height = 1000 * estimatedRowHeight;
    assert.match(
      html,
      new RegExp(`class="virtual-spacer" style="height:${height}px"`),
    );
  });

  test('waits until rows arrive before restoring a nonzero initialOffset when fixedRowHeight is set so loading does not clamp or clobber saved scroll', async () => {
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
      cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { act } = await import('react');
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const scrolledTo: number[] = [];
      const keys = Array.from({ length: 100 }, (_, index) => `row:${index}`);
      const list = (place: string, count: number, kept: number) => (
        <VirtualRows
          scrolling={defaultScrolling}
          rows={{
            count,
            keyOf: (index) => keys[index],
            indexOf: (key) => keys.indexOf(key),
          }}
          renderRow={(index) => keys[index]}
          selectedKey={undefined}
          initialRect={{ width: 400, height: 240 }}
          fixedRowHeight={18}
          placeKey={place}
          initialOffset={kept}
          revealAtStart={false}
          onScrolled={(offset) => scrolledTo.push(offset)}
        />
      );
      await act(async () => root.render(list('one', 100, 0)));
      const scroller = main.querySelector('.virtual-rows');
      assert.ok(scroller);
      let top = 0;
      let maxScroll = 1800;
      Object.defineProperty(scroller, 'scrollTop', {
        get: () => top,
        set: (value: number) => {
          top = Math.max(0, Math.min(maxScroll, value));
        },
        configurable: true,
      });

      maxScroll = 0;
      await act(async () => root.render(list('two', 0, 120)));
      await act(async () => {
        scroller.dispatchEvent(new dom.window.Event('scroll'));
      });
      assert.deepStrictEqual(scrolledTo, []);

      maxScroll = 1800;
      await act(async () => root.render(list('two', 100, 120)));
      assert.strictEqual(top, 120);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});

suite('Virtual rows for assistive technology', () => {
  const keys = ['folder:a', 'file:a/b', 'file:c'];
  const listed = {
    count: keys.length,
    keyOf: (index: number) => keys[index],
    indexOf: (key: string) => keys.indexOf(key),
  };
  const drawn = (selectedKey: string, tree: boolean) =>
    new JSDOM(
      renderToStaticMarkup(
        <VirtualRows
          scrolling={defaultScrolling}
          rows={listed}
          renderRow={(index) => keys[index]}
          selectedKey={selectedKey}
          label="Files"
          treeItemOf={
            tree
              ? (index) =>
                  index === 0
                    ? { level: 1, expanded: true }
                    : { level: index === 1 ? 2 : 1 }
              : undefined
          }
          onKeyDown={noop}
          initialRect={{ width: 400, height: 240 }}
        />,
      ),
    ).window.document;

  test('tells that the rows form a tree, how deep each lies, whether a folder is open, and which row is picked', () => {
    const document = drawn('file:a/b', true);
    const tree = document.querySelector('[role="tree"]');
    assert.strictEqual(tree?.getAttribute('aria-label'), 'Files');
    assert.deepStrictEqual(
      Array.from(document.querySelectorAll('[role="treeitem"]'), (item) => [
        item.textContent,
        item.getAttribute('aria-level'),
        item.getAttribute('aria-expanded'),
        item.getAttribute('aria-selected'),
      ]),
      [
        ['folder:a', '1', 'true', 'false'],
        ['file:a/b', '2', null, 'true'],
        ['file:c', '1', null, 'false'],
      ],
    );
    assert.strictEqual(
      document.getElementById(tree.getAttribute('aria-activedescendant') ?? '')
        ?.textContent,
      'file:a/b',
    );
  });

  test('tells that the rows form a list without levels', () => {
    const document = drawn('file:c', false);
    const list = document.querySelector('[role="listbox"]');
    assert.ok(list);
    assert.strictEqual(document.querySelectorAll('[role="option"]').length, 3);
    assert.strictEqual(
      document
        .getElementById(list.getAttribute('aria-activedescendant') ?? '')
        ?.getAttribute('aria-selected'),
      'true',
    );
  });
});
