import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import type { ToolViews } from '../../../../../shell/page/toolViews';
import { SettingsTool } from '../../../../../tools/settings/page/tool';
import type {
  Setting,
  SettingsToWebview,
} from '../../../../../tools/settings/shared/protocol';
import { defaultSettings, noop } from '../../../../helpers/fixtures';

const editorFilesSetting = (
  value: readonly {
    readonly extensions: readonly string[];
    readonly endOfLine: string;
  }[],
): Setting => ({
  path: 'tools.editor.files',
  shape: {
    kind: 'list',
    item: {
      kind: 'record',
      fields: {
        extensions: { kind: 'list', item: { kind: 'text' } },
        endOfLine: { kind: 'choice', choices: ['lf', 'crlf', 'cr'] },
      },
      optional: [],
    },
  },
  value,
  usual: [],
});

const bookmarksSetting = (value: readonly string[] = []): Setting => ({
  path: 'tools.commander.bookmarks',
  shape: { kind: 'list', item: { kind: 'text' } },
  value,
  usual: [],
});

const fileColorsSetting = (): Setting => ({
  path: 'tools.commander.fileColors',
  shape: {
    kind: 'list',
    item: {
      kind: 'record',
      fields: {
        extensions: {
          kind: 'either',
          choices: ['folders'],
          otherwise: { kind: 'list', item: { kind: 'text' } },
        },
        color: { kind: 'color' },
      },
      optional: [],
    },
  },
  value: [],
  usual: [],
});

const widthSetting = (value = 2): Setting => ({
  path: 'cursor.width',
  shape: { kind: 'number', min: 1, max: 16 },
  value,
  usual: 2,
});

async function withDom(
  run: (dom: JSDOM, container: HTMLElement) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><div id="root"></div>');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    HTMLButtonElement: dom.window.HTMLButtonElement,
    Node: dom.window.Node,
    Element: dom.window.Element,
    MutationObserver: dom.window.MutationObserver,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const container = dom.window.document.getElementById('root');
    assert.ok(container);
    await run(dom, container);
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite(
  'Settings list view focus, adding wide records, and reveal restore cancellation',
  () => {
    test('deep-linking a changed wide-list setting focuses its editor instead of the Reset button, and clicking Add on tools.editor.files focuses the new record extensions Add button', async () => {
      await withDom(async (dom, container) => {
        const { createRoot } = await import('react-dom/client');
        const shell = createShellStore(noop, {
          textView: defaultSettings().text,
          scrolling: { wheelRows: 10, smooth: false, smoothSnap: false },
        });
        let emit: ((message: SettingsToWebview) => void) | undefined;
        const root = createRoot(container);
        try {
          await act(async () => {
            root.render(
              <ShellStore.Provider value={shell}>
                <SettingsTool
                  active
                  post={noop}
                  listen={(handler) => {
                    emit = handler;
                    return noop;
                  }}
                />
              </ShellStore.Provider>,
            );
          });
          assert.ok(emit);
          const send = emit;
          await act(async () => {
            send({ type: 'show', tab: '1' });
            send({
              type: 'listed',
              settings: [
                widthSetting(2),
                editorFilesSetting([{ extensions: ['.sh'], endOfLine: 'lf' }]),
                fileColorsSetting(),
              ],
              problems: [],
              changeable: true,
            });
            send({ type: 'reveal', path: 'tools.editor.files' });
          });

          const active = dom.window.document.activeElement;
          assert.ok(active instanceof dom.window.HTMLElement);
          assert.strictEqual(active.closest('.setting-reset') === null, true);
          assert.strictEqual(active.closest('.setting-wide') !== null, true);

          const addWide = container.querySelector<HTMLButtonElement>(
            '[data-setting="tools.editor.files"] .setting-wide > .setting-records > .setting-add',
          );
          assert.ok(addWide);
          await act(async () => {
            addWide.click();
          });
          const focusedAfterAdd = dom.window.document.activeElement;
          assert.ok(focusedAfterAdd instanceof dom.window.HTMLButtonElement);
          assert.strictEqual(
            focusedAfterAdd.getAttribute('data-focus-name'),
            'tools.editor.files[1].extensions.add',
          );

          const addColor = container.querySelector<HTMLButtonElement>(
            '[data-setting="tools.commander.fileColors"] .setting-wide > .setting-records > .setting-add',
          );
          assert.ok(addColor);
          await act(async () => {
            addColor.click();
          });
          const focusNames = [
            ...container.querySelectorAll<HTMLElement>('[data-focus-name]'),
          ].map((el) => el.getAttribute('data-focus-name'));
          assert.strictEqual(new Set(focusNames).size, focusNames.length);

          const widthInput = container.querySelector<HTMLInputElement>(
            '[data-focus-name="cursor.width"]',
          );
          assert.ok(widthInput);
          await act(async () => {
            send({ type: 'reveal', path: 'tools.commander.bookmarks' });
          });
          await act(async () => {
            widthInput.focus();
          });
          await act(async () => {
            send({
              type: 'listed',
              settings: [
                widthSetting(2),
                editorFilesSetting([{ extensions: ['.sh'], endOfLine: 'lf' }]),
                fileColorsSetting(),
                bookmarksSetting(['/a']),
              ],
              problems: [],
              changeable: true,
            });
          });
          assert.strictEqual(
            dom.window.document.activeElement === widthInput,
            true,
          );
        } finally {
          await act(async () => root.unmount());
        }
      });
    });

    test('cancels pending scroll and focus restore when reveal arrives on the active tab', async () => {
      await withDom(async (dom, container) => {
        const { createRoot } = await import('react-dom/client');
        const kept = new Map<string, string>([
          [
            '1',
            JSON.stringify({
              query: '',
              options: { caseSensitive: false, wholeWord: false, regex: false },
              changedOnly: false,
              expanded: [],
              drafts: {},
              scroll: 250,
              focus: { name: 'tools.commander.bookmarks.add' },
            }),
          ],
        ]);
        const views: ToolViews = {
          of: (tab) => kept.get(tab),
          keep: (tab, view) => kept.set(tab, view),
          onRelease: () => noop,
        };
        const shell = createShellStore(noop, {
          textView: defaultSettings().text,
          scrolling: { wheelRows: 10, smooth: false, smoothSnap: false },
        });
        let emit: ((message: SettingsToWebview) => void) | undefined;
        const root = createRoot(container);
        try {
          await act(async () => {
            root.render(
              <ShellStore.Provider value={shell}>
                <SettingsTool
                  active
                  post={noop}
                  listen={(handler) => {
                    emit = handler;
                    return noop;
                  }}
                  views={views}
                />
              </ShellStore.Provider>,
            );
          });
          assert.ok(emit);
          const send = emit;
          await act(async () => {
            send({ type: 'show', tab: '1' });
          });
          const list = container.querySelector<HTMLElement>('.settings-list');
          assert.ok(list);
          let scrollTop = 0;
          let maxScroll = 0;
          Object.defineProperty(list, 'scrollTop', {
            get: () => scrollTop,
            set: (next: number) => {
              scrollTop = Math.min(Math.max(0, next), maxScroll);
            },
            configurable: true,
          });

          await act(async () => {
            send({
              type: 'listed',
              settings: [
                widthSetting(2),
                {
                  path: 'fonts.size',
                  shape: { kind: 'text' },
                  value: '13px',
                  usual: '13px',
                },
              ],
              problems: [],
              changeable: true,
            });
          });

          await act(async () => {
            send({ type: 'reveal', path: 'fonts.size' });
          });
          maxScroll = 500;
          await act(async () => {
            send({
              type: 'listed',
              settings: [
                widthSetting(2),
                {
                  path: 'fonts.size',
                  shape: { kind: 'text' },
                  value: '13px',
                  usual: '13px',
                },
                bookmarksSetting([]),
              ],
              problems: [],
              changeable: true,
            });
          });

          const active = dom.window.document.activeElement;
          assert.ok(active instanceof dom.window.HTMLElement);
          assert.strictEqual(
            active.getAttribute('data-focus-name'),
            'fonts.size',
          );
          assert.strictEqual(scrollTop, 0);
        } finally {
          await act(async () => root.unmount());
        }
      });
    });
  },
);
