import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import type { StoreApi } from 'zustand';
import { strings } from '../../../../../lib/shared/strings';
import { CommanderPopups } from '../../../../../tools/commander/page/popups';
import type { CommanderState } from '../../../../../tools/commander/page/state';
import {
  CommanderStore,
  createCommanderStore,
} from '../../../../../tools/commander/page/store';
import { renderIn } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';
import { listing, withFiles } from './storeFixtures';

function openTab(store: StoreApi<CommanderState>, tab: string, folder: string) {
  store.getState().receive({ type: 'show', tab });
  store.getState().receive({ ...withFiles(folder, 'a.txt', 'b.txt'), tab });
  store
    .getState()
    .receive({ ...listing(`${folder}/other`, tab), side: 'right' });
}

async function withPopups(
  run: (shown: {
    readonly dom: JSDOM;
    readonly store: StoreApi<CommanderState>;
    readonly dialog: (title: string) => HTMLElement | null;
    readonly inputIn: (title: string) => HTMLInputElement | null;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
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
    const root = createRoot(main);
    const store = createCommanderStore(noop);
    await act(async () => {
      renderIn(
        root,
        <CommanderStore value={store}>
          <CommanderPopups />
        </CommanderStore>,
      );
    });
    const dialog = (title: string) =>
      dom.window.document.querySelector<HTMLElement>(
        `[role="dialog"][aria-label="${title}"]`,
      );
    const inputIn = (title: string) =>
      dialog(title)?.querySelector<HTMLInputElement>(
        'input:not([type="checkbox"])',
      ) ?? null;
    await run({ dom, store, dialog, inputIn });
    await act(async () => root.unmount());
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Commander popups', () => {
  test('remounts tab-scoped popups with fresh DOM nodes and focus when switching directly between tabs with the same popup open', async () => {
    await withPopups(async ({ dom, store, dialog, inputIn }) => {
      const { commander } = strings;

      await act(async () => {
        openTab(store, '1', '/one');
        store.getState().askRename('left', 'a.txt');
        store.getState().askPack('left', ['a.txt']);
        store.getState().askMarkPattern('left', true, '*.txt');
        store.getState().askSearch('left');
        store.getState().receive({
          type: 'noAccess',
          tab: '1',
          side: 'left',
          folder: '/one',
          asAdministrator: false,
        });
      });

      const renameOne = inputIn(commander.renameTitle);
      const packOne = inputIn(commander.packTitle);
      const markOne = inputIn(commander.markTitle);
      const searchOne = inputIn(commander.searchTitle);
      const noAccessOne = dialog(commander.noAccessTitle);
      assert.ok(renameOne && packOne && markOne && searchOne && noAccessOne);

      await act(async () => {
        openTab(store, '2', '/two');
        store.getState().askRename('left', 'b.txt');
        store.getState().askPack('left', ['b.txt']);
        store.getState().askMarkPattern('left', true, '*.txt');
        store.getState().askSearch('left');
        store.getState().receive({
          type: 'noAccess',
          tab: '2',
          side: 'left',
          folder: '/two',
          asAdministrator: false,
        });
      });

      const renameTwo = inputIn(commander.renameTitle);
      const packTwo = inputIn(commander.packTitle);
      const markTwo = inputIn(commander.markTitle);
      const searchTwo = inputIn(commander.searchTitle);
      const noAccessTwo = dialog(commander.noAccessTitle);
      assert.ok(renameTwo && packTwo && markTwo && searchTwo && noAccessTwo);

      assert.notStrictEqual(renameTwo, renameOne);
      assert.notStrictEqual(packTwo, packOne);
      assert.notStrictEqual(markTwo, markOne);
      assert.notStrictEqual(searchTwo, searchOne);
      assert.notStrictEqual(noAccessTwo, noAccessOne);
      assert.strictEqual(renameTwo.value, 'b.txt');
      assert.strictEqual(
        renameTwo.value.slice(
          renameTwo.selectionStart ?? 0,
          renameTwo.selectionEnd ?? 0,
        ),
        'b',
      );
      assert.strictEqual(noAccessTwo.textContent?.includes('/two'), true);

      await act(async () => {
        store.getState().receive({ type: 'show', tab: '1' });
      });

      const renameBack = inputIn(commander.renameTitle);
      const packBack = inputIn(commander.packTitle);
      const markBack = inputIn(commander.markTitle);
      const searchBack = inputIn(commander.searchTitle);
      const noAccessBack = dialog(commander.noAccessTitle);
      assert.ok(
        renameBack && packBack && markBack && searchBack && noAccessBack,
      );
      assert.notStrictEqual(renameBack, renameTwo);
      assert.notStrictEqual(packBack, packTwo);
      assert.notStrictEqual(markBack, markTwo);
      assert.notStrictEqual(searchBack, searchTwo);
      assert.notStrictEqual(noAccessBack, noAccessTwo);
      assert.strictEqual(renameBack.value, 'a.txt');
      assert.strictEqual(noAccessBack.textContent?.includes('/one'), true);
      assert.ok(
        dom.window.document.activeElement instanceof dom.window.HTMLElement,
      );
    });
  });

  test('resets focus and selection when switching directly to another tab with PackPopup open', async () => {
    await withPopups(async ({ dom, store, inputIn }) => {
      const { commander } = strings;

      await act(async () => {
        openTab(store, '1', '/one');
        store.getState().askPack('left', ['a.txt']);
      });
      const packOne = inputIn(commander.packTitle);
      assert.ok(packOne);
      assert.strictEqual(dom.window.document.activeElement, packOne);

      await act(async () => {
        packOne.blur();
        openTab(store, '2', '/two');
        store.getState().askPack('left', ['b.txt']);
      });
      const packTwo = inputIn(commander.packTitle);
      assert.ok(packTwo);
      assert.notStrictEqual(packTwo, packOne);
      assert.strictEqual(dom.window.document.activeElement, packTwo);
      assert.strictEqual(
        packTwo.value.slice(
          packTwo.selectionStart ?? 0,
          packTwo.selectionEnd ?? 0,
        ),
        'b',
      );
    });
  });

  test('renders concurrent dialogs on the same tab without duplicate React key warnings', async () => {
    const errors: unknown[][] = [];
    const spy = vi
      .spyOn(console, 'error')
      .mockImplementation((...args: unknown[]) => {
        errors.push(args);
      });
    try {
      await withPopups(async ({ store, dialog }) => {
        const { commander } = strings;

        await act(async () => {
          openTab(store, '1', '/one');
          store.getState().askRename('left', 'a.txt');
          store.getState().receive({
            type: 'askPassword',
            ask: 1,
            name: 'secret.7z',
            wrong: false,
          });
          store.getState().askDelete('left', ['a.txt'], false);
          store.getState().askTransfer('left', ['b.txt'], false);
        });

        assert.ok(dialog(commander.renameTitle));
        assert.ok(dialog(commander.passwordTitle));
        assert.ok(dialog(commander.deleteTitle));
        assert.ok(dialog(commander.copyTitle));
        assert.deepStrictEqual(errors, []);
      });
    } finally {
      spy.mockRestore();
    }
  });
});
