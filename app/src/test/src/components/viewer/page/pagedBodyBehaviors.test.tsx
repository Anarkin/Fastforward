import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import type { ScreenRow } from '../../../../../components/cells/page/lines';
import type { FindMark } from '../../../../../components/cells/page/marks';
import { maxColoredBytes } from '../../../../../components/syntax/shared/colorLimit';
import { PagedByteBody } from '../../../../../components/viewer/page/pagedHexBody';
import { PagedTextBody } from '../../../../../components/viewer/page/pagedTextBody';
import type {
  PagedBytesCache,
  PagedRowsCache,
  PagedSideways,
  PagedStream,
  ViewerFind,
} from '../../../../../components/viewer/page/pagedTypes';
import { defaultScrolling } from '../../../../../lib/page/scrollSettings';
import { noZoom } from '../../../../../lib/page/zoom';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { noop } from '../../../../helpers/fixtures';

interface CapturedCellRows {
  readonly rows: readonly ScreenRow[];
  readonly held: readonly ScreenRow[];
  readonly marksOf: (row: ScreenRow) => readonly FindMark[];
  readonly onSelected: (copy: string | undefined) => void;
}

const captured = vi.hoisted(
  (): {
    latest?: CapturedCellRows | undefined;
    mounts: number;
  } => ({ mounts: 0 }),
);

vi.mock('../../../../../components/viewer/page/cellRows', async () => {
  const { useEffect } = await import('react');
  return {
    CellRows: (props: CapturedCellRows) => {
      captured.latest = props;
      useEffect(() => {
        captured.mounts += 1;
      }, []);
      return null;
    },
  };
});

vi.mock('../../../../../components/cells/page/cellFont', () => ({
  useCellFont: () => ({
    font: { char: 8, family: 'monospace', spacing: 0 },
    onFont: () => undefined,
    table: { widthOf: () => 1 },
    widths: {
      advance: 8,
      tabSize: 4,
      columnsOf: (text: string) => text.length,
      widthOf: (text: string) => text.length * 8,
    },
    dotLook: undefined,
  }),
}));

async function withDom(
  run: (dom: JSDOM, host: HTMLElement) => Promise<void>,
): Promise<void> {
  captured.latest = undefined;
  captured.mounts = 0;
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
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
    Object.keys(globals).map((name) => [
      name,
      Object.getOwnPropertyDescriptor(globalThis, name),
    ]),
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, {
      configurable: true,
      writable: true,
      value,
    });
  }
  try {
    const main = dom.window.document.querySelector<HTMLElement>('main');
    assert.ok(main !== null);
    await run(dom, main);
  } finally {
    for (const [name, descriptor] of Object.entries(saved)) {
      if (descriptor === undefined) {
        Reflect.deleteProperty(globalThis, name);
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
    dom.window.close();
  }
}

const noListen = () => () => undefined;
const noReadWhole = () => () => undefined;

suite('Paged viewer body behaviors', () => {
  test('aligns PagedByteBody held row offsets to rowBytes multiples when cached bytes.start is unaligned', async () => {
    await withDom(async (_dom, host) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(host);
      try {
        const bytes: PagedBytesCache = {
          version: 'v1',
          start: 10,
          data: Array.from({ length: 64 }, (_, index) => 0x41 + (index % 26)),
          asked: 64,
        };
        await act(async () => {
          root.render(
            <PagedByteBody
              layout="hex"
              viewing={{ tab: '1', size: 200, version: 'v1' }}
              onPlace={noop}
              zoom={noZoom}
              scrolling={defaultScrolling}
              showWhitespace={false}
              highlightOccurrences={true}
              allAsked={0}
              topByte={16}
              placeOf={() => 16}
              setTopByte={noop}
              keptLeft={0}
              onSidewaysChange={noop}
              bytes={bytes}
              setBytes={noop}
              selectionFor={() => undefined}
              onSelectionChange={noop}
              post={noop}
              listen={noListen}
              copyWhole={noop}
            />,
          );
        });
        assert.ok(captured.latest !== undefined);
        const heldStarts = captured.latest.held.map((row) => row.start);
        assert.deepStrictEqual(heldStarts, [16, 32, 48]);
        assert.ok(
          captured.latest.rows.every((row) => heldStarts.includes(row.start)),
        );
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  test('tracks selection clearing while Find is open and hides occurrence highlights when highlightOccurrences is disabled', async () => {
    await withDom(async (_dom, host) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(host);
      try {
        const keptRows: PagedRowsCache = {
          encoding: 'utf-8',
          version: 'v1',
          rows: [{ start: 0, end: 11, text: 'foo bar foo' }],
          top: { index: 0, from: 0 },
        };
        const renderText = (
          highlightOccurrences: boolean,
          find: ViewerFind | undefined,
        ) =>
          act(async () => {
            root.render(
              <PagedTextBody
                encoding="utf-8"
                language={undefined}
                viewing={{ tab: '1', size: 11, version: 'v1' }}
                find={find}
                place={() => 0}
                onPlace={noop}
                zoom={noZoom}
                scrolling={defaultScrolling}
                wordWrap={false}
                showWhitespace={false}
                highlightOccurrences={highlightOccurrences}
                allAsked={0}
                sidewaysAcross={0}
                keptLeft={0}
                onSidewaysChange={noop}
                keptRows={keptRows}
                keepRows={noop}
                keptText={undefined}
                keepText={noop}
                keptColors={undefined}
                keepColors={noop}
                readWholeText={noReadWhole}
                keptSelection={undefined}
                onKeptSelection={noop}
                post={noop}
                listen={noListen}
                copyWhole={noop}
              />,
            );
          });

        await renderText(true, undefined);
        const row = captured.latest?.rows[0];
        assert.ok(row !== undefined);
        await act(async () => {
          captured.latest?.onSelected('foo');
        });
        assert.strictEqual(captured.latest?.marksOf(row).length, 2);

        await renderText(false, undefined);
        assert.strictEqual(captured.latest?.marksOf(row).length, 0);

        await renderText(true, {
          query: 'bar',
          options: plainSearch,
          matches: [{ start: 4, end: 7 }],
          current: { start: 4, end: 7 },
          jump: 1,
        });
        await act(async () => {
          captured.latest?.onSelected(undefined);
        });
        await renderText(true, undefined);
        assert.strictEqual(captured.latest?.marksOf(row).length, 0);

        const hexBytes: PagedBytesCache = {
          version: 'v1',
          start: 0,
          data: [0x41, 0x42, 0x20, 0x41, 0x42],
          asked: 5,
        };
        const renderHex = (find: ViewerFind | undefined) =>
          act(async () => {
            root.render(
              <PagedByteBody
                layout="hex"
                viewing={{ tab: '1', size: 5, version: 'v1' }}
                find={find}
                onPlace={noop}
                zoom={noZoom}
                scrolling={defaultScrolling}
                showWhitespace={false}
                highlightOccurrences={true}
                allAsked={0}
                topByte={0}
                placeOf={() => 0}
                setTopByte={noop}
                keptLeft={0}
                onSidewaysChange={noop}
                bytes={hexBytes}
                setBytes={noop}
                selectionFor={() => undefined}
                onSelectionChange={noop}
                post={noop}
                listen={noListen}
                copyWhole={noop}
              />,
            );
          });

        await renderHex(undefined);
        const hexRow0 = captured.latest?.rows[0];
        assert.ok(hexRow0 !== undefined);
        await act(async () => {
          captured.latest?.onSelected('4142');
        });
        assert.ok((captured.latest?.marksOf(hexRow0).length ?? 0) > 0);

        await renderHex({
          query: '20',
          options: plainSearch,
          matches: [{ start: 2, end: 3 }],
          current: { start: 2, end: 3 },
          jump: 1,
        });
        await act(async () => {
          captured.latest?.onSelected(undefined);
        });
        await renderHex(undefined);
        assert.strictEqual(captured.latest?.marksOf(hexRow0).length, 0);
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  test('settles ScrollBody horizontal restoration on files larger than maxColoredBytes once rows load', async () => {
    await withDom(async (dom, host) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(host);
      try {
        const sidewaysUpdates: PagedSideways[] = [];
        const listeners = new Set<(message: PagedStream) => void>();
        const keptRows: PagedRowsCache = {
          encoding: 'utf-8',
          version: 'v1',
          rows: [{ start: 0, end: 10, text: 'short line' }],
          top: { index: 0, from: 0 },
        };
        await act(async () => {
          root.render(
            <PagedTextBody
              encoding="utf-8"
              language={undefined}
              viewing={{
                tab: '1',
                size: maxColoredBytes + 1024,
                version: 'v1',
              }}
              place={() => 0}
              onPlace={noop}
              zoom={noZoom}
              scrolling={defaultScrolling}
              wordWrap={false}
              showWhitespace={false}
              highlightOccurrences={false}
              allAsked={0}
              sidewaysAcross={0}
              keptLeft={800}
              onSidewaysChange={(next) => {
                sidewaysUpdates.push(
                  typeof next === 'function' ? next(undefined) : next,
                );
              }}
              keptRows={keptRows}
              keepRows={noop}
              keptText={undefined}
              keepText={noop}
              keptColors={undefined}
              keepColors={noop}
              readWholeText={noReadWhole}
              keptSelection={undefined}
              onKeptSelection={noop}
              post={noop}
              listen={(handler) => {
                listeners.add(handler);
                return () => listeners.delete(handler);
              }}
              copyWhole={noop}
            />,
          );
        });
        const area = dom.window.document.querySelector('.viewer-sideways');
        assert.ok(area !== null);
        Object.defineProperty(area, 'scrollLeft', {
          configurable: true,
          writable: true,
          value: 40,
        });
        await act(async () => {
          area.dispatchEvent(new dom.window.Event('scroll'));
        });
        assert.ok(sidewaysUpdates.some((update) => update.left === 40));
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  test('resets horizontal scroll state across tab switches, shrinks sideways width on version reload, and skips readBytes when viewing.size is undefined', async () => {
    await withDom(async (dom, host) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(host);
      try {
        const sidewaysUpdates: PagedSideways[] = [];
        const renderText = async (
          tab: string,
          version: string,
          text: string,
          keptLeft: number | undefined,
        ) => {
          const keptRows: PagedRowsCache = {
            encoding: 'utf-8',
            version,
            rows: [{ start: 0, end: text.length, text }],
            top: { index: 0, from: 0 },
          };
          await act(async () => {
            root.render(
              <PagedTextBody
                encoding="utf-8"
                language={undefined}
                viewing={{ tab, size: text.length, version }}
                place={() => 0}
                onPlace={noop}
                zoom={noZoom}
                scrolling={defaultScrolling}
                wordWrap={false}
                showWhitespace={false}
                highlightOccurrences={false}
                allAsked={0}
                sidewaysAcross={0}
                keptLeft={keptLeft}
                onSidewaysChange={(next) => {
                  sidewaysUpdates.push(
                    typeof next === 'function' ? next(undefined) : next,
                  );
                }}
                keptRows={keptRows}
                keepRows={noop}
                keptText={undefined}
                keepText={noop}
                keptColors={undefined}
                keepColors={noop}
                readWholeText={noReadWhole}
                keptSelection={undefined}
                onKeptSelection={noop}
                post={noop}
                listen={() => noop}
                copyWhole={noop}
              />,
            );
          });
        };

        await renderText('1', 'v1', 'a'.repeat(200), 0);
        const rowsBox =
          dom.window.document.querySelector<HTMLElement>('.viewer-rows');
        const area =
          dom.window.document.querySelector<HTMLElement>('.viewer-sideways');
        assert.ok(rowsBox !== null && area !== null);
        assert.ok(rowsBox.style.minWidth.includes('200'));

        await renderText('1', 'v2', 'short', 0);
        assert.ok(rowsBox.style.minWidth.includes('5'));

        Object.defineProperty(area, 'scrollLeft', {
          configurable: true,
          writable: true,
          value: 120,
        });
        await act(async () => {
          area.dispatchEvent(new dom.window.Event('scroll'));
        });
        await renderText('2', 'v1', 'second tab', 0);
        assert.strictEqual(area.scrollLeft, 0);

        const askedBytes: unknown[] = [];
        await act(async () => {
          root.render(
            <PagedByteBody
              layout="hex"
              viewing={{ tab: '3', size: undefined, version: 'v1' }}
              onPlace={noop}
              zoom={noZoom}
              scrolling={defaultScrolling}
              showWhitespace={false}
              highlightOccurrences={false}
              allAsked={0}
              topByte={0}
              placeOf={() => 0}
              setTopByte={noop}
              keptLeft={0}
              onSidewaysChange={noop}
              bytes={undefined}
              setBytes={noop}
              selectionFor={() => undefined}
              onSelectionChange={noop}
              post={(message) => askedBytes.push(message)}
              listen={() => noop}
              copyWhole={noop}
            />,
          );
        });
        assert.deepStrictEqual(askedBytes, []);
      } finally {
        await act(async () => root.unmount());
      }
    });
  });

  test('remounts CellRows and resets occurrence highlights across tab switches and avoids NaN/Infinity readBytes in Bytes mode with zero probe width', async () => {
    await withDom(async (_dom, host) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(host);
      try {
        const renderTab = (tab: string, text: string) =>
          act(async () => {
            root.render(
              <PagedTextBody
                encoding="utf-8"
                language={undefined}
                viewing={{ tab, size: text.length, version: 'v1' }}
                place={() => 0}
                onPlace={noop}
                zoom={noZoom}
                scrolling={defaultScrolling}
                wordWrap={false}
                showWhitespace={false}
                highlightOccurrences={true}
                allAsked={0}
                sidewaysAcross={0}
                keptLeft={0}
                onSidewaysChange={noop}
                keptRows={{
                  encoding: 'utf-8',
                  version: 'v1',
                  rows: [{ start: 0, end: text.length, text }],
                  top: { index: 0, from: 0 },
                }}
                keepRows={noop}
                keptText={undefined}
                keepText={noop}
                keptColors={undefined}
                keepColors={noop}
                readWholeText={noReadWhole}
                keptSelection={undefined}
                onKeptSelection={noop}
                post={noop}
                listen={noListen}
                copyWhole={noop}
              />,
            );
          });

        await renderTab('tab-1', 'foo bar foo');
        assert.strictEqual(captured.mounts, 1);
        const firstRow = captured.latest?.rows[0];
        assert.ok(firstRow !== undefined);
        await act(async () => {
          captured.latest?.onSelected('foo');
        });
        assert.strictEqual(captured.latest?.marksOf(firstRow).length, 2);

        await renderTab('tab-2', 'foo baz foo');
        assert.strictEqual(captured.mounts, 2);
        const secondRow = captured.latest?.rows[0];
        assert.ok(secondRow !== undefined);
        assert.strictEqual(captured.latest?.marksOf(secondRow).length, 0);

        await renderTab('tab-1', 'foo bar foo');
        assert.strictEqual(captured.mounts, 3);
        const returnedRow = captured.latest?.rows[0];
        assert.ok(returnedRow !== undefined);
        assert.strictEqual(captured.latest?.marksOf(returnedRow).length, 0);

        const asked: unknown[] = [];
        await act(async () => {
          root.render(
            <PagedByteBody
              layout="text"
              viewing={{ tab: 'bytes-1', size: 1024, version: 'v1' }}
              onPlace={noop}
              zoom={noZoom}
              scrolling={defaultScrolling}
              showWhitespace={false}
              highlightOccurrences={true}
              allAsked={0}
              topByte={0}
              placeOf={() => 0}
              setTopByte={noop}
              keptLeft={0}
              onSidewaysChange={noop}
              bytes={undefined}
              setBytes={noop}
              selectionFor={() => undefined}
              onSelectionChange={noop}
              post={(message) => asked.push(message)}
              listen={noListen}
              copyWhole={noop}
            />,
          );
        });
        const readRequests = asked.filter(
          (message): message is { start: number; length: number } =>
            typeof message === 'object' &&
            message !== null &&
            'type' in message &&
            message.type === 'readBytes',
        );
        assert.ok(readRequests.length > 0);
        for (const req of readRequests) {
          assert.ok(
            Number.isSafeInteger(req.start) && req.start >= 0,
            JSON.stringify(req),
          );
          assert.ok(
            Number.isInteger(req.length) && req.length > 0,
            JSON.stringify(req),
          );
        }
      } finally {
        await act(async () => root.unmount());
      }
    });
  });
});
