import * as assert from 'node:assert';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import type { PaintToHost } from '../../../../../tools/paint/shared/protocol';
import {
  createPaintStore,
  PaintStore,
} from '../../../../../tools/paint/page/store';
import { Surface } from '../../../../../tools/paint/page/surface';
import { strings } from '../../../../../lib/shared/strings';
import { defaultSettings } from '../../../../helpers/fixtures';

suite('Paint page store and surface', () => {
  test('tracks show, painting, dimensions, realSize toggle, and saveToFolder actions', () => {
    const sent: PaintToHost[] = [];
    const store = createPaintStore((message) => sent.push(message));

    store.getState().receive({ type: 'settings', realSize: false });
    store.getState().receive({
      type: 'show',
      tab: 'p1',
      file: 'C:\\Downloads\\2026-01-12--19-57-52.png',
      unsaved: true,
    });
    store.getState().receive({
      type: 'painting',
      tab: 'p1',
      file: 'C:\\Downloads\\2026-01-12--19-57-52.png',
      unsaved: true,
      size: 478_525,
      version: 'capture:0:478525',
    });
    store.getState().keepDimensions('p1', { width: 1920, height: 1080 });

    assert.strictEqual(store.getState().unsaved, true);
    assert.deepStrictEqual(store.getState().tabs.get('p1')?.dimensions, {
      width: 1920,
      height: 1080,
    });

    store.getState().setRealSize(true);
    store.getState().saveToFolder();
    store.getState().refresh();
    assert.deepStrictEqual(sent, [
      { type: 'setRealSize', realSize: true },
      { type: 'saveToFolder', tab: 'p1' },
      { type: 'refresh', tab: 'p1' },
    ]);

    store.getState().receive({
      type: 'painting',
      tab: 'p1',
      file: 'C:\\Downloads\\2026-01-12--19-57-52.png',
      size: 480_000,
      version: 'saved:1:480000',
    });
    assert.strictEqual(store.getState().unsaved, false);
    assert.strictEqual(store.getState().tabs.get('p1')?.dimensions, undefined);

    store.getState().keepImageZoom('p1', { shown: 1 });
    const afterShown = store.getState().tabs;
    store.getState().keepImageZoom('p1', { shown: 1 });
    assert.strictEqual(store.getState().tabs, afterShown);
  });

  test('renders byte size, pixel dimensions, 1:1 toggle, zoom control, path menu button, and unsaved mark', () => {
    const shellStore = createShellStore(() => undefined, {
      textView: defaultSettings().text,
      scrolling: { wheelRows: 10, smooth: true, smoothSnap: true },
    });
    const paintStore = createPaintStore(() => undefined);
    paintStore.getState().receive({
      type: 'show',
      tab: 'p1',
      file: 'C:\\Downloads\\2026-01-12--19-57-52.png',
      unsaved: true,
    });
    paintStore.getState().receive({
      type: 'painting',
      tab: 'p1',
      file: 'C:\\Downloads\\2026-01-12--19-57-52.png',
      unsaved: true,
      size: 478_525,
      version: 'capture:0:478525',
    });
    paintStore.getState().keepDimensions('p1', { width: 1920, height: 1080 });
    paintStore.getState().keepImageZoom('p1', { shown: 0.28 });

    const snapshotStore = createPaintStore(
      () => undefined,
      paintStore.getState(),
    );

    const html = renderToStaticMarkup(
      <ShellStore value={shellStore}>
        <PaintStore value={snapshotStore}>
          <Surface />
        </PaintStore>
      </ShellStore>,
    );

    assert.match(html, /478,525/);
    assert.match(html, /1920 × 1080/);
    assert.match(html, /1:1/);
    assert.match(html, /28%/);
    assert.match(html, /2026-01-12--19-57-52\.png/);
    assert.match(html, /editor-mark unsaved/);
    assert.deepStrictEqual(
      Array.from(
        html.matchAll(/paint-tool-button[^>]*>([^<]+)</g),
        ([, name]) => name,
      ),
      [
        strings.paint.tools.select,
        strings.paint.tools.text,
        strings.paint.tools.pencil,
        strings.paint.tools.rectangle,
        strings.paint.tools.fill,
      ],
    );
  });
});
