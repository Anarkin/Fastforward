import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, createElement } from 'react';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import {
  pdfFound,
  usePdfPreview,
} from '../../../../../tools/viewer/page/pdfPreview';
import {
  ViewerStore,
  createViewerStore,
} from '../../../../../tools/viewer/page/store';
import { matchCount } from '../../../../../lib/shared/textMatches';
import { noop } from '../../../../helpers/fixtures';

const pdfCount = (
  query: string,
  options: typeof plainSearch,
  found: Parameters<typeof pdfFound>[0],
) => matchCount(query, options, pdfFound(found));

suite('Searching a PDF viewed', () => {
  test('says it is searching until PDF.js finds a match or goes through the PDF, then counts as the diff does', () => {
    assert.strictEqual(pdfCount('', plainSearch, undefined), '');
    assert.strictEqual(pdfCount('fox', plainSearch, undefined), 'Searching…');
    assert.strictEqual(
      pdfCount('fox', plainSearch, {
        current: 0,
        total: 0,
        done: false,
        settled: false,
      }),
      'Searching…',
    );
    assert.strictEqual(
      pdfCount('fox', plainSearch, {
        current: 0,
        total: 0,
        done: true,
        settled: true,
      }),
      'No matches',
    );
    assert.strictEqual(
      pdfCount('fox', plainSearch, {
        current: 2,
        total: 30,
        done: false,
        settled: false,
      }),
      '2 of 30',
    );
  });

  test('does not write an empty pdfFind on mount and resets stale found counts when the PDF unmounts or reloads', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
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
      const store = createViewerStore(noop);
      store
        .getState()
        .receive({ type: 'show', tab: '2', file: '/docs/book.pdf' });
      let latest: ReturnType<typeof usePdfPreview> | undefined;
      function Probe() {
        latest = usePdfPreview('2');
        return null;
      }
      const root = createRoot(main);
      act(() => {
        root.render(
          createElement(
            ViewerStore.Provider,
            { value: store },
            createElement(Probe),
          ),
        );
      });
      assert.strictEqual(
        store.getState().tabs.get('2')?.tabView?.pdfFind,
        undefined,
      );

      act(() => {
        latest?.controls.onFound({
          current: 2,
          total: 5,
          done: true,
          settled: true,
        });
      });
      assert.strictEqual(latest?.find.found.matches, 5);
      assert.strictEqual(
        store.getState().tabs.get('2')?.tabView?.pdfFind?.current,
        2,
      );

      act(() => {
        latest?.controls.onShown(undefined);
      });
      assert.strictEqual(latest?.find.found.matches, 0);
      assert.strictEqual(latest?.find.found.searching, true);
      assert.strictEqual(
        store.getState().tabs.get('2')?.tabView?.pdfFind?.current,
        2,
      );

      act(() => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
