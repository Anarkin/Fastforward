import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { TerminalTool } from '../../../../../tools/terminal/page/tool';
import { noop } from '../../../../helpers/fixtures';
import type { TerminalToWebview } from '../../../../../tools/terminal/shared/protocol';
import { renderIn, tabsStore } from '../../../../helpers/componentFixtures';
import { ShellStore } from '../../../../../shell/page/store';
import { pageViews } from '../../../../../shell/page/toolViews';
import { allWithClass, rendered, withClass } from '../../../../helpers/markup';

const built = vi.hoisted((): string[] => []);
const xtermLoads = vi.hoisted(() => ({ count: 0 }));
const terminalHooks = vi.hoisted(() => ({
  onFind: undefined as ((selected: string) => void) | undefined,
}));

vi.mock('../../../../../tools/terminal/page/view', () => ({
  loadXterm: () => {
    xtermLoads.count += 1;
    return Promise.resolve({});
  },
  TerminalView: class {
    constructor(
      _xterm: unknown,
      _element: unknown,
      options: { tab: string; onFind?: (selected: string) => void },
    ) {
      built.push(options.tab);
      terminalHooks.onFind = options.onFind;
    }

    receive(): void {}

    find(): void {}

    dispose(): void {}
  },
}));

const settings: TerminalToWebview = {
  type: 'settings',
  scrollback: 1000,
  minimumContrastRatio: 4.5,
  windowsPty: undefined,
};

async function withTerminal(
  run: (
    show: (active: boolean, ...messages: TerminalToWebview[]) => void,
    main: HTMLElement,
  ) => Promise<void>,
  shell = tabsStore([], undefined),
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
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
    assert.ok(main);
    const root = createRoot(main);
    const listeners = new Set<(message: TerminalToWebview) => void>();
    const listen = (handler: (message: TerminalToWebview) => void) => {
      listeners.add(handler);
      return () => {
        listeners.delete(handler);
      };
    };
    const show = (active: boolean, ...messages: TerminalToWebview[]) => {
      renderIn(
        root,
        <ShellStore value={shell}>
          <TerminalTool active={active} post={noop} listen={listen} />
        </ShellStore>,
      );
      for (const message of messages) {
        for (const listener of listeners) {
          listener(message);
        }
      }
    };
    try {
      await run(show, main);
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Terminal page', () => {
  test('shows the screen in a column without a frame or a row of the path of its folder, a bar below it as every tool has, so the output takes all the room the tab has', () => {
    const column = withClass(
      rendered(<TerminalTool active post={noop} listen={() => noop} />),
      'column',
      'terminal',
    );
    assert.deepStrictEqual(
      column.children.map((child) => child.classes),
      [['column-body', 'terminal-panel', 'search-area'], ['column-title']],
    );
    assert.strictEqual(
      allWithClass(withClass(column, 'column-body'), 'terminal-screen').length,
      1,
    );
  });

  test('shows the tab the main process shows though the show comes before the page has done going to another tool and back, as when a tab of another tool is closed right after it opens', async () => {
    built.length = 0;
    await withTerminal(async (show) => {
      await act(async () => show(true));
      await act(async () => show(true, settings, { type: 'show', tab: '1' }));
      assert.deepStrictEqual(built, ['1']);
      await act(async () => {
        show(false, { type: 'hide' });
        show(false, { type: 'show', tab: '1' });
      });
      await act(async () => show(true));
      assert.deepStrictEqual(built, ['1', '1']);
    });
  });

  test('starts loading xterm as soon as a show message arrives before waiting for the active effect', async () => {
    xtermLoads.count = 0;
    await withTerminal(async (show) => {
      await act(async () => show(false));
      assert.strictEqual(xtermLoads.count, 0);
      await act(async () => show(false, { type: 'show', tab: '1' }));
      assert.strictEqual(xtermLoads.count, 1);
    });
  });

  test('shows no terminal on coming back until the main process says which tab to show', async () => {
    built.length = 0;
    await withTerminal(async (show) => {
      await act(async () => show(true));
      await act(async () => show(true, settings, { type: 'show', tab: '1' }));
      await act(async () => show(false, { type: 'hide' }));
      await act(async () => show(true));
      assert.deepStrictEqual(built, ['1']);
      await act(async () => show(true, { type: 'show', tab: '2' }));
      assert.deepStrictEqual(built, ['1', '2']);
    });
  });

  test('focuses Find only on explicit open on the same tab when no modal dialog holds focus', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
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
      assert.ok(main);
      const outside = dom.window.document.createElement('button');
      dom.window.document.body.append(outside);
      outside.focus();
      assert.strictEqual(dom.window.document.activeElement, outside);

      const { views, handed } = pageViews(noop);
      handed(
        '1',
        JSON.stringify({
          find: {
            query: 'needle',
            options: { caseSensitive: false, wholeWord: false, regex: false },
          },
        }),
      );
      const listeners = new Set<(message: TerminalToWebview) => void>();
      const listen = (handler: (message: TerminalToWebview) => void) => {
        listeners.add(handler);
        return () => {
          listeners.delete(handler);
        };
      };
      const send = (...messages: TerminalToWebview[]) => {
        for (const message of messages) {
          for (const listener of listeners) {
            listener(message);
          }
        }
      };
      const root = createRoot(main);
      terminalHooks.onFind = undefined;
      await act(async () => {
        renderIn(
          root,
          <ShellStore value={tabsStore([], undefined)}>
            <TerminalTool
              active={true}
              post={noop}
              listen={listen}
              views={views}
            />
          </ShellStore>,
        );
      });
      await act(async () => {
        send(settings, { type: 'show', tab: '1' });
      });
      const input = main.querySelector('input');
      assert.ok(input !== null);
      assert.strictEqual(dom.window.document.activeElement, outside);

      await act(async () => {
        terminalHooks.onFind?.('');
      });
      assert.strictEqual(dom.window.document.activeElement, input);

      outside.focus();
      await act(async () => {
        send({ type: 'show', tab: '2' });
      });
      await act(async () => {
        send({ type: 'show', tab: '1' });
      });
      assert.strictEqual(dom.window.document.activeElement, outside);

      const dialog = dom.window.document.createElement('div');
      dialog.setAttribute('role', 'dialog');
      dialog.setAttribute('aria-modal', 'true');
      const dialogButton = dom.window.document.createElement('button');
      dialog.append(dialogButton);
      dom.window.document.body.append(dialog);
      dialogButton.focus();
      await act(async () => {
        terminalHooks.onFind?.('');
      });
      assert.strictEqual(dom.window.document.activeElement, dialogButton);

      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
