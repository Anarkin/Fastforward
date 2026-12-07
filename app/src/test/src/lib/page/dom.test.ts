import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterAll, suite, test } from 'vitest';
import { isElement, isNode } from '../../../../lib/page/dom';

const { window } = new JSDOM('<div>hello</div>');

suite('DOM node guards', () => {
  afterAll(() => window.close());

  test('distinguishes DOM nodes and elements from text nodes and non-DOM values', () => {
    const element = window.document.querySelector('div');
    const text = element?.firstChild;
    assert.strictEqual(isNode(element), true);
    assert.strictEqual(isElement(element), true);
    assert.strictEqual(isNode(text), true);
    assert.strictEqual(isElement(text), false);
    assert.strictEqual(isNode(window.document), true);
    assert.strictEqual(isElement(window.document), false);
    assert.strictEqual(isNode(null), false);
    assert.strictEqual(isNode(undefined), false);
    assert.strictEqual(isNode('div'), false);
    assert.strictEqual(isNode({}), false);
    assert.strictEqual(isNode({ nodeType: '1' }), false);
    assert.strictEqual(isElement(null), false);
    assert.strictEqual(isElement({ nodeType: '1' }), false);
  });
});
