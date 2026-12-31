import * as assert from 'node:assert';
import { act } from 'react';
import { undo } from '@codemirror/commands';
import { ChangeSet, EditorSelection } from '@codemirror/state';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { usesMacKeys } from '../../../../../lib/shared/keymap';
import { terminalCells } from '../../../../../lib/page/cellTable';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import type { EditorToHost } from '../../../../../tools/editor/shared/protocol';
import { sinceSavedField } from '../../../../../tools/editor/page/saving';
import {
  createEditorStore,
  EditorStore,
} from '../../../../../tools/editor/page/store';
import { useEditorView } from '../../../../../tools/editor/page/view';
import { noop } from '../../../../helpers/fixtures';
import { mounted } from '../../../../helpers/mounted';

const scale = 'devicePixelRatio';

class FakeResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

function Harness({
  onView,
}: {
  readonly onView?: (view: ReturnType<typeof useEditorView>['view']) => void;
}) {
  const { host, view } = useEditorView(undefined, undefined);
  onView?.(view);
  return (
    <div className="editor">
      <div ref={host} />
    </div>
  );
}

suite('Editor view post-save fixes', () => {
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

  test('does not mutate buffer before main confirms save, applies textSaved fixes while keeping undo history and multi-cursors, and safely ignores mismatched concurrent textSaved fixes', async () => {
    const sent: EditorToHost[] = [];
    const shell = createShellStore(noop);
    const editor = createEditorStore((message) => sent.push(message));
    editor.getState().receive({ type: 'show', tab: '1', file: '/tmp/1.txt' });
    editor.getState().receive({
      type: 'editing',
      tab: '1',
      file: '/tmp/1.txt',
      version: 0,
      encoding: 'utf-8',
      endingSources: [],
      encodingSources: [],
    });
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
              text: 'one\ntwo',
              version: 0,
              encoding: 'utf-8',
              bom: false,
              ending: 'lf',
              strayEndings: [],
              keptBytes: [],
              trimTrailingWhitespace: true,
              insertFinalNewline: true,
            },
          });
        });
        act(() => {
          currentView?.current?.dispatch({
            changes: { from: 7, insert: '  ' },
            selection: EditorSelection.create([
              EditorSelection.cursor(1),
              EditorSelection.cursor(9),
            ]),
          });
        });
        const editsBeforeSave = sent.filter(
          (m) => m.type === 'editText',
        ).length;
        act(() => {
          currentView?.current?.contentDOM.dispatchEvent(
            new window.KeyboardEvent('keydown', {
              key: 's',
              code: 'KeyS',
              ctrlKey: !usesMacKeys(),
              metaKey: usesMacKeys(),
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(
          currentView?.current?.state.doc.toString(),
          'one\ntwo  ',
        );
        assert.strictEqual(
          sent.filter((m) => m.type === 'editText').length,
          editsBeforeSave,
        );
        assert.strictEqual(sent.filter((m) => m.type === 'saveText').length, 1);

        const fixChanges = ChangeSet.of(
          { from: 7, to: 9, insert: '\n' },
          9,
        ).toJSON();
        act(() => {
          editor.getState().receive({
            type: 'textSaved',
            tab: '1',
            version: 2,
            generation: 1,
            fromGeneration: 0,
            changes: fixChanges,
          });
        });
        assert.strictEqual(
          currentView?.current?.state.doc.toString(),
          'one\ntwo\n',
        );
        assert.strictEqual(
          sent.filter((m) => m.type === 'editText').length,
          editsBeforeSave,
        );
        assert.strictEqual(
          currentView?.current?.state.field(sinceSavedField).empty,
          true,
        );
        assert.strictEqual(
          currentView?.current?.state.selection.ranges.length,
          2,
        );

        act(() => {
          const surface = currentView?.current;
          assert.ok(surface);
          undo({ state: surface.state, dispatch: surface.dispatch });
        });
        assert.strictEqual(
          currentView?.current?.state.doc.toString(),
          'one\ntwo  ',
        );
        const lastEdit = sent.findLast((m) => m.type === 'editText');
        assert.strictEqual(
          lastEdit?.type === 'editText'
            ? Reflect.get(Object(lastEdit.update), 'version')
            : undefined,
          2,
        );
        assert.strictEqual(
          lastEdit?.type === 'editText'
            ? Reflect.get(Object(lastEdit.update), 'generation')
            : undefined,
          1,
        );

        const readsBeforeMismatch = sent.filter(
          (m) => m.type === 'readEdited',
        ).length;
        assert.doesNotThrow(() => {
          act(() => {
            editor.getState().receive({
              type: 'textSaved',
              tab: '1',
              version: 3,
              generation: 2,
              fromGeneration: 1,
              changes: ChangeSet.of(
                { from: 0, to: 1, insert: 'X' },
                9,
              ).toJSON(),
            });
          });
        });
        assert.strictEqual(
          currentView?.current?.state.doc.toString(),
          'one\ntwo  ',
        );
        assert.strictEqual(
          sent.filter((m) => m.type === 'readEdited').length,
          readsBeforeMismatch,
        );

        assert.doesNotThrow(() => {
          act(() => {
            editor.getState().receive({
              type: 'textSaved',
              tab: '1',
              version: 4,
              generation: 2,
              fromGeneration: 1,
              changes: ChangeSet.of(
                { from: 0, to: 1, insert: 'X' },
                99,
              ).toJSON(),
            });
          });
        });
        assert.strictEqual(
          sent.filter((m) => m.type === 'readEdited').length,
          readsBeforeMismatch + 1,
        );

        assert.doesNotThrow(() => {
          act(() => {
            editor.getState().receive({
              type: 'textSaved',
              tab: '1',
              version: 5,
              generation: 3,
              fromGeneration: 0,
              changes: ChangeSet.of(
                { from: 0, to: 1, insert: 'X' },
                9,
              ).toJSON(),
            });
          });
        });
        assert.strictEqual(
          sent.filter((m) => m.type === 'readEdited').length,
          readsBeforeMismatch + 2,
        );
        assert.strictEqual(
          currentView?.current?.state.doc.toString(),
          'one\ntwo  ',
        );
      },
    );
  });
});
