import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ViewerToHost } from '../../../../../tools/viewer/shared/protocol';
import { createViewerStore } from '../../../../../tools/viewer/page/store';

const hash = '0123456789abcdef0123456789abcdef01234567';

const listed = {
  versions: [
    { rev: hash, path: '/work/a.txt', date: 1000, subject: 'one', gone: false },
  ],
  staged: false,
  onDisk: true,
  changed: false,
};

function viewerStore() {
  const posted: ViewerToHost[] = [];
  const store = createViewerStore((message) => posted.push(message));
  return { posted, store };
}

suite('Viewer store versions', () => {
  test('keeps which version of its file the tab shown shows, and the versions listed of each tab, forgetting them once the tab closes', () => {
    const { store } = viewerStore();
    const { receive } = store.getState();
    receive({ type: 'show', tab: '1', file: '/work/a.txt', version: hash });
    receive({ type: 'versions', tab: '1', ...listed });
    assert.strictEqual(store.getState().version, hash);
    assert.deepStrictEqual(store.getState().tabs.get('1')?.versions, listed);

    receive({ type: 'show', tab: '2', file: '/work/b.txt' });
    assert.strictEqual(store.getState().version, undefined);
    assert.deepStrictEqual(store.getState().tabs.get('1')?.versions, listed);
    receive({ type: 'closed', tab: '1' });
    assert.strictEqual(store.getState().tabs.has('1'), false);
  });

  test('drops what a tab showed once it shows another version of its file, as the main process views that anew', () => {
    const { store } = viewerStore();
    const { receive } = store.getState();
    receive({ type: 'show', tab: '1', file: '/work/a.txt' });
    receive({ type: 'viewing', tab: '1', size: 3, version: 'on disk' });
    assert.notStrictEqual(store.getState().viewed, undefined);

    receive({ type: 'show', tab: '1', file: '/work/a.txt', version: hash });
    assert.strictEqual(store.getState().viewed, undefined);
  });

  test('asks the main process to show the version chosen of the file of the tab shown, or the file on disk', () => {
    const { posted, store } = viewerStore();
    store.getState().receive({ type: 'show', tab: '1', file: '/work/a.txt' });
    store.getState().chooseVersion(hash);
    store.getState().chooseVersion(undefined);
    assert.deepStrictEqual(posted, [
      { type: 'chooseVersion', tab: '1', rev: hash },
      { type: 'chooseVersion', tab: '1' },
    ]);
  });

  test('asks the main process to compare the version of the tab shown with the one before it, and nothing while no tab shows', () => {
    const { posted, store } = viewerStore();
    store.getState().compareVersions();
    store.getState().receive({ type: 'show', tab: '1', file: '/work/a.txt' });
    store.getState().compareVersions();
    assert.deepStrictEqual(posted, [{ type: 'compareVersions', tab: '1' }]);
  });

  test('asks the main process to refresh the tab shown, and nothing while no tab shows', () => {
    const { posted, store } = viewerStore();
    store.getState().refresh();
    store.getState().receive({ type: 'show', tab: '1', file: '/work/a.txt' });
    store.getState().refresh();
    assert.deepStrictEqual(posted, [{ type: 'refresh', tab: '1' }]);
  });

  test('clears stored versions when an empty versions list arrives and flushes pending PDF place on keepTabs and releaseTab', () => {
    const { posted, store } = viewerStore();
    const { receive, keepPdfPlace, keepTabs, releaseTab } = store.getState();
    receive({ type: 'show', tab: '1', file: '/work/book.pdf' });
    receive({ type: 'viewing', tab: '1', size: 100, version: 'v1' });
    receive({ type: 'versions', tab: '1', ...listed });
    assert.deepStrictEqual(store.getState().tabs.get('1')?.versions, listed);

    receive({
      type: 'versions',
      tab: '1',
      versions: [],
      staged: false,
      changed: false,
      onDisk: true,
    });
    assert.strictEqual(store.getState().tabs.get('1')?.versions, undefined);

    const place = { page: 5, left: 0, top: 10 };
    keepPdfPlace('1', 'v1', 'ab12', place);
    keepTabs();
    assert.deepStrictEqual(posted, [
      {
        type: 'savePdfPlace',
        tab: '1',
        version: 'v1',
        fingerprint: 'ab12',
        place,
      },
    ]);

    posted.length = 0;
    const nextPlace = { page: 8, left: 0, top: 20 };
    keepPdfPlace('1', 'v1', 'ab12', nextPlace);
    releaseTab('1');
    assert.deepStrictEqual(posted, [
      {
        type: 'savePdfPlace',
        tab: '1',
        version: 'v1',
        fingerprint: 'ab12',
        place: nextPlace,
      },
    ]);
  });

  test('flushes departing savePdfPlace immediately without queueing behind awaited viewing on version switches', () => {
    const { posted, store } = viewerStore();
    const { receive, keepPdfPlace, flushPdfPlace } = store.getState();
    receive({ type: 'show', tab: '1', file: '/work/book.pdf' });
    receive({ type: 'viewing', tab: '1', size: 100, version: 'v1' });

    const departingPlace = { page: 14, left: 0, top: 80 };
    receive({ type: 'show', tab: '1', file: '/work/book.pdf', version: hash });
    keepPdfPlace('1', 'v1', 'ab12', departingPlace);
    flushPdfPlace();

    assert.deepStrictEqual(posted, [
      {
        type: 'savePdfPlace',
        tab: '1',
        version: 'v1',
        fingerprint: 'ab12',
        place: departingPlace,
      },
    ]);
  });
});
