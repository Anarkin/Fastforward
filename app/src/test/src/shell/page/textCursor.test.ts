import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import {
  exactLineHeightPixels,
  fieldCell,
  headOf,
  installTextCursors,
  isTextField,
  shownText,
} from '../../../../shell/page/textCursor';

interface Controlled {
  readonly field: HTMLInputElement;
  readonly frames: () => Promise<void>;
  readonly blur: () => void;
}

const box = (left: number, right: number, top: number, bottom: number) => ({
  left,
  right,
  top,
  bottom,
  width: right - left,
  height: bottom - top,
});

async function controlled(
  variables: string,
  run: (page: Controlled) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM(
    `<!doctype html><html><head><style>:root { ${variables} } input { line-height: 18px }</style></head><body><input type="text" value="xx yy"></body></html>`,
    { pretendToBeVisual: true },
  );
  const { window } = dom;
  let focused = true;
  Object.assign(window.document, { hasFocus: () => focused });
  Object.assign(window, {
    matchMedia: () => ({
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }),
  });
  Object.assign(window.Range.prototype, {
    getBoundingClientRect(this: Range) {
      return box(this.startOffset * 7, this.endOffset * 7, 0, 18);
    },
    getClientRects(this: Range) {
      return [box(this.startOffset * 7, this.endOffset * 7, 0, 18)];
    },
  });
  const field = window.document.querySelector('input');
  assert.ok(field !== null);
  Object.assign(field, { getBoundingClientRect: () => box(40, 340, 400, 428) });
  const globals = {
    window,
    document: window.document,
    getComputedStyle: window.getComputedStyle.bind(window),
    requestAnimationFrame: window.requestAnimationFrame.bind(window),
    cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
    devicePixelRatio: 1,
    HTMLInputElement: window.HTMLInputElement,
    HTMLTextAreaElement: window.HTMLTextAreaElement,
    MutationObserver: window.MutationObserver,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  const stop = installTextCursors();
  try {
    field.focus();
    field.setSelectionRange(0, 2);
    await run({
      field,
      frames: async () => {
        for (let frame = 0; frame < 3; frame++) {
          await new Promise((resolve) => window.requestAnimationFrame(resolve));
        }
      },
      blur: () => {
        focused = false;
        window.dispatchEvent(new window.Event('blur'));
      },
    });
  } finally {
    stop();
    Object.assign(globalThis, saved);
  }
}

function withPage(run: (document: Document) => void): void {
  const dom = new JSDOM('<!doctype html><main></main>');
  const { HTMLInputElement, HTMLTextAreaElement } = dom.window;
  const classes = { HTMLInputElement, HTMLTextAreaElement };
  const saved = Object.fromEntries(
    Object.keys(classes).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, classes);
  try {
    run(dom.window.document);
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Text cursor', () => {
  test('draws the cursor of a box one types text in, a password and one of several lines too, but not of a box one cannot type in, the hidden one that takes the keys of the terminal, an email box, which keeps no selection to place it by, a checkbox or what is no box', () => {
    withPage((document) => {
      const field = (attributes: string) => {
        const holder = document.createElement('div');
        holder.innerHTML = `<input ${attributes}>`;
        return holder.firstElementChild;
      };
      for (const typed of [
        '',
        'type="text"',
        'type="search"',
        'type="password"',
        'type="url"',
        'type="tel"',
      ]) {
        assert.ok(isTextField(field(typed)), typed);
      }
      for (const untyped of [
        'type="email"',
        'type="checkbox"',
        'type="radio"',
        'readonly',
        'disabled',
      ]) {
        assert.ok(!isTextField(field(untyped)), untyped);
      }
      const area = document.createElement('textarea');
      assert.ok(isTextField(area));
      area.readOnly = true;
      assert.ok(!isTextField(area));
      const keys = document.createElement('textarea');
      keys.className = 'xterm-helper-textarea';
      assert.ok(!isTextField(keys));
      assert.ok(!isTextField(null));
    });
  });

  test('measures a password by the bullets Chromium shows for its characters', () => {
    assert.strictEqual(
      shownText({ type: 'password', value: 'abc', placeholder: '' }),
      '•••',
    );
    assert.strictEqual(
      shownText({ type: 'text', value: 'abc', placeholder: '' }),
      'abc',
    );
  });

  test('stands the block of an empty box on the first character of its placeholder, drawing it inside the block as it draws a character typed, rather than hiding it', () => {
    assert.strictEqual(
      shownText({ type: 'text', value: '', placeholder: 'Search...' }),
      'Search...',
    );
    assert.strictEqual(
      shownText({ type: 'text', value: 'a', placeholder: 'Search...' }),
      'a',
    );
    assert.strictEqual(
      shownText({ type: 'password', value: '', placeholder: 'Password' }),
      'Password',
    );
  });

  test('draws the cursor at the end of a selection one extends, the start of one extended backward', () => {
    assert.strictEqual(
      headOf({
        selectionStart: 2,
        selectionEnd: 5,
        selectionDirection: 'forward',
      }),
      5,
    );
    assert.strictEqual(
      headOf({
        selectionStart: 2,
        selectionEnd: 5,
        selectionDirection: 'backward',
      }),
      2,
    );
    assert.strictEqual(
      headOf({
        selectionStart: null,
        selectionEnd: null,
        selectionDirection: null,
      }),
      0,
    );
  });

  test('puts the cell of the cursor after the text before it, less what the box scrolled, on the line Chromium centers in the box, as wide as the character under it or a digit past the end', () => {
    const metrics = {
      content: { left: 10, top: 20, width: 200, height: 26 },
      lineHeight: 18,
      scrolled: 5,
      before: 21.6,
      emptyCell: 7.2,
    };
    assert.deepStrictEqual(fieldCell({ ...metrics, through: 28.8 }), {
      left: 10 + 21.6 - 5,
      top: 24,
      width: 28.8 - 21.6,
      height: 18,
    });
    assert.deepStrictEqual(fieldCell({ ...metrics, through: undefined }), {
      left: 10 + 21.6 - 5,
      top: 24,
      width: 7.2,
      height: 18,
    });
  });

  for (const style of ['block', 'bar', 'underline', 'outline']) {
    test(`draws the cursor of a text box in a window without the focus as it does with it, as a ${style}, blinking as it does and keeping its selection, as the editor and the terminal do`, async () => {
      await controlled(
        `--cursor-style: ${style}; --cursor-width: 3; --cursor-blink: on;`,
        async ({ field, frames, blur }) => {
          const drawnOf = () => {
            const cursor = field.ownerDocument.querySelector('.text-cursor');
            assert.ok(
              cursor instanceof field.ownerDocument.defaultView!.HTMLElement,
            );
            const { width, height, top, borderWidth, background, animation } =
              cursor.style;
            return {
              shape: { width, height, top, borderWidth, background },
              blinking: animation !== 'none' && animation !== '',
              selection: field.style.backgroundSize,
            };
          };
          await frames();
          const focusedLook = drawnOf();
          blur();
          await frames();
          const blurredLook = drawnOf();
          assert.ok(focusedLook.selection !== '', 'the selection drawn');
          assert.ok(focusedLook.blinking, 'the cursor blinking');
          assert.deepStrictEqual(blurredLook, focusedLook);
        },
      );
    });
  }

  test('keeps the native selection of a text box hidden behind the one it draws when the page rewrites the class of the box, as React does for a class it owns', async () => {
    await controlled('', async ({ field, frames }) => {
      await frames();
      field.className = 'search-box-input';
      await frames();
      assert.ok(field.matches('[data-text-cursor]'));
    });
  });

  test('gives the shadow copy of a text box the full-precision pixel line height of computedStyleMap rather than the six-digit string of getComputedStyle, which truncates 32 / 1.75 to 18.2857px at 175% DPI and drops a device pixel from the line height of a fallback wide glyph', async () => {
    const exactLineHeight = Math.fround(32 / 1.75);
    assert.strictEqual(
      exactLineHeightPixels({
        computedStyleMap: () => ({
          get: (property: string) =>
            property === 'line-height'
              ? { unit: 'px', value: exactLineHeight }
              : undefined,
        }),
      }),
      exactLineHeight,
    );
    assert.strictEqual(
      exactLineHeightPixels({
        computedStyleMap: () => ({
          get: () => ({ value: 'normal' }),
        }),
      }),
      undefined,
    );
    assert.strictEqual(exactLineHeightPixels({}), undefined);

    await controlled(
      '--cursor-style: block; --cursor-width: 2; --cursor-blink: off;',
      async ({ field, frames }) => {
        field.style.lineHeight = '18.2857px';
        Object.assign(field, {
          computedStyleMap: () => ({
            get: (property: string) =>
              property === 'line-height'
                ? { unit: 'px', value: exactLineHeight }
                : undefined,
          }),
        });
        const assigned: string[] = [];
        const prototype = Reflect.getPrototypeOf(field.style) ?? field.style;
        const descriptor = Object.getOwnPropertyDescriptor(
          prototype,
          'lineHeight',
        );
        Object.defineProperty(prototype, 'lineHeight', {
          configurable: true,
          get() {
            return descriptor?.get?.call(this) ?? '';
          },
          set(value: string) {
            assigned.push(value);
            descriptor?.set?.call(this, value);
          },
        });
        try {
          field.setSelectionRange(1, 1);
          field.ownerDocument.dispatchEvent(
            new field.ownerDocument.defaultView!.Event('selectionchange'),
          );
          await frames();
        } finally {
          if (descriptor !== undefined) {
            Object.defineProperty(prototype, 'lineHeight', descriptor);
          }
        }
        assert.ok(assigned.includes(`${exactLineHeight}px`));
      },
    );
  });

  test('redraws when an input toggles type between password and text and hides when it becomes readOnly or disabled', async () => {
    await controlled('--cursor-style: block;', async ({ field, frames }) => {
      field.setSelectionRange(0, 0);
      await frames();
      const measured = () =>
        field.ownerDocument.querySelector('body > span')?.firstChild
          ?.textContent;
      assert.strictEqual(measured(), 'xx yy');

      field.type = 'password';
      await frames();
      assert.strictEqual(measured(), '•••••');

      field.type = 'text';
      await frames();
      assert.strictEqual(measured(), 'xx yy');

      field.readOnly = true;
      await frames();
      assert.strictEqual(
        field.ownerDocument.querySelector('.text-cursor'),
        null,
      );
      assert.strictEqual(field.hasAttribute('data-text-cursor'), false);
    });
  });
});
