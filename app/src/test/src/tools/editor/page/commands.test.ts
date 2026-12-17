import * as assert from 'node:assert';
import { EditorSelection, EditorState, Text } from '@codemirror/state';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import {
  editorKeys,
  escapeCloses,
} from '../../../../../components/editing/page/commands';
import {
  cursorKeys,
  cursorShown,
  pageOf,
  pageRows,
} from '../../../../../components/editing/page/cursorKeys';
import { indentionOf } from '../../../../../components/editing/page/indent';
import { EditorSurface } from '../../../../../components/editing/page/surface';
import { plainCells, terminalCells } from '../../../../../lib/page/cellTable';
import type { RowFollower } from '../../../../../lib/page/rowScroll';
import { editorKeymap } from '../../../../../tools/editor/page/keymap';

const scrollerOf = (height: number) => ({
  getBoundingClientRect: () => ({ top: 70, height }),
  scrollTop: 160,
  clientHeight: Math.round(height),
});

suite('Editor keys', () => {
  test('closes the file on Escape, as the viewer does, only once it has one cursor and nothing selected, dropping the extra cursors or the selection first', () => {
    assert.strictEqual(escapeCloses(EditorSelection.single(3)), true);
    assert.strictEqual(escapeCloses(EditorSelection.single(1, 4)), false);
    assert.strictEqual(
      escapeCloses(
        EditorSelection.create([
          EditorSelection.cursor(1),
          EditorSelection.cursor(5),
        ]),
      ),
      false,
    );
  });

  test('lets the next Tab move the focus on after Ctrl+M rather than after Escape, which closes the file', () => {
    assert.deepStrictEqual(editorKeymap.closeEditor.keys, { Escape: true });
    assert.deepStrictEqual(editorKeymap.singleCursor.keys, { Escape: true });
    assert.deepStrictEqual(editorKeymap.tabLeaves.keys, { 'Ctrl+M': true });
  });

  test('moves the cursor itself on the arrows up and down, the page keys and Ctrl+Home and Ctrl+End, selecting with Shift, rather than leaving them to the caret of the browser, which knows only the lines drawn', () => {
    const moves = ['up', 'down', 'selectUp', 'selectDown'];
    assert.deepStrictEqual(editorKeymap.cursorRow.keys, {
      ArrowUp: 'up',
      ArrowDown: 'down',
      'Shift+ArrowUp': 'selectUp',
      'Shift+ArrowDown': 'selectDown',
    });
    assert.deepStrictEqual(Object.keys(editorKeymap.cursorPage.keys), [
      'PageUp',
      'PageDown',
      'Shift+PageUp',
      'Shift+PageDown',
    ]);
    assert.deepStrictEqual(Object.values(editorKeymap.cursorPage.keys), moves);
    assert.deepStrictEqual(Object.keys(editorKeymap.cursorFileEnd.keys), [
      'Mod+Home',
      'Mod+End',
      'Mod+Shift+Home',
      'Mod+Shift+End',
    ]);
    assert.deepStrictEqual(
      Object.values(editorKeymap.cursorFileEnd.keys),
      moves,
    );
  });

  test('moves the cursor itself a character or a word left or right and to the start of the row, selecting with Shift, rather than leaving them to the caret of the browser, which stood still beside the places a wrapped line may break, as right before an opening bracket', () => {
    assert.deepStrictEqual(editorKeymap.cursorCharacter.keys, {
      ArrowLeft: 'left',
      ArrowRight: 'right',
      'Shift+ArrowLeft': 'selectLeft',
      'Shift+ArrowRight': 'selectRight',
    });
    assert.deepStrictEqual(editorKeymap.cursorWord.keys, {
      'Ctrl+ArrowLeft': 'left',
      'Ctrl+ArrowRight': 'right',
      'Ctrl+Shift+ArrowLeft': 'selectLeft',
      'Ctrl+Shift+ArrowRight': 'selectRight',
    });
    assert.deepStrictEqual(editorKeymap.rowStart.keys, {
      Home: 'move',
      'Shift+Home': 'select',
    });
  });

  test('moves a page by the whole rows the view shows but one, as the lists do, so the row the cursor leaves stays in sight, and by a row in a view of one row or none', () => {
    assert.deepStrictEqual(
      [
        pageRows(778, 18),
        pageRows(360, 18),
        pageRows(18, 18),
        pageRows(0, 18),
        pageRows(400, 0),
      ],
      [42, 19, 1, 1, 1],
    );
  });

  test('counts the rows of a page and whether the cursor is in sight by the height the view has, to a fraction of a pixel, rather than the one the browser rounds to a whole pixel, as a view of 29.98 rows counted 30, and a cursor cut by eight tenths of a pixel was out of sight in one view and one cut by a pixel and a fifth in sight in another', () => {
    const cutBy = (height: number, cut: number) =>
      cursorShown(
        scrollerOf(height),
        { top: 70 + height + cut - 18, height: 18 },
        160,
      );
    assert.deepStrictEqual(
      {
        page: pageOf(scrollerOf(479.7), 16),
        shown: cutBy(456.4, 0.8),
        hidden: cutBy(456.6, 1.2),
      },
      { page: 28, shown: true, hidden: false },
    );
  });

  test('views the file on F3, as F4 edits the file a viewer shows, and compares its versions on Shift+F3, as the viewer and the commander do', () => {
    assert.deepStrictEqual(editorKeymap.viewEdited.keys, { F3: true });
    assert.deepStrictEqual(editorKeymap.compareVersions.keys, {
      'Shift+F3': true,
    });
  });

  test('preserves boundary cursors and valid selection.main during multi-cursor moveLineUp and moveLineDown, aligns Tab indent by visual columns, and reveals horizontal scroll on PageDown', async () => {
    await terminalCells();
    const dom = new JSDOM('<!doctype html><main></main>');
    const savedRatio = Object.getOwnPropertyDescriptor(
      globalThis,
      'devicePixelRatio',
    );
    const savedComputedStyle = Object.getOwnPropertyDescriptor(
      globalThis,
      'getComputedStyle',
    );
    Object.defineProperty(globalThis, 'devicePixelRatio', {
      configurable: true,
      writable: true,
      value: 1,
    });
    Object.defineProperty(globalThis, 'getComputedStyle', {
      configurable: true,
      writable: true,
      value: dom.window.getComputedStyle.bind(dom.window),
    });
    try {
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      let aimed = 0;
      const follower: RowFollower = {
        aim: () => aimed,
        end: () => 0,
        glidingTo: () => undefined,
        scrollTo: (top: number) => {
          aimed = top;
        },
        reveals: () => {},
        stop: () => {},
        dragTo: () => {},
        dragEnd: () => {},
      };
      const keyEvent = (key: string, init: KeyboardEventInit = {}) =>
        new dom.window.KeyboardEvent('keydown', {
          key,
          bubbles: true,
          cancelable: true,
          ...init,
        });

      const moveView = new EditorSurface(
        main,
        EditorState.create({
          doc: 'first\nsecond\nthird\nfourth',
          selection: EditorSelection.create(
            [EditorSelection.cursor(0), EditorSelection.cursor(13)],
            1,
          ),
          extensions: [editorKeys({})],
        }),
        plainCells,
      );
      try {
        moveView.contentDOM.dispatchEvent(
          keyEvent('ArrowUp', { altKey: true }),
        );
        assert.strictEqual(
          moveView.state.doc.toString(),
          'first\nthird\nsecond\nfourth',
        );
        assert.strictEqual(moveView.state.selection.ranges.length, 2);
        assert.ok(moveView.state.selection.main !== undefined);
        assert.strictEqual(moveView.state.selection.main.head, 6);

        moveView.dispatch({
          selection: EditorSelection.create(
            [EditorSelection.cursor(0), EditorSelection.cursor(20)],
            1,
          ),
        });
        moveView.contentDOM.dispatchEvent(
          keyEvent('ArrowDown', { altKey: true }),
        );
        assert.strictEqual(
          moveView.state.doc.toString(),
          'third\nfirst\nsecond\nfourth',
        );
        assert.strictEqual(moveView.state.selection.ranges.length, 2);
        assert.ok(moveView.state.selection.main !== undefined);
        assert.strictEqual(moveView.state.selection.main.head, 20);
      } finally {
        moveView.destroy();
      }

      const indentView = new EditorSurface(
        main,
        EditorState.create({
          doc: '\ta\n漢',
          selection: EditorSelection.create([
            EditorSelection.cursor(2),
            EditorSelection.cursor(4),
          ]),
          extensions: [
            editorKeys({}),
            indentionOf(Text.of(['\ta', '漢']), {
              indent: '    ',
              tabSize: { size: 4, key: 'tab_width' },
            }),
          ],
        }),
        await terminalCells(),
      );
      try {
        indentView.contentDOM.dispatchEvent(keyEvent('Tab'));
        assert.strictEqual(indentView.state.doc.toString(), '\ta   \n漢  ');
      } finally {
        indentView.destroy();
      }

      const lines = [
        'x'.repeat(120),
        ...Array.from({ length: 15 }, (_, i) => `s${i}`),
      ];
      const pageView = new EditorSurface(
        main,
        EditorState.create({
          doc: lines.join('\n'),
          selection: EditorSelection.cursor(115),
          extensions: [cursorKeys(() => follower)],
        }),
        plainCells,
      );
      try {
        pageView.contentDOM.style.lineHeight = '20px';
        pageView.contentDOM.style.paddingLeft = '0px';
        pageView.contentDOM.style.marginLeft = '0px';
        Object.defineProperty(pageView, 'defaultCharacterWidth', {
          configurable: true,
          get: () => 10,
        });
        Object.defineProperty(pageView, 'defaultLineHeight', {
          configurable: true,
          get: () => 20,
        });
        const rect = {
          x: 0,
          y: 0,
          left: 0,
          top: 0,
          width: 200,
          height: 100,
          right: 200,
          bottom: 100,
          toJSON: () => ({}),
        };
        pageView.contentDOM.getBoundingClientRect = () => ({
          ...rect,
          left: -pageView.scrollDOM.scrollLeft,
        });
        pageView.scrollDOM.getBoundingClientRect = () => rect;
        Object.defineProperty(pageView.scrollDOM, 'clientWidth', {
          configurable: true,
          value: 200,
        });
        pageView.scrollDOM.scrollLeft = 1000;
        pageView.contentDOM.dispatchEvent(keyEvent('PageDown'));
        assert.strictEqual(pageView.scrollDOM.scrollLeft < 100, true);
      } finally {
        pageView.destroy();
      }
    } finally {
      if (savedRatio === undefined) {
        Reflect.deleteProperty(globalThis, 'devicePixelRatio');
      } else {
        Object.defineProperty(globalThis, 'devicePixelRatio', savedRatio);
      }
      if (savedComputedStyle === undefined) {
        Reflect.deleteProperty(globalThis, 'getComputedStyle');
      } else {
        Object.defineProperty(
          globalThis,
          'getComputedStyle',
          savedComputedStyle,
        );
      }
    }
  });
});
