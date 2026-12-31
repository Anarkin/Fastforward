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

    test('keeps a newly added input visible in a tall record instead of scrolling back to the record top', async () => {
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
                editorFilesSetting([{ extensions: ['.sh'], endOfLine: 'lf' }]),
              ],
              problems: [],
              changeable: true,
            });
          });
          const list = container.querySelector<HTMLElement>('.settings-list');
          const record =
            container.querySelector<HTMLElement>('.setting-record');
          assert.ok(list && record);
          let scrollTop = 300;
          Object.defineProperty(list, 'clientHeight', {
            value: 400,
            configurable: true,
          });
          Object.defineProperty(list, 'scrollTop', {
            get: () => scrollTop,
            set: (next: number) => {
              scrollTop = Math.max(0, next);
            },
            configurable: true,
          });
          Reflect.set(list, 'getBoundingClientRect', () => ({
            top: 0,
            bottom: 400,
            height: 400,
          }));
          Reflect.set(record, 'getBoundingClientRect', () => ({
            top: 100 - scrollTop,
            bottom: 900 - scrollTop,
            height: 800,
          }));

          const expand =
            record.querySelector<HTMLButtonElement>('.setting-expand');
          assert.ok(expand);
          await act(async () => {
            expand.click();
          });
          const addExt = record.querySelector<HTMLButtonElement>(
            '[data-focus-name="tools.editor.files[0].extensions.add"]',
          );
          assert.ok(addExt);
          const origProto: unknown = Reflect.get(
            dom.window.HTMLInputElement.prototype,
            'getBoundingClientRect',
          );
          Reflect.set(
            dom.window.HTMLInputElement.prototype,
            'getBoundingClientRect',
            function (this: HTMLInputElement) {
              if (
                this.getAttribute('data-focus-name') ===
                'tools.editor.files[0].extensions[1]'
              ) {
                return {
                  top: 720 - scrollTop,
                  bottom: 750 - scrollTop,
                  height: 30,
                };
              }
              return typeof origProto === 'function'
                ? Reflect.apply(origProto, this, [])
                : { top: 0, bottom: 0, height: 0 };
            },
          );
          try {
            await act(async () => {
              addExt.click();
            });
          } finally {
            Reflect.set(
              dom.window.HTMLInputElement.prototype,
              'getBoundingClientRect',
              origProto,
            );
          }
          assert.strictEqual(scrollTop, 350);
        } finally {
          await act(async () => root.unmount());
        }
      });
    });

    test('removing an unsaved blank placeholder or unsaved pending record updates the draft without committing to main or wiping sibling blanks', async () => {
      await withDom(async (_dom, container) => {
        const { createRoot } = await import('react-dom/client');
        const shell = createShellStore(noop, {
          textView: defaultSettings().text,
          scrolling: { wheelRows: 10, smooth: false, smoothSnap: false },
        });
        const posted: unknown[] = [];
        let emit: ((message: SettingsToWebview) => void) | undefined;
        const root = createRoot(container);
        try {
          await act(async () => {
            root.render(
              <ShellStore.Provider value={shell}>
                <SettingsTool
                  active
                  post={(message) => posted.push(message)}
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
                editorFilesSetting([{ extensions: ['.sh'], endOfLine: 'lf' }]),
                bookmarksSetting(['/a']),
              ],
              problems: [],
              changeable: true,
            });
          });
          posted.length = 0;

          const addFile = container.querySelector<HTMLButtonElement>(
            '[data-focus-name="tools.editor.files.add"]',
          );
          assert.ok(addFile);
          await act(async () => {
            addFile.click();
          });
          const addExt = container.querySelector<HTMLButtonElement>(
            '[data-focus-name="tools.editor.files[1].extensions.add"]',
          );
          assert.ok(addExt);
          await act(async () => {
            addExt.click();
          });
          const removeExt = container.querySelector<HTMLButtonElement>(
            '[data-setting="tools.editor.files"] .setting-record:nth-child(2) .setting-item button',
          );
          assert.ok(removeExt);
          await act(async () => {
            removeExt.click();
          });
          assert.deepStrictEqual(posted, []);

          const removeRecord = container.querySelector<HTMLButtonElement>(
            '[data-setting="tools.editor.files"] .setting-record:nth-child(2) > .setting-record-title > .nav-button',
          );
          assert.ok(removeRecord);
          await act(async () => {
            removeRecord.click();
          });
          assert.deepStrictEqual(posted, []);
          assert.strictEqual(
            container.querySelectorAll(
              '[data-setting="tools.editor.files"] .setting-record',
            ).length,
            1,
          );

          const addBookmark = container.querySelector<HTMLButtonElement>(
            '[data-focus-name="tools.commander.bookmarks.add"]',
          );
          assert.ok(addBookmark);
          await act(async () => {
            addBookmark.click();
          });
          await act(async () => {
            addBookmark.click();
          });
          const bookmarkItems = () =>
            container.querySelectorAll(
              '[data-setting="tools.commander.bookmarks"] .setting-item',
            );
          assert.strictEqual(bookmarkItems().length, 3);
          const removeThird = bookmarkItems()[2]?.querySelector('button');
          assert.ok(removeThird);
          await act(async () => {
            removeThird.click();
          });
          assert.strictEqual(bookmarkItems().length, 2);
          assert.deepStrictEqual(posted, []);
        } finally {
          await act(async () => root.unmount());
        }
      });
    });
  },
);
