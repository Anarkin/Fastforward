import * as assert from 'node:assert';
import { act } from 'react';
import { EditorState } from '@codemirror/state';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { usesMacKeys } from '../../../../../lib/shared/keymap';
import { terminalCells } from '../../../../../lib/page/cellTable';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import type { EditorToHost } from '../../../../../tools/editor/shared/protocol';
import { convertedTo } from '../../../../../tools/editor/page/endings';
import { sinceSavedField } from '../../../../../tools/editor/page/saving';
import { stateKeepDelay } from '../../../../../tools/editor/page/setup';
import { linesWrapped } from '../../../../../components/editing/page/surface';
import { colorsShown } from '../../../../../components/editing/page/colors';
import { blanksShown } from '../../../../../components/editing/page/text';
import {
  createEditorStore,
  EditorStore,
} from '../../../../../tools/editor/page/store';
import { useEditorView } from '../../../../../tools/editor/page/view';
import { EditorTool } from '../../../../../tools/editor/page/tool';
import { inTool } from '../../../../helpers/toolFixtures';
import { noop } from '../../../../helpers/fixtures';
import { mounted } from '../../../../helpers/mounted';

const scale = 'devicePixelRatio';

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function Harness({
  language,
  onView,
}: {
  readonly language?: string;
  readonly onView?: (view: ReturnType<typeof useEditorView>['view']) => void;
}) {
  const { host, view } = useEditorView(language, undefined);
  onView?.(view);
  return (
    <div className="editor">
      <div ref={host} />
    </div>
  );
}

const editingOf = (
  tab: string,
  version: number,
  readOnly = false,
  generation?: number,
) => ({
  type: 'editing' as const,
  tab,
  file: `/tmp/${tab}.txt`,
  version,
  ...(generation !== undefined && { generation }),
  encoding: 'utf-8' as const,
  ...(readOnly && { readOnly: true as const }),
  endingSources: [] as const,
  encodingSources: [] as const,
});

const textOf = (tab: string, text: string, version: number) => ({
  type: 'editedText' as const,
  tab,
  shown: {
    text,
    version,
    encoding: 'utf-8' as const,
    bom: false,
    ending: 'lf' as const,
    strayEndings: [] as const,
    keptBytes: [] as const,
  },
});

suite('The editor view lifecycle', () => {
  let savedScale: PropertyDescriptor | undefined;
  let savedObserver: PropertyDescriptor | undefined;
  let savedComputedStyle: PropertyDescriptor | undefined;

  beforeEach(async () => {
    savedScale = Object.getOwnPropertyDescriptor(globalThis, scale);
    savedObserver = Object.getOwnPropertyDescriptor(
      globalThis,
      'ResizeObserver',
    );
    savedComputedStyle = Object.getOwnPropertyDescriptor(
      globalThis,
      'getComputedStyle',
    );
    Object.defineProperty(globalThis, scale, {
      configurable: true,
      writable: true,
      value: 1,
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      configurable: true,
      writable: true,
      value: FakeResizeObserver,
    });
    Object.defineProperty(globalThis, 'getComputedStyle', {
      configurable: true,
      writable: true,
      value: (element: Element) =>
        element.ownerDocument.defaultView?.getComputedStyle(element) ?? {
          marginLeft: '0',
        },
    });
    await terminalCells();
  });

  afterEach(() => {
    for (const [name, descriptor] of [
      [scale, savedScale],
      ['ResizeObserver', savedObserver],
      ['getComputedStyle', savedComputedStyle],
    ] as const) {
      if (descriptor === undefined) {
        Reflect.deleteProperty(globalThis, name);
      } else {
        Object.defineProperty(globalThis, name, descriptor);
      }
    }
  });

  test('does not cache the empty placeholder or send editState when leaving a tab or toggling readOnly while editedText is still in flight', async () => {
    const sent: EditorToHost[] = [];
    const shell = createShellStore(noop);
    const editor = createEditorStore((message) => sent.push(message));
    editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
    editor.getState().receive(editingOf('1', 5));

    let currentView: ReturnType<typeof useEditorView>['view'] | undefined;

    await mounted(
      <ShellStore.Provider value={shell}>
        <EditorStore.Provider value={editor}>
          <Harness
            onView={(view) => {
              currentView = view;
            }}
          />
        </EditorStore.Provider>
      </ShellStore.Provider>,
      (main, window) => {
        assert.ok(
          sent.some(
            (message) => message.type === 'readEdited' && message.tab === '1',
          ),
        );
        assert.strictEqual(currentView?.current?.state.readOnly, true);
        act(() => {
          currentView?.current?.dispatch({
            changes: { from: 0, insert: 'typed-early' },
          });
        });
        assert.strictEqual(currentView?.current?.state.doc.toString(), '');
        assert.deepStrictEqual(
          sent.filter((message) => message.type === 'editText'),
          [],
        );
        const saveEvent = new window.KeyboardEvent('keydown', {
          key: 's',
          code: 'KeyS',
          ctrlKey: !usesMacKeys(),
          metaKey: usesMacKeys(),
          bubbles: true,
          cancelable: true,
        });
        act(() => {
          currentView?.current?.contentDOM.dispatchEvent(saveEvent);
        });
        assert.strictEqual(saveEvent.defaultPrevented, true);
        assert.deepStrictEqual(
          sent.filter((message) => message.type === 'saveText'),
          [],
        );
        const scroller = main.querySelector('.editor-scroller');
        assert.ok(scroller);
        act(() => {
          scroller.dispatchEvent(new window.Event('scroll'));
        });
        editor.getState().keepTabs();
        editor.getState().releaseTab('1');
        assert.strictEqual(editor.getState().keptEditor('1'), undefined);
        assert.deepStrictEqual(
          sent.filter((message) => message.type === 'editState'),
          [],
        );
        act(() => {
          editor.getState().receive(editingOf('1', 5, true));
        });
        assert.strictEqual(editor.getState().keptEditor('1'), undefined);
        assert.deepStrictEqual(
          sent.filter((message) => message.type === 'editState'),
          [],
        );

        act(() => {
          editor.getState().receive({
            type: 'show',
            tab: '2',
            file: '/tmp/2.txt',
          });
        });
        assert.strictEqual(editor.getState().keptEditor('1'), undefined);
        assert.deepStrictEqual(
          sent.filter((message) => message.type === 'editState'),
          [],
        );
      },
    );
  });

  test('preserves an older cached state and avoids overwriting main state when leaving before a newer version arrives, and caches once editedText has arrived', async () => {
    const sent: EditorToHost[] = [];
    const shell = createShellStore(noop);
    const editor = createEditorStore((message) => sent.push(message));
    const older = { state: EditorState.create({ doc: 'old' }), version: 4 };
    editor.getState().editorKeeper('1')(older);
    editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
    editor.getState().receive(editingOf('1', 5));

    let currentView: ReturnType<typeof useEditorView>['view'] | undefined;

    await mounted(
      <ShellStore.Provider value={shell}>
        <EditorStore.Provider value={editor}>
          <Harness
            onView={(view) => {
              currentView = view;
            }}
          />
        </EditorStore.Provider>
      </ShellStore.Provider>,
      () => {
        act(() => {
          editor.getState().receive({
            type: 'show',
            tab: '2',
            file: '/tmp/2.txt',
          });
        });
        assert.strictEqual(editor.getState().keptEditor('1'), older);
        assert.deepStrictEqual(
          sent.filter((message) => message.type === 'editState'),
          [],
        );

        act(() => {
          editor
            .getState()
            .receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
          editor.getState().receive(editingOf('1', 5));
        });
        act(() => {
          shell.setState((state) => ({
            textView: {
              ...state.textView,
              wordWrap: true,
              showWhitespace: true,
            },
          }));
        });
        act(() => {
          editor.getState().receive(textOf('1', 'real text', 5));
        });
        assert.strictEqual(currentView?.current?.state.readOnly, false);
        assert.strictEqual(
          currentView?.current?.state.facet(linesWrapped),
          true,
        );
        assert.strictEqual(
          currentView?.current?.state.facet(blanksShown),
          true,
        );
        act(() => {
          currentView?.current?.dispatch({
            changes: { from: 9, insert: '!' },
          });
        });
        assert.strictEqual(
          currentView?.current?.state.doc.toString(),
          'real text!',
        );
        assert.ok(
          sent.some(
            (message) => message.type === 'editText' && message.tab === '1',
          ),
        );
        act(() => {
          editor.getState().receive({
            type: 'show',
            tab: '2',
            file: '/tmp/2.txt',
          });
        });
        const cached = editor.getState().keptEditor('1');
        assert.strictEqual(cached?.version, 6);
        assert.strictEqual(cached?.state.doc.toString(), 'real text!');
        assert.ok(
          sent.some(
            (message) =>
              message.type === 'editState' &&
              message.tab === '1' &&
              message.version === 6,
          ),
        );
      },
    );
  });

  test('keeps post-conversion state and history effects under the incremented version without leaking a pending pre-conversion timer', async () => {
    vi.useFakeTimers();
    try {
      const sent: EditorToHost[] = [];
      const shell = createShellStore(noop);
      const editor = createEditorStore((message) => sent.push(message));
      editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
      editor.getState().receive(editingOf('1', 0));
      let currentView: ReturnType<typeof useEditorView>['view'] | undefined;

      await mounted(
        <ShellStore.Provider value={shell}>
          <EditorStore.Provider value={editor}>
            <Harness
              onView={(view) => {
                currentView = view;
              }}
            />
          </EditorStore.Provider>
        </ShellStore.Provider>,
        () => {
          act(() => {
            editor.getState().receive(textOf('1', 'a\nb', 0));
          });
          act(() => {
            currentView?.current?.dispatch({
              changes: { from: 0, insert: 'x' },
            });
          });
          act(() => {
            currentView?.current?.dispatch(convertedTo('crlf'));
          });
          assert.strictEqual(editor.getState().keptEditor('1')?.version, 2);

          act(() => {
            vi.advanceTimersByTime(stateKeepDelay);
          });
          const states = sent.filter(
            (
              message,
            ): message is Extract<
              EditorToHost,
              { readonly type: 'editState' }
            > => message.type === 'editState' && message.tab === '1',
          );
          assert.strictEqual(states.length, 1);
          assert.strictEqual(states[0].version, 2);
          const parsed: unknown = JSON.parse(states[0].state);
          assert.ok(typeof parsed === 'object' && parsed !== null);
          assert.deepStrictEqual(Reflect.get(parsed, 'historyEffects'), {
            done: [
              {
                at: 1,
                effects: [
                  {
                    type: 'setEndings',
                    ending: 'lf',
                    strayEndings: [],
                  },
                ],
              },
            ],
          });
        },
      );
    } finally {
      vi.useRealTimers();
    }
  });

  test('ignores editing messages for inactive tabs so a slow open cannot blank the active tab', () => {
    const editor = createEditorStore(noop);
    editor.getState().receive({ type: 'show', tab: '2', file: '/tmp/2.txt' });
    editor.getState().receive(editingOf('2', 0));
    assert.strictEqual(editor.getState().edited?.tab, '2');

    editor.getState().receive(editingOf('1', 0));
    assert.strictEqual(editor.getState().edited?.tab, '2');
  });

  test('does not reuse a cached editor state from an earlier reload generation even when versions match', async () => {
    const sent: EditorToHost[] = [];
    const shell = createShellStore(noop);
    const editor = createEditorStore((message) => sent.push(message));
    editor.getState().editorKeeper('1')({
      state: EditorState.create({ doc: 'before-reload' }),
      version: 1,
      generation: 0,
    });
    editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
    editor.getState().receive(editingOf('1', 1, false, 1));

    await mounted(
      <ShellStore.Provider value={shell}>
        <EditorStore.Provider value={editor}>
          <Harness />
        </EditorStore.Provider>
      </ShellStore.Provider>,
      () => {
        assert.ok(
          sent.some(
            (message) => message.type === 'readEdited' && message.tab === '1',
          ),
        );
      },
    );
  });

  test('clears sinceSavedField only when main confirms textSaved for the current version', async () => {
    const sent: EditorToHost[] = [];
    const shell = createShellStore(noop);
    const editor = createEditorStore((message) => sent.push(message));
    editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
    editor.getState().receive(editingOf('1', 0));
    let currentView: ReturnType<typeof useEditorView>['view'] | undefined;

    await mounted(
      <ShellStore.Provider value={shell}>
        <EditorStore.Provider value={editor}>
          <Harness
            onView={(view) => {
              currentView = view;
            }}
          />
        </EditorStore.Provider>
      </ShellStore.Provider>,
      (_main, window) => {
        act(() => {
          editor.getState().receive({
            type: 'editedText',
            tab: '1',
            shown: {
              ...textOf('1', 'one\ntwo', 0).shown,
              trimTrailingWhitespace: true,
              insertFinalNewline: true,
            },
          });
        });
        act(() => {
          currentView?.current?.dispatch({
            changes: { from: 0, insert: 'x' },
          });
        });
        assert.strictEqual(
          currentView?.current?.state.field(sinceSavedField).empty,
          false,
        );
        const saveEvent = new window.KeyboardEvent('keydown', {
          key: 's',
          code: 'KeyS',
          ctrlKey: !usesMacKeys(),
          metaKey: usesMacKeys(),
          bubbles: true,
          cancelable: true,
        });
        act(() => {
          currentView?.current?.contentDOM.dispatchEvent(saveEvent);
        });
        assert.ok(sent.some((message) => message.type === 'saveText'));
        assert.strictEqual(
          currentView?.current?.state.field(sinceSavedField).empty,
          false,
        );
        act(() => {
          editor
            .getState()
            .receive({ type: 'textSaved', tab: '1', version: 0 });
        });
        assert.strictEqual(
          currentView?.current?.state.field(sinceSavedField).empty,
          false,
        );
        act(() => {
          editor
            .getState()
            .receive({ type: 'textSaved', tab: '1', version: 1 });
        });
        assert.strictEqual(
          currentView?.current?.state.field(sinceSavedField).empty,
          true,
        );
      },
    );
  });

  test('flushes debounced editState synchronously on keepTabs (pagehide) and releaseTab before stateKeepDelay elapses', async () => {
    vi.useFakeTimers();
    try {
      const sent: EditorToHost[] = [];
      const shell = createShellStore(noop);
      const editor = createEditorStore((message) => sent.push(message));
      editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
      editor.getState().receive(editingOf('1', 0));
      let currentView: ReturnType<typeof useEditorView>['view'] | undefined;

      await mounted(
        <ShellStore.Provider value={shell}>
          <EditorStore.Provider value={editor}>
            <Harness
              onView={(view) => {
                currentView = view;
              }}
            />
          </EditorStore.Provider>
        </ShellStore.Provider>,
        () => {
          act(() => {
            editor.getState().receive(textOf('1', 'hello\nworld', 0));
          });
          act(() => {
            currentView?.current?.dispatch({
              changes: { from: 5, insert: '!' },
              selection: { anchor: 6 },
            });
          });
          assert.deepStrictEqual(
            sent.filter((message) => message.type === 'editState'),
            [],
          );

          editor.getState().keepTabs();
          const afterKeep = sent.filter(
            (message) => message.type === 'editState',
          );
          assert.strictEqual(afterKeep.length, 1);
          assert.strictEqual(afterKeep[0]?.version, 1);
          assert.ok(afterKeep[0]?.state.includes('"head":6'));

          vi.advanceTimersByTime(stateKeepDelay);
          assert.strictEqual(
            sent.filter((message) => message.type === 'editState').length,
            1,
          );

          act(() => {
            currentView?.current?.dispatch({
              changes: { from: 6, insert: '?' },
              selection: { anchor: 7 },
            });
          });
          editor.getState().releaseTab('1');
          const afterRelease = sent.filter(
            (message) => message.type === 'editState',
          );
          assert.strictEqual(afterRelease.length, 2);
          assert.strictEqual(afterRelease[1]?.version, 2);
          assert.ok(afterRelease[1]?.state.includes('"head":7'));
        },
      );
      assert.strictEqual(
        sent.filter((message) => message.type === 'editState').length,
        2,
      );
    } finally {
      vi.useRealTimers();
    }
  });

  test('clamps place.from on a shortening reload so the next edit does not throw RangeError, and enables syntax coloring for an explicit language override even when global highlightSyntax is off', async () => {
    const sent: EditorToHost[] = [];
    const shell = createShellStore(noop, {
      textView: {
        wordWrap: false,
        showWhitespace: false,
        highlightSyntax: false,
        highlightOccurrences: false,
      },
    });
    const editor = createEditorStore((message) => sent.push(message));
    editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.ts' });
    editor.getState().receive(editingOf('1', 0));

    let currentView: ReturnType<typeof useEditorView>['view'] | undefined;
    const savedRaf = Object.getOwnPropertyDescriptor(
      globalThis,
      'requestAnimationFrame',
    );
    const savedCancelRaf = Object.getOwnPropertyDescriptor(
      globalThis,
      'cancelAnimationFrame',
    );
    const savedWorker = Object.getOwnPropertyDescriptor(globalThis, 'Worker');
    const savedLocation = Object.getOwnPropertyDescriptor(
      globalThis,
      'location',
    );
    Object.defineProperty(globalThis, 'requestAnimationFrame', {
      configurable: true,
      writable: true,
      value: () => 1,
    });
    Object.defineProperty(globalThis, 'cancelAnimationFrame', {
      configurable: true,
      writable: true,
      value: noop,
    });
    Object.defineProperty(globalThis, 'location', {
      configurable: true,
      writable: true,
      value: { href: 'http://localhost/' },
    });
    Object.defineProperty(globalThis, 'Worker', {
      configurable: true,
      writable: true,
      value: class {
        postMessage() {}
        addEventListener() {}
        removeEventListener() {}
        terminate() {}
      },
    });
    try {
      await mounted(
        <ShellStore.Provider value={shell}>
          <EditorStore.Provider value={editor}>
            <Harness
              language="typescript"
              onView={(view) => {
                currentView = view;
              }}
            />
          </EditorStore.Provider>
        </ShellStore.Provider>,
        () => {
          act(() => {
            editor.getState().receive({
              ...textOf('1', 'a'.repeat(300), 0),
              state: JSON.stringify({
                selection: { ranges: [{ anchor: 250, head: 250 }], main: 0 },
                place: { from: 200, offset: 0 },
              }),
            });
          });
          assert.ok(currentView?.current !== undefined);
          assert.strictEqual(
            editor.getState().keptEditor('1')?.place?.from,
            200,
          );
          assert.strictEqual(
            typeof colorsShown(currentView.current).stamp,
            'string',
          );

          act(() => {
            editor.getState().receive({
              ...textOf('1', 'short', 1),
              reloaded: true,
            });
          });
          assert.strictEqual(editor.getState().keptEditor('1')?.place?.from, 5);
          act(() => {
            currentView?.current?.dispatch({
              changes: { from: 0, insert: '!' },
            });
          });
          assert.strictEqual(
            currentView.current.state.doc.toString(),
            '!short',
          );
          assert.strictEqual(
            sent.filter((message) => message.type === 'editText').length,
            1,
          );
        },
      );
    } finally {
      for (const [name, descriptor] of [
        ['requestAnimationFrame', savedRaf],
        ['cancelAnimationFrame', savedCancelRaf],
        ['Worker', savedWorker],
        ['location', savedLocation],
      ] as const) {
        if (descriptor === undefined) {
          Reflect.deleteProperty(globalThis, name);
        } else {
          Object.defineProperty(globalThis, name, descriptor);
        }
      }
    }
  });

  test('supports Escape, F3, and Shift+F3 shortcuts on errored editor tabs where EditorSurface is not mounted', () =>
    inTool('editor', EditorTool, async (tool) => {
      await tool.send({ type: 'show', tab: 'E', file: '/tmp/large.bin' });
      await tool.send({
        type: 'editing',
        tab: 'E',
        file: '/tmp/large.bin',
        error: 'too large',
      });
      await tool.settle();

      await tool.press('F3');
      await tool.press('F3', { shiftKey: true });
      await tool.press('Escape');

      assert.deepStrictEqual(tool.asked('viewEdited'), [
        { type: 'viewEdited', tab: 'E', at: 0 },
      ]);
      assert.deepStrictEqual(tool.asked('compareVersions'), [
        { type: 'compareVersions', tab: 'E' },
      ]);
      assert.deepStrictEqual(tool.kept, [{ type: 'closeTab', tab: 'E' }]);
    }));
});
