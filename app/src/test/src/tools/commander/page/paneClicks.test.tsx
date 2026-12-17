import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, useLayoutEffect } from 'react';
import { suite, test, vi } from 'vitest';
import { setKeyPlatform, usesMacKeys } from '../../../../../lib/shared/keymap';
import { Pane } from '../../../../../tools/commander/page/pane';
import { PanePointer } from '../../../../../tools/commander/page/panePointer';
import { LineSight } from '../../../../../tools/commander/page/lineSight';
import {
  CommanderStore,
  createCommanderStore,
} from '../../../../../tools/commander/page/store';
import type { PaneView } from '../../../../../tools/commander/page/paneView';
import type { Layout } from '../../../../../tools/commander/page/layouts';
import { renderIn } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';
import {
  boxOf,
  inSide,
  onBox,
  pastBox,
  rowNamed,
  tileNamed,
} from './paneFixtures';

vi.mock('../../../../../lib/page/virtualRows', async (importOriginal) =>
  (await import('./listMock')).withListMock(importOriginal),
);

const inPane = (
  run: Parameters<typeof inSide>[1],
  layout?: Layout,
  shownPane?: PaneView,
) =>
  inSide(
    <Pane
      side="left"
      driveTrigger={null}
      bookmarkTrigger={{ current: null }}
      resizer={null}
    />,
    run,
    layout,
    shownPane,
  );

suite('Commander clicks on a side', () => {
  test('opens what is double clicked, a double click right after another at the same spot too, as Chromium counts those clicks on from 3 and sends no dblclick', async () => {
    await inPane(async ({ main, click, posted }) => {
      click(rowNamed(main, 'docs'), 1);
      click(rowNamed(main, 'docs'), 2);
      click(rowNamed(main, 'notes'), 3);
      click(rowNamed(main, 'notes'), 3);

      assert.deepStrictEqual(
        posted.flatMap((message) =>
          message.type === 'open' ? [message.name] : [],
        ),
        ['docs', 'notes.txt'],
      );
    });
  });
  test('selects the item pressed on the press itself, found by where it falls on the list with no move of the pointer before it, as a tap has none, in the update that makes its side the active one, so a side clicked never shows for a frame the item it had selected before, and leaves the selection to the click on a press that marks or on the box of the item', async () => {
    await inPane(async ({ main, point, selected }) => {
      point(rowNamed(main, 'docs'), 'pointerdown');
      assert.strictEqual(selected(), 'docs');
      point(rowNamed(main, 'app'), 'pointerdown', { shiftKey: true });
      assert.strictEqual(selected(), 'docs');
      point(rowNamed(main, 'app'), 'pointerdown', onBox);
      assert.strictEqual(selected(), 'docs');
    });
    await inPane(async ({ main, point, selected }) => {
      point(tileNamed(main, 'docs'), 'pointerdown');
      assert.strictEqual(selected(), 'docs');
      point(boxOf(tileNamed(main, 'app')), 'pointerdown');
      assert.strictEqual(selected(), 'docs');
    }, 'thumbnails');
  });

  test('marks a folder or a file on a click on its box and unmarks it on the next, a double click on it only toggling it, leaving the selection where it was and opening nothing, the box no element of the row but the place before its icon, so a row drawn has one box fewer to lay out; a click right after the box, or where the box of the parent folder would be, which has none, selects the row as any click on it', async () => {
    await inPane(async ({ main, click, posted, selected, marked }) => {
      const up = rowNamed(main, '..');
      assert.deepStrictEqual(
        [
          main.querySelector('.commander-row'),
          main.querySelector('.commander-check'),
        ],
        [null, null],
      );

      click(rowNamed(main, 'docs'), 1, onBox);
      click(rowNamed(main, 'app'), 1, onBox);
      assert.deepStrictEqual(marked().toSorted(), ['app', 'docs']);
      assert.strictEqual(selected(), 'notes.txt');

      click(rowNamed(main, 'docs'), 2, onBox);
      assert.deepStrictEqual(marked(), ['app']);
      assert.strictEqual(selected(), 'notes.txt');
      assert.deepStrictEqual(
        posted.filter((message) => message.type === 'open'),
        [],
      );

      click(rowNamed(main, 'docs'), 1, pastBox);
      assert.deepStrictEqual(marked(), ['app']);
      assert.strictEqual(selected(), 'docs');

      click(up, 1, onBox);
      assert.deepStrictEqual(marked(), ['app']);
      assert.strictEqual(selected(), '..');
    });
  });

  test('marks a thumbnail on a click on its box and unmarks it on the next, leaving the selection where it was, the parent folder having no box', async () => {
    await inPane(async ({ main, click, selected, marked }) => {
      assert.ok(tileNamed(main, '..'));
      assert.strictEqual(boxOf(tileNamed(main, '..')), null);

      click(boxOf(tileNamed(main, 'docs')), 1);
      assert.deepStrictEqual(marked(), ['docs']);
      assert.strictEqual(selected(), 'notes.txt');

      click(boxOf(tileNamed(main, 'docs')), 1);
      assert.deepStrictEqual(marked(), []);
    }, 'thumbnails');
  });

  test('does not pair modifier mark clicks with each other or with plain clicks to open an item', async () => {
    await inPane(async ({ main, click, posted, marked }) => {
      click(rowNamed(main, 'docs'), 1, { ctrlKey: true });
      click(rowNamed(main, 'docs'), 2, { ctrlKey: true });
      assert.deepStrictEqual(marked(), []);

      click(rowNamed(main, 'docs'), 1);
      click(rowNamed(main, 'docs'), 2, { ctrlKey: true });
      assert.deepStrictEqual(marked(), ['docs']);

      click(rowNamed(main, 'docs'), 1, { ctrlKey: true });
      click(rowNamed(main, 'docs'), 2);
      assert.deepStrictEqual(marked(), []);

      click(rowNamed(main, 'docs'), 1);
      click(rowNamed(main, 'docs'), 2, { shiftKey: true });

      assert.deepStrictEqual(
        posted.filter((message) => message.type === 'open'),
        [],
      );
    });
  });

  test('does not pair clicks separated by a checkbox click on the same item', async () => {
    await inPane(async ({ main, click, posted, marked }) => {
      click(rowNamed(main, 'docs'), 1);
      click(rowNamed(main, 'docs'), 2, onBox);
      click(rowNamed(main, 'docs'), 3);

      assert.deepStrictEqual(marked(), ['docs']);
      assert.deepStrictEqual(
        posted.filter((message) => message.type === 'open'),
        [],
      );
    });
  });

  test('does not pair macOS Cmd mark clicks with each other or with plain clicks', async () => {
    const wasMac = usesMacKeys();
    setKeyPlatform('darwin');
    try {
      await inPane(async ({ main, click, posted, marked }) => {
        click(rowNamed(main, 'docs'), 1, { metaKey: true });
        click(rowNamed(main, 'docs'), 2, { metaKey: true });
        assert.deepStrictEqual(marked(), []);

        click(rowNamed(main, 'docs'), 1);
        click(rowNamed(main, 'docs'), 2, { metaKey: true });
        assert.deepStrictEqual(marked(), ['docs']);

        click(rowNamed(main, 'docs'), 1, { metaKey: true });
        click(rowNamed(main, 'docs'), 2);
        assert.deepStrictEqual(marked(), []);

        assert.deepStrictEqual(
          posted.filter((message) => message.type === 'open'),
          [],
        );
      });
    } finally {
      setKeyPlatform(wasMac ? 'darwin' : 'linux');
    }
  });

  test('clears LineSight pointed state synchronously in layout cleanup before a remounted sibling draws its first frame', async () => {
    const dom = new JSDOM('<!doctype html><main><div id="list"></div></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      const listEl = dom.window.document.querySelector<HTMLElement>('#list');
      assert.ok(main && listEl);
      const list = { current: listEl };
      const sight = new LineSight();
      const store = createCommanderStore(noop);
      const root = createRoot(main);
      const seenOnMount: Record<string, number | undefined> = {};
      const drawnAfterHover: string[] = [];

      function CanvasObserver({ label }: { label: string }) {
        useLayoutEffect(() => {
          const draw = () => {
            drawnAfterHover.push(`${label}:${sight.pointed?.index ?? 'none'}`);
          };
          sight.drawWith(draw);
          seenOnMount[label] = sight.pointed?.index;
          return () => sight.stopDrawing(draw);
        }, [label]);
        return null;
      }

      const renderVersion = (version: string) => (
        <CommanderStore value={store}>
          <div key={version}>
            <CanvasObserver label={version} />
            <PanePointer
              list={list}
              locate={() => ({
                index: 1,
                overCheck: false,
                left: 0,
                top: 20,
                width: 100,
                height: 20,
              })}
              sight={sight}
              itemOf={() => undefined}
              marksRepositories={false}
            />
          </div>
        </CommanderStore>
      );

      await act(async () => {
        renderIn(root, renderVersion('first'));
      });
      act(() => {
        listEl.dispatchEvent(
          new dom.window.MouseEvent('pointermove', {
            bubbles: true,
            clientX: 10,
            clientY: 25,
          }),
        );
      });
      assert.strictEqual(sight.pointed?.index, 1);
      drawnAfterHover.length = 0;

      await act(async () => {
        renderIn(root, renderVersion('second'));
      });
      assert.strictEqual(sight.pointed, undefined);
      assert.strictEqual(seenOnMount.second, undefined);
      assert.deepStrictEqual(drawnAfterHover, []);

      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
