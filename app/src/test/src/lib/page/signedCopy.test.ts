import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { copyReal, realText } from '../../../../lib/page/signedCopy';

function signedPage(html: string) {
  const dom = new JSDOM(`<!doctype html><div data-signed="">${html}</div>`);
  const root = dom.window.document.querySelector('[data-signed]');
  assert.ok(root);
  const selection = dom.window.getSelection();
  assert.ok(selection);
  const select = (
    start: Node,
    startOffset: number,
    end: Node,
    endOffset: number,
  ) => {
    const range = dom.window.document.createRange();
    range.setStart(start, startOffset);
    range.setEnd(end, endOffset);
    selection.removeAllRanges();
    selection.addRange(range);
    return range;
  };
  return { dom, root, selection, select };
}

suite('Copying signed text', () => {
  test('copies the real character and preserves the selection when the selection ends on or covers a single sign', () => {
    const { dom, root, selection, select } = signedPage(
      '<p>A bell <span data-real="&#7;">¤</span> rings.</p>',
    );
    try {
      const p = root.firstElementChild;
      const before = p?.firstChild;
      const sign = root.querySelector('span')?.firstChild;
      assert.ok(before && sign);

      select(before, 0, sign, 1);
      assert.strictEqual(
        realText(selection),
        `A bell ${String.fromCharCode(7)}`,
      );
      assert.strictEqual(selection.toString(), 'A bell ¤');
      const afterRange = selection.getRangeAt(0);
      assert.strictEqual(afterRange.endContainer, sign);
      assert.strictEqual(afterRange.endOffset, 1);

      select(sign, 0, sign, 1);
      assert.strictEqual(realText(selection), String.fromCharCode(7));
      assert.strictEqual(selection.toString(), '¤');
    } finally {
      dom.window.close();
    }
  });

  test('does not inject an unselected sign when the selection starts immediately after it', () => {
    const { dom, root, selection, select } = signedPage(
      '<p>A bell <span data-real="&#7;">¤</span> rings.</p>',
    );
    try {
      const p = root.firstElementChild;
      const sign = root.querySelector('span')?.firstChild;
      const after = p?.lastChild;
      assert.ok(sign && after);

      select(sign, 1, after, 6);
      assert.strictEqual(realText(selection), ' rings');
      assert.strictEqual(selection.toString(), ' rings');
      const afterRange = selection.getRangeAt(0);
      assert.strictEqual(afterRange.startContainer, sign);
      assert.strictEqual(afterRange.startOffset, 1);
    } finally {
      dom.window.close();
    }
  });

  test('copyReal writes the real control character to clipboardData when the selection ends on a sign', () => {
    const { dom, root, selection, select } = signedPage(
      '<p>A bell <span data-real="&#7;">¤</span> rings.</p>',
    );
    const saved = {
      document: Reflect.get(globalThis, 'document'),
      HTMLInputElement: Reflect.get(globalThis, 'HTMLInputElement'),
      HTMLTextAreaElement: Reflect.get(globalThis, 'HTMLTextAreaElement'),
    };
    Object.assign(globalThis, {
      document: dom.window.document,
      HTMLInputElement: dom.window.HTMLInputElement,
      HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    });
    try {
      const p = root.firstElementChild;
      const before = p?.firstChild;
      const sign = root.querySelector('span')?.firstChild;
      assert.ok(before && sign);
      select(before, 0, sign, 1);

      const written: (readonly [string, string])[] = [];
      const event = new dom.window.Event('copy', { cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: {
          setData: (type: string, value: string) => {
            written.push([type, value]);
          },
        },
      });
      dom.window.document.addEventListener('copy', (copied) => {
        if ('clipboardData' in copied) {
          copyReal(copied);
        }
      });
      dom.window.document.dispatchEvent(event);

      assert.strictEqual(event.defaultPrevented, true);
      assert.deepStrictEqual(written, [
        ['text/plain', `A bell ${String.fromCharCode(7)}`],
      ]);
      assert.strictEqual(selection.toString(), 'A bell ¤');
    } finally {
      Object.assign(globalThis, saved);
      dom.window.close();
    }
  });
});
