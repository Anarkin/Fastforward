import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { ChangedPrompt } from '../../../../../tools/canvas/page/changedPrompt';
import { askingChangedShown } from '../../../../../tools/canvas/page/state';
import {
  CanvasStore,
  createCanvasStore,
} from '../../../../../tools/canvas/page/store';
import type { CanvasToHost } from '../../../../../tools/canvas/shared/protocol';

async function withChangedPrompt(
  run: (context: {
    readonly store: ReturnType<typeof createCanvasStore>;
    readonly posted: CanvasToHost[];
    readonly main: HTMLElement;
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
    const posted: CanvasToHost[] = [];
    const store = createCanvasStore((message) => posted.push(message));
    const root = createRoot(main);
    await act(async () => {
      root.render(
        <CanvasStore value={store}>
          <ChangedPrompt />
        </CanvasStore>,
      );
      await Promise.resolve();
    });
    try {
      await run({ store, posted, main });
    } finally {
      await act(async () => {
        root.unmount();
        await Promise.resolve();
      });
    }
  } finally {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        Reflect.deleteProperty(globalThis, name);
      } else {
        Reflect.set(globalThis, name, value);
      }
    }
    dom.window.close();
  }
}

function buttonByText(main: HTMLElement, label: string): HTMLButtonElement {
  const found = [...main.querySelectorAll('button')].find(
    (button) => button.textContent?.trim() === label,
  );
  assert.ok(found, `expected button "${label}"`);
  return found;
}

suite('Canvas ChangedPrompt and changed-on-disk store state', () => {
  test('renders ConfirmPopup on askChangedOnDisk and wires Save over, Read again, and Cancel', async () => {
    await withChangedPrompt(async ({ store, posted, main }) => {
      assert.strictEqual(main.textContent, '');

      await act(async () => {
        store.getState().receive({
          type: 'show',
          tab: '7',
          file: '/boards/plan.canvas',
        });
        await Promise.resolve();
      });
      assert.strictEqual(main.textContent, '');

      await act(async () => {
        store.getState().receive({ type: 'askChangedOnDisk', tab: '7' });
        await Promise.resolve();
      });
      assert.ok(main.textContent?.includes(strings.editor.changedTitle));
      assert.ok(main.textContent?.includes('/boards/plan.canvas'));

      await act(async () => {
        buttonByText(main, strings.editor.saveOver).click();
        await Promise.resolve();
      });
      assert.strictEqual(main.textContent, '');
      assert.deepStrictEqual(posted, [
        { type: 'save', tab: '7', overwriteChanged: true },
      ]);

      await act(async () => {
        store.getState().receive({ type: 'askChangedOnDisk', tab: '7' });
        await Promise.resolve();
      });
      await act(async () => {
        buttonByText(main, strings.editor.readAgain).click();
        await Promise.resolve();
      });
      assert.strictEqual(main.textContent, '');
      assert.deepStrictEqual(posted.at(-1), { type: 'reload', tab: '7' });

      const countBeforeCancel = posted.length;
      await act(async () => {
        store.getState().receive({ type: 'askChangedOnDisk', tab: '7' });
        await Promise.resolve();
      });
      await act(async () => {
        buttonByText(main, strings.confirm.cancel).click();
        await Promise.resolve();
      });
      assert.strictEqual(main.textContent, '');
      assert.strictEqual(posted.length, countBeforeCancel);
    });
  });

  test('isolates askingChanged per tab and clears it on saved, reloaded, error, and closed messages', () => {
    const store = createCanvasStore(() => undefined);
    store.getState().receive({
      type: 'show',
      tab: '7',
      file: '/boards/a.canvas',
    });
    store.getState().receive({ type: 'askChangedOnDisk', tab: '7' });
    assert.strictEqual(askingChangedShown(store.getState()), true);

    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/a.canvas',
      board: { nodes: [], edges: [] },
      changed: true,
    });
    assert.strictEqual(askingChangedShown(store.getState()), true);

    store.getState().receive({
      type: 'show',
      tab: '8',
      file: '/boards/b.canvas',
    });
    assert.strictEqual(askingChangedShown(store.getState()), false);

    store.getState().receive({
      type: 'show',
      tab: '7',
      file: '/boards/a.canvas',
    });
    assert.strictEqual(askingChangedShown(store.getState()), true);

    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/a.canvas',
      board: { nodes: [], edges: [] },
    });
    assert.strictEqual(askingChangedShown(store.getState()), false);

    store.getState().receive({ type: 'askChangedOnDisk', tab: '7' });
    store.getState().receive({
      type: 'board',
      tab: '7',
      file: '/boards/a.canvas',
      error: ['broken'],
    });
    assert.strictEqual(askingChangedShown(store.getState()), false);

    store.getState().receive({ type: 'askChangedOnDisk', tab: '7' });
    store.getState().receive({ type: 'closed', tab: '7' });
    assert.strictEqual(store.getState().tabs.has('7'), false);
  });
});
