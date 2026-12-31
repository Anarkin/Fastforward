import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { windowPage } from '../../../../../boot/files';
import {
  plainSearch,
  type SearchOptions,
} from '../../../../../lib/shared/searchOptions';
import type {
  PdfEvents,
  ShownPdf,
} from '../../../../../tools/viewer/page/pdfDocument';
import type { PdfFound } from '../../../../../tools/viewer/page/pdfFinds';
import { PdfPane } from '../../../../../tools/viewer/page/pdfView';
import { noop, waitFor } from '../../../../helpers/fixtures';

interface Opening {
  readonly size: number;
  readonly events: PdfEvents;
  readonly shown: PromiseWithResolvers<ShownPdf | undefined>;
}

const openings = vi.hoisted((): Opening[] => []);

const styleLoad = vi.hoisted((): { error?: Error | undefined } => ({}));

vi.mock('../../../../../tools/viewer/page/pdfStyles', async (actual) => {
  const real =
    await actual<typeof import('../../../../../tools/viewer/page/pdfStyles')>();
  return {
    ...real,
    holdPdfStyles: (doc: Document) => {
      const held = real.holdPdfStyles(doc);
      if (styleLoad.error === undefined) {
        return held;
      }
      const error = styleLoad.error;
      styleLoad.error = undefined;
      return { loaded: Promise.reject(error), release: held.release };
    },
  };
});

vi.mock('../../../../../tools/viewer/page/pdfDocument', () => ({
  showPdf: (
    _container: unknown,
    _url: string,
    size: number,
    events: PdfEvents,
  ) => {
    const shown = Promise.withResolvers<ShownPdf | undefined>();
    openings.push({ size, events, shown });
    return shown.promise;
  },
  pdfFailure: (error: unknown) => `Failed: ${String(error)}`,
}));

const shownPdf: ShownPdf = {
  fingerprint: 'book',
  find: noop,
  closeFind: noop,
  zoomBy: noop,
  resetZoom: noop,
  tellPlace: noop,
  close: noop,
};

async function paned(
  check: (pane: {
    readonly main: Element;
    readonly outside: HTMLInputElement;
    readonly founds: PdfFound[];
    readonly shownEvents: (ShownPdf | undefined)[];
    readonly places: {
      readonly tab: string;
      readonly version: string | undefined;
      readonly fingerprint: string;
      readonly place: {
        readonly page: number;
        readonly left: number;
        readonly top: number;
      };
    }[];
    readonly show: (
      size: number,
      query?: string,
      file?: string,
      options?: {
        readonly tab?: string;
        readonly version?: string;
        readonly allAsked?: number;
      },
    ) => void;
    readonly leave: () => void;
  }) => Promise<void>,
): Promise<void> {
  openings.length = 0;
  const dom = new JSDOM('<!doctype html><main></main><input>', {
    url: windowPage(false),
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
    const outside = dom.window.document.querySelector('input');
    assert.ok(main);
    assert.ok(outside);
    const founds: PdfFound[] = [];
    const shownEvents: (ShownPdf | undefined)[] = [];
    const places: {
      readonly tab: string;
      readonly version: string | undefined;
      readonly fingerprint: string;
      readonly place: {
        readonly page: number;
        readonly left: number;
        readonly top: number;
      };
    }[] = [];
    const root = createRoot(main);
    let left = false;
    await check({
      main,
      outside,
      founds,
      shownEvents,
      places,
      show: (size, query = '', file = 'book.pdf', options = {}) =>
        act(() => {
          const tab = options.tab ?? 'tab-1';
          const version = options.version ?? `v-${size}`;
          root.render(
            <PdfPane
              tab={tab}
              version={version}
              file={file}
              url={`viewed?tab=${tab}&file=${file}&v=${version}`}
              size={size}
              query={query}
              options={{ ...plainSearch, wholeWord: true }}
              zoomOf={() => undefined}
              onZoom={noop}
              placeOf={() => Promise.resolve(undefined)}
              onPlace={(placedTab, placedVersion, fingerprint, place) =>
                places.push({
                  tab: placedTab,
                  version: placedVersion,
                  fingerprint,
                  place,
                })
              }
              onFound={(found) => founds.push(found)}
              onShown={(pdf) => shownEvents.push(pdf)}
              {...(options.allAsked !== undefined && {
                allAsked: options.allAsked,
              })}
            />,
          );
        }),
      leave: () =>
        act(() => {
          left = true;
          root.unmount();
        }),
    });
    if (!left) {
      act(() => root.unmount());
    }
  } finally {
    Object.assign(globalThis, saved);
  }
}

const settle = () =>
  act(() => new Promise((resolve) => setTimeout(resolve, 20)));

const failureOf = (main: Element) =>
  main.querySelector('.pdf-failure')?.textContent;

suite('PDF pane', () => {
  test('takes away what it said of a PDF it could not show once the file changes, as the failure of a file cut short for a moment stayed over the PDF shown again', async () => {
    await paned(async ({ main, show }) => {
      show(0);
      await waitFor(() => openings.length === 1, 'the PDF opened');
      await act(async () => {
        openings[0]?.shown.reject(new Error('Empty'));
        await Promise.resolve();
      });
      await settle();
      assert.strictEqual(failureOf(main), 'Failed: Error: Empty');

      show(10);
      await waitFor(() => openings.length === 2, 'the PDF opened again');
      assert.strictEqual(failureOf(main), undefined);
      await act(async () => {
        openings[1]?.shown.resolve(shownPdf);
        await Promise.resolve();
      });
      assert.strictEqual(failureOf(main), undefined);
    });
  });

  test('says a PDF shown could not be shown once part of it could not be read', async () => {
    await paned(async ({ main, shownEvents, show }) => {
      show(10);
      await waitFor(() => openings.length === 1, 'the PDF opened');
      await act(async () => {
        openings[0]?.shown.resolve(shownPdf);
        await Promise.resolve();
      });
      assert.strictEqual(shownEvents.at(-1), shownPdf);

      act(() => openings[0]?.events.onFailure(new Error('Unread')));

      assert.strictEqual(failureOf(main), 'Failed: Error: Unread');
      assert.strictEqual(shownEvents.at(-1), undefined);
    });
  });

  test('keeps the focus where it is once the file changes and searches the PDF shown again for what the find has, as it took the focus from the find and its count stayed of the PDF before', async () => {
    await paned(async ({ main, outside, founds, show }) => {
      show(10);
      const pane = main.querySelector<HTMLElement>('.pdf-scroll');
      await waitFor(() => openings.length === 1, 'the PDF opened');
      assert.ok(
        pane?.ownerDocument.activeElement === pane,
        'the pane took the focus',
      );
      await act(async () => {
        openings[0]?.shown.resolve(shownPdf);
        await Promise.resolve();
      });

      outside.focus();
      show(20, 'fox');
      await waitFor(() => openings.length === 2, 'the PDF opened again');
      assert.ok(
        outside.ownerDocument.activeElement === outside,
        'the find kept the focus',
      );
      assert.deepStrictEqual(founds, [
        { current: 0, total: 0, done: false, settled: false },
      ]);
      const finds: [string, SearchOptions, number][] = [];
      await act(async () => {
        openings[1]?.shown.resolve({
          ...shownPdf,
          find: (query, options, step) => finds.push([query, options, step]),
        });
        await Promise.resolve();
      });
      assert.deepStrictEqual(finds, [
        ['fox', { ...plainSearch, wholeWord: true }, 0],
      ]);

      act(() => pane?.focus());
      show(30, 'fox');
      await waitFor(() => openings.length === 3, 'the PDF opened once more');
      assert.ok(
        pane?.ownerDocument.activeElement === pane,
        'the pane kept the focus',
      );
    });
  });

  test('opens no PDF given up on before PDF.js had loaded', async () => {
    await paned(async ({ show, leave }) => {
      show(10);
      leave();
      await settle();
      await settle();

      assert.strictEqual(openings.length, 0);
    });
  });

  test('flushes the remembered place before reloading the same tab with a new size', async () => {
    await paned(async ({ show }) => {
      show(10);
      await waitFor(() => openings.length === 1, 'the PDF opened');
      let told = 0;
      await act(async () => {
        openings[0]?.shown.resolve({
          ...shownPdf,
          tellPlace: () => {
            told += 1;
          },
        });
        await Promise.resolve();
      });

      show(20);
      await waitFor(() => openings.length === 2, 'the PDF reloaded');
      assert.strictEqual(told, 1);
    });
  });

  test('shows a failure message instead of leaving an unhandled rejection when PDF setup fails', async () => {
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', onUnhandled);
    styleLoad.error = new Error('Styles failed');
    try {
      await paned(async ({ main, show }) => {
        show(10);
        await settle();
        assert.ok(failureOf(main)?.includes('Styles failed'));
      });
      assert.deepStrictEqual(unhandled, []);
    } finally {
      styleLoad.error = undefined;
      process.off('unhandledRejection', onUnhandled);
    }
  });

  test('opens a PDF written anew where the one before it was left, as one exported again carries another fingerprint and opened at its top, but another PDF at its own place', async () => {
    const place = { page: 30, left: 0, top: 400 };
    await paned(async ({ show }) => {
      show(1);
      await waitFor(() => openings.length === 1, 'the first opening');
      const first = openings[0]?.events;
      assert.strictEqual(await first?.placeOf('one'), undefined);
      first?.onPlace('one', place);
      show(2);
      await waitFor(() => openings.length === 2, 'the PDF written anew');
      assert.deepStrictEqual(await openings[1]?.events.placeOf('two'), place);
      show(2, '', 'other.pdf');
      await waitFor(() => openings.length === 3, 'the other PDF');
      assert.strictEqual(await openings[2]?.events.placeOf('three'), undefined);
    });
  });

  test('reports the departing tab and version when tellPlace flushes during a version or tab switch', async () => {
    const place = { page: 9, left: 0, top: 120 };
    await paned(async ({ show, places }) => {
      show(10, '', 'book.pdf', { tab: 'tab-a', version: 'v1' });
      await waitFor(() => openings.length === 1, 'v1 opened');
      const firstEvents = openings[0]?.events;
      await act(async () => {
        openings[0]?.shown.resolve({
          ...shownPdf,
          tellPlace: () => firstEvents?.onPlace('fp-v1', place),
        });
        await Promise.resolve();
      });

      show(20, '', 'other.pdf', { tab: 'tab-b', version: 'v2' });
      await waitFor(() => openings.length === 2, 'v2 opened');
      assert.deepStrictEqual(places, [
        { tab: 'tab-a', version: 'v1', fingerprint: 'fp-v1', place },
      ]);
    });
  });

  test('selects all children inside the PDF scroll container when allAsked increments', async () => {
    await paned(async ({ main, show }) => {
      show(10, '', 'book.pdf', { allAsked: 0 });
      const scroller = main.querySelector('.pdf-scroll');
      assert.ok(scroller !== null);
      const doc = scroller.ownerDocument;
      const page = doc.createElement('span');
      page.textContent = 'PDF content';
      scroller.querySelector('.pdfViewer')?.append(page);

      show(10, '', 'book.pdf', { allAsked: 1 });
      const selection = doc.getSelection();
      assert.strictEqual(selection?.toString(), 'PDF content');
    });
  });
});
