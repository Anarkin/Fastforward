import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, createElement, useRef } from 'react';
import { useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import { suite, test } from 'vitest';
import { parsePatch } from '../../../../../components/diff/page/diff';
import { diffRows, lineKeys } from '../../../../../components/diff/page/rows';
import {
  diffMarks,
  useDiffMarks,
} from '../../../../../components/diff/page/rowMarks';
import { rowMeasures } from '../../../../../components/diff/page/rowMeasures';
import { ScrollbarMarks } from '../../../../../lib/page/scrollbarMarks';
import { wrappedLines } from '../../../../../lib/page/wordWrap';

const patch = [
  'diff --git a/a.ts b/a.ts',
  '--- a/a.ts',
  '+++ b/a.ts',
  '@@ -1,2 +1,2 @@',
  ' const Find = 1;',
  '-const find = 2;',
  '+const finder = 2;',
  '@@ -10,1 +10,1 @@',
  ' find(find);',
  'diff --git a/b.ts b/b.ts',
  '--- a/b.ts',
  '+++ b/b.ts',
  '@@ -1,1 +1,1 @@',
  '-nothing',
  '+FIND',
  '',
].join('\n');

suite('Find in diff', () => {
  test('marks the changes on the scrollbar whatever is shown, the hunks of several files as a file shown entire, and the matches, each kind once where its marks are too close to tell apart', () => {
    const rows = diffRows(parsePatch(patch), new Map(), undefined);
    const keys = lineKeys(rows);
    const matched = new Map([['0:3', []]]);
    const kinds = (least: number) =>
      diffMarks(rows, keys, matched, least).map((mark) => mark.kind);
    assert.deepStrictEqual(kinds(0), [
      'removed',
      'added',
      'removed',
      'added',
      'match',
    ]);
    assert.deepStrictEqual(kinds(1), ['removed', 'added', 'match']);
  });

  test('marks the line of the current match in its own color over the other matches, where the find is, and nothing more without one', () => {
    const rows = diffRows(parsePatch(patch), new Map(), undefined);
    const keys = lineKeys(rows);
    const matched = new Map([['0:3', []]]);
    const marks = (current: string | undefined) =>
      diffMarks(rows, keys, matched, 0, undefined, current)
        .filter((mark) => mark.kind === 'match' || mark.kind === 'current')
        .map((mark) => [mark.kind, mark.top]);
    const [match] = marks(undefined);
    assert.ok(match);
    assert.deepStrictEqual(
      [marks('0:3'), marks(undefined)],
      [[match, ['current', match[1]]], [match]],
    );
  });

  test('keeps every scrollbar mark at the exact same pixel position while scrolling a large wrapped changeset resizes newly visited rows past the initial estimate window', async () => {
    const columns = { left: 48, right: 48 };
    const lineHeight = 17.6;
    const indentedWrapped = `        return processChangedItemWithLongIdentifier(${'value, '.repeat(7)}options);`;
    const body: string[] = [
      'diff --git a/large.ts b/large.ts',
      '--- a/large.ts',
      '+++ b/large.ts',
      '@@ -1,2400 +1,2400 @@',
    ];
    for (let index = 0; index < 2400; index++) {
      if (index % 60 === 10) {
        body.push(`-const oldLine${index} = ${index};`);
        body.push(`+const newLine${index} = ${index};`);
      } else {
        body.push(` ${indentedWrapped}`);
      }
    }
    const rows = diffRows(
      parsePatch(body.join('\n')),
      new Map(),
      undefined,
      false,
      true,
    );
    const keys = lineKeys(rows);
    const emptyMatches = new Map<string, unknown>();

    const dom = new JSDOM('<!doctype html><main></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      getComputedStyle: dom.window.getComputedStyle,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [
        name,
        Object.getOwnPropertyDescriptor(globalThis, name),
      ]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      let currentVirtualizer: Virtualizer<HTMLDivElement, Element> | undefined;

      function Harness() {
        const list = useRef<HTMLDivElement>(null);
        const shownRow = useRef(0);
        const heights = rowMeasures(
          rows,
          columns,
          lineHeight,
          1.25,
          undefined,
          shownRow,
          false,
        );
        const virtualizer = useVirtualizer({
          count: rows.length,
          getScrollElement: () => list.current,
          initialRect: { width: 900, height: 800 },
          ...heights,
        });
        currentVirtualizer = virtualizer;
        const scrollbarMarks = useDiffMarks({
          rows,
          keys,
          rangesByLine: emptyMatches,
          currentKey: undefined,
          viewport: virtualizer.scrollRect?.height ?? 800,
          estimateSize: heights.estimateSize,
          errorSize: 0,
        });
        return createElement(
          'div',
          null,
          createElement(ScrollbarMarks, scrollbarMarks),
          createElement('div', { ref: list }),
        );
      }

      const trackHeight = 850;
      const thumbLeast = 24;
      const devicePixel = 0.8;
      const snap = (px: number) => Math.round(px / devicePixel) * devicePixel;
      const readPixelTops = () => {
        const box = main.querySelector<HTMLElement>('.scrollbar-marks');
        assert.ok(box);
        const seen = Number(box.style.getPropertyValue('--share-seen'));
        const lead =
          Math.max(0, thumbLeast - trackHeight * seen) /
          (2 * Math.max(0.01, 1 - seen));
        const room = trackHeight - 2 * lead;
        return [...box.querySelectorAll<HTMLElement>('.scrollbar-mark')].map(
          (mark) =>
            Number(
              snap(
                lead + Number(mark.style.getPropertyValue('--mark-top')) * room,
              ).toFixed(2),
            ),
        );
      };

      const root = createRoot(main);
      try {
        await act(async () => {
          root.render(createElement(Harness));
        });
        const initialTops = readPixelTops();
        assert.ok(initialTops.length > 20);

        const exactWrappedHeight =
          wrappedLines(indentedWrapped, columns.left) * lineHeight;
        await act(async () => {
          assert.ok(currentVirtualizer);
          for (let index = 1050; index < 1800; index++) {
            const row = rows[index];
            if (row?.kind === 'split' && row.left?.line.kind === 'context') {
              currentVirtualizer.resizeItem(index, exactWrappedHeight);
            }
          }
        });

        const scrolledTops = readPixelTops();
        assert.deepStrictEqual(scrolledTops, initialTops);
      } finally {
        await act(async () => {
          root.unmount();
        });
      }
    } finally {
      for (const [name, descriptor] of Object.entries(saved)) {
        if (descriptor === undefined) {
          Reflect.deleteProperty(globalThis, name);
        } else {
          Object.defineProperty(globalThis, name, descriptor);
        }
      }
    }
  });
});
