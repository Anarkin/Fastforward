import * as assert from 'node:assert';
import { act, useState } from 'react';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import type { ViewerToHost } from '../../../../../tools/viewer/shared/protocol';
import {
  useViewerFind,
  type ViewerFind,
  type ViewerSearch,
} from '../../../../../tools/viewer/page/find';
import {
  createViewerStore,
  ViewerStore,
} from '../../../../../tools/viewer/page/store';
import type { Viewing } from '../../../../../tools/viewer/page/viewing';
import { mounted } from '../../../../helpers/mounted';

interface Probe {
  readonly search: ViewerSearch;
  readonly find: ViewerFind;
  readonly switchTab: (next: string, viewing?: Viewing) => void;
}

const viewingOf = (tab: string, size?: number, version = '1'): Viewing => ({
  tab,
  size,
  version,
});

function FinderHarness({
  initialTab,
  initialViewing,
  onState,
}: {
  readonly initialTab: string;
  readonly initialViewing: Viewing | undefined;
  readonly onState: (probe: Probe) => void;
}) {
  const [active, setActive] = useState<{
    readonly tab: string;
    readonly viewing: Viewing | undefined;
  }>({ tab: initialTab, viewing: initialViewing });
  const result = useViewerFind(active.tab, active.viewing, 'utf-8');
  onState({
    search: result,
    find: result.find,
    switchTab: (next, viewing = viewingOf(next, 2_000)) =>
      setActive({ tab: next, viewing }),
  });
  return null;
}

suite('useViewerFind cached search jumps', () => {
  test('jumps to the first match at or after the current scroll position when re-entering a cached query after closing Find and scrolling', async () => {
    const posted: ViewerToHost[] = [];
    const store = createViewerStore((message) => posted.push(message));
    store.getState().receive({
      type: 'show',
      tab: '1',
      file: 'C:\\work\\1.txt',
    });
    store.getState().receive({
      type: 'viewing',
      tab: '1',
      size: 2_000,
      version: '1',
    });
    let latest: Probe | undefined;

    await mounted(
      <ViewerStore.Provider value={store}>
        <FinderHarness
          initialTab="1"
          initialViewing={viewingOf('1', 2_000)}
          onState={(probe) => {
            latest = probe;
          }}
        />
      </ViewerStore.Provider>,
      () => {
        assert.ok(latest !== undefined);
        act(() => {
          latest?.search.search('foo');
        });
        const findAsk = posted.findLast(
          (message) => message.type === 'findText',
        );
        assert.ok(findAsk !== undefined && findAsk.type === 'findText');

        act(() => {
          store.getState().receive({
            type: 'found',
            tab: '1',
            request: findAsk.request,
            matches: [
              { start: 10, end: 13 },
              { start: 500, end: 503 },
              { start: 900, end: 903 },
            ],
            capped: false,
            done: true,
          });
        });
        assert.deepStrictEqual(latest.find.current, { start: 10, end: 13 });
        assert.strictEqual(latest.find.jump, 1);

        act(() => {
          latest?.search.search('');
        });
        act(() => {
          store.getState().keepPlace('1', 400);
        });

        const asksBeforeReenter = posted.filter(
          (message) => message.type === 'findText',
        ).length;
        act(() => {
          latest?.search.search('foo');
        });

        assert.strictEqual(
          posted.filter((message) => message.type === 'findText').length,
          asksBeforeReenter,
        );
        assert.deepStrictEqual(latest.find.current, { start: 500, end: 503 });
        assert.strictEqual(latest.find.jump, 2);

        act(() => {
          store.getState().keepPlace('1', 800);
        });
        act(() => {
          latest?.search.searchFor({
            query: 'foo',
            options: { ...plainSearch },
          });
        });
        assert.strictEqual(
          posted.filter((message) => message.type === 'findText').length,
          asksBeforeReenter,
        );
        assert.deepStrictEqual(latest.find.current, { start: 900, end: 903 });
        assert.strictEqual(latest.find.jump, 3);
      },
    );
  });

  test('does not jump for a cached zero-match query, jumps once viewing loads for a queued cached search, and does not leak awaitingFirst across tab switches', async () => {
    const posted: ViewerToHost[] = [];
    const store = createViewerStore((message) => posted.push(message));
    store.getState().receive({
      type: 'show',
      tab: '1',
      file: 'C:\\work\\1.txt',
    });
    store.getState().receive({
      type: 'viewing',
      tab: '1',
      size: 2_000,
      version: '1',
    });
    store.getState().receive({
      type: 'show',
      tab: '2',
      file: 'C:\\work\\2.txt',
    });
    store.getState().receive({
      type: 'viewing',
      tab: '2',
      size: 2_000,
      version: '1',
    });
    store.getState().keepViewer('2', {
      search: { query: 'bar', options: plainSearch },
      current: 2,
      found: {
        query: 'bar',
        options: plainSearch,
        encoding: 'utf-8',
        version: '1',
        matches: [
          { start: 10, end: 13 },
          { start: 200, end: 203 },
          { start: 600, end: 603 },
        ],
        done: true,
      },
    });
    store.getState().keepPlace('2', 0);

    let latest: Probe | undefined;
    await mounted(
      <ViewerStore.Provider value={store}>
        <FinderHarness
          initialTab="1"
          initialViewing={viewingOf('1', 2_000)}
          onState={(probe) => {
            latest = probe;
          }}
        />
      </ViewerStore.Provider>,
      () => {
        assert.ok(latest !== undefined);
        act(() => {
          latest?.search.search('missing');
        });
        const missingAsk = posted.findLast(
          (message) => message.type === 'findText',
        );
        assert.ok(missingAsk !== undefined && missingAsk.type === 'findText');
        act(() => {
          store.getState().receive({
            type: 'found',
            tab: '1',
            request: missingAsk.request,
            matches: [],
            capped: false,
            done: true,
          });
        });
        assert.strictEqual(latest.find.jump, 0);

        const asksAfterMissing = posted.filter(
          (message) => message.type === 'findText',
        ).length;
        act(() => {
          latest?.search.search('');
        });
        act(() => {
          latest?.search.search('missing');
        });
        assert.strictEqual(
          posted.filter((message) => message.type === 'findText').length,
          asksAfterMissing,
        );
        assert.strictEqual(latest.search.found.searching, false);
        assert.strictEqual(latest.find.jump, 0);

        act(() => {
          latest?.search.search('absent');
        });
        const absentAsk = posted.findLast(
          (message) => message.type === 'findText',
        );
        assert.ok(
          absentAsk !== undefined &&
            absentAsk.type === 'findText' &&
            absentAsk.request !== missingAsk.request,
        );
        act(() => {
          store.getState().receive({
            type: 'found',
            tab: '1',
            request: absentAsk.request,
            matches: [],
            capped: false,
            done: true,
          });
        });
        act(() => {
          latest?.switchTab('1', viewingOf('1', 2_000, '2'));
        });
        const reloadedAsk = posted.findLast(
          (message) => message.type === 'findText',
        );
        assert.ok(
          reloadedAsk !== undefined &&
            reloadedAsk.type === 'findText' &&
            reloadedAsk.request !== absentAsk.request,
        );
        act(() => {
          store.getState().receive({
            type: 'found',
            tab: '1',
            request: reloadedAsk.request,
            matches: [{ start: 300, end: 306 }],
            capped: false,
            done: true,
          });
        });
        assert.strictEqual(latest.find.matches.length, 1);
        assert.strictEqual(latest.find.jump, 0);

        act(() => {
          latest?.search.search('pending-on-tab-1');
        });
        act(() => {
          latest?.switchTab('2', viewingOf('2', 2_000));
        });
        assert.deepStrictEqual(latest.find.current, { start: 600, end: 603 });
        assert.strictEqual(latest.find.jump, 0);

        act(() => {
          store.getState().keepPlace('2', 150);
          latest?.switchTab('2', viewingOf('2', undefined));
        });
        act(() => {
          latest?.search.search('bar');
        });
        assert.strictEqual(latest.find.jump, 0);
        act(() => {
          latest?.switchTab('2', viewingOf('2', 2_000));
        });
        assert.deepStrictEqual(latest.find.current, { start: 200, end: 203 });
        assert.strictEqual(latest.find.jump, 1);
      },
    );
  });

  test('cancels awaitingFirst on manual step so later streaming match chunks do not override the selected match', async () => {
    const posted: ViewerToHost[] = [];
    const store = createViewerStore((message) => posted.push(message));
    store.getState().receive({
      type: 'show',
      tab: '1',
      file: 'C:\\work\\1.txt',
    });
    store.getState().receive({
      type: 'viewing',
      tab: '1',
      size: 2_000,
      version: '1',
    });
    store.getState().keepPlace('1', 500);

    let latest: Probe | undefined;
    await mounted(
      <ViewerStore.Provider value={store}>
        <FinderHarness
          initialTab="1"
          initialViewing={viewingOf('1', 2_000)}
          onState={(probe) => {
            latest = probe;
          }}
        />
      </ViewerStore.Provider>,
      () => {
        assert.ok(latest !== undefined);
        act(() => {
          latest?.search.search('foo');
        });
        const findAsk = posted.findLast(
          (message) => message.type === 'findText',
        );
        assert.ok(findAsk !== undefined && findAsk.type === 'findText');

        act(() => {
          store.getState().receive({
            type: 'found',
            tab: '1',
            request: findAsk.request,
            matches: [
              { start: 10, end: 13 },
              { start: 50, end: 53 },
            ],
            capped: false,
            done: false,
          });
        });
        act(() => {
          latest?.search.step(1);
        });
        assert.deepStrictEqual(latest.find.current, { start: 50, end: 53 });
        const jumpsAfterStep = latest.find.jump;

        act(() => {
          store.getState().receive({
            type: 'found',
            tab: '1',
            request: findAsk.request,
            matches: [
              { start: 10, end: 13 },
              { start: 50, end: 53 },
              { start: 800, end: 803 },
            ],
            capped: false,
            done: true,
          });
        });
        assert.deepStrictEqual(latest.find.current, { start: 50, end: 53 });
        assert.strictEqual(latest.find.jump, jumpsAfterStep);
      },
    );
  });
});
