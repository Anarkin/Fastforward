import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { strings } from '../../../../lib/shared/strings';
import { WindowControls } from '../../../../shell/page/windowControls';
import { renderIn } from '../../../helpers/componentFixtures';

async function withWindowControls(
  platform: string,
  maximized: boolean,
  check: (
    main: HTMLElement,
    dom: JSDOM,
    actions: string[],
  ) => Promise<void> | void,
) {
  const dom = new JSDOM('<!doctype html><main></main>');
  dom.window.document.documentElement.dataset.platform = platform;
  if (maximized) {
    dom.window.document.documentElement.setAttribute('data-maximized', '');
  }
  const actions: string[] = [];
  Reflect.set(dom.window, 'bridge', {
    platform,
    windowAction: (action: string) => actions.push(action),
  });
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    MutationObserver: dom.window.MutationObserver,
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
    try {
      await act(async () => renderIn(root, <WindowControls />));
      await check(main, dom, actions);
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Window controls', () => {
  test('renders custom minimize, maximize/restore, and close buttons on Windows and Linux and hides them on macOS', async () => {
    await withWindowControls('darwin', false, (main) => {
      assert.strictEqual(main.querySelector('.window-controls'), null);
    });

    for (const platform of ['win32', 'linux']) {
      await withWindowControls(platform, false, async (main, dom, actions) => {
        const buttons = [...main.querySelectorAll<HTMLButtonElement>('button')];
        assert.deepStrictEqual(
          buttons.map((button) => button.getAttribute('aria-label')),
          [strings.tabs.minimize, strings.tabs.maximize, strings.common.close],
        );

        await act(async () => {
          buttons.forEach((button) => button.click());
        });
        assert.deepStrictEqual(actions, ['minimize', 'maximize', 'close']);

        await act(async () => {
          dom.window.document.documentElement.setAttribute(
            'data-maximized',
            '',
          );
        });
        assert.strictEqual(
          buttons[1]?.getAttribute('aria-label'),
          strings.tabs.restore,
        );
      });
    }
  });
});
