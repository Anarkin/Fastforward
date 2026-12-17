import * as assert from 'node:assert';
import { EditorSelection, EditorState } from '@codemirror/state';
import { JSDOM } from 'jsdom';
import { afterEach, suite, test, vi } from 'vitest';
import { cursorLayer } from '../../../../../components/editing/page/cursor';
import { EditorSurface } from '../../../../../components/editing/page/surface';
import { plainCells } from '../../../../../lib/page/cellTable';

function mountedEditor(doc = 'one\ntwo', blink = true) {
  const dom = new JSDOM(
    '<!doctype html><style>.editor-content { font: 12px monospace; line-height: 20px; padding-left: 0px; }</style><main></main><input class="other" type="text">',
    { pretendToBeVisual: true },
  );
  const { window } = dom;
  let windowFocused = true;
  Object.assign(window.document, { hasFocus: () => windowFocused });
  vi.stubGlobal('window', window);
  vi.stubGlobal('document', window.document);
  vi.stubGlobal('getComputedStyle', window.getComputedStyle.bind(window));
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return {
          font: '',
          measureText: () => ({ width: 8 }),
        };
      }
    },
  );
  const main = window.document.querySelector<HTMLElement>('main');
  const other = window.document.querySelector<HTMLInputElement>('.other');
  assert.ok(main && other);
  const view = new EditorSurface(
    main,
    EditorState.create({
      doc,
      extensions: [cursorLayer({ style: 'block', width: 2, blink })],
    }),
    plainCells,
  );
  view.refit();
  return {
    view,
    window,
    other,
    setWindowFocused: (focused: boolean) => {
      windowFocused = focused;
    },
  };
}

suite('Editor cursor focus visibility', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  test('hides the cursor and stops blinking until the editor is activeElement, keeps it drawn and blinking when the window loses OS focus, and hides it when another control takes focus', () => {
    const { view, window, other, setWindowFocused } = mountedEditor();
    try {
      const layer = view.dom.querySelector<HTMLElement>('.editor-cursors');
      assert.ok(layer !== null);
      assert.strictEqual(view.dom.querySelectorAll('.editor-cursor').length, 0);
      assert.strictEqual(layer.style.animation, 'none');

      view.focus();
      assert.strictEqual(
        view.dom.querySelectorAll('.editor-cursor-primary').length,
        1,
      );
      const animationBeforeWindowBlur = layer.style.animation;
      assert.match(animationBeforeWindowBlur, /cursor-blink/);

      setWindowFocused(false);
      view.contentDOM.dispatchEvent(new window.FocusEvent('blur'));
      assert.strictEqual(window.document.activeElement, view.contentDOM);
      assert.strictEqual(
        view.dom.querySelectorAll('.editor-cursor-primary').length,
        1,
      );
      assert.strictEqual(layer.style.animation, animationBeforeWindowBlur);

      setWindowFocused(true);
      other.focus();
      assert.strictEqual(window.document.activeElement, other);
      assert.strictEqual(view.dom.querySelectorAll('.editor-cursor').length, 0);
      assert.strictEqual(layer.style.animation, 'none');

      view.dispatch({ selection: EditorSelection.cursor(2) });
      assert.strictEqual(view.dom.querySelectorAll('.editor-cursor').length, 0);

      setWindowFocused(false);
      view.focus();
      assert.strictEqual(window.document.activeElement, view.contentDOM);
      assert.strictEqual(
        view.dom.querySelectorAll('.editor-cursor-primary').length,
        1,
      );
      assert.match(layer.style.animation, /cursor-blink/);
    } finally {
      view.destroy();
    }
  });
});
