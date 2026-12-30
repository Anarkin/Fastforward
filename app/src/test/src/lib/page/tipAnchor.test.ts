import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { TipAnchor } from '../../../../lib/page/tipAnchor';
import { tipOf } from '../../../../lib/page/tips';
import { namedFile } from '../../../../lib/shared/sentences';

const box = { left: 12, top: 24, width: 140, height: 18 };

suite('TipAnchor', () => {
  test('mounts a positioned anchor with full sentence metadata for normal tooltips and reuses it while place and content stay unchanged', () => {
    const { document } = new JSDOM('<!doctype html><body>').window;
    const anchor = new TipAnchor(document);
    const said = [namedFile('long-report.pdf', 'C:\\Docs')];

    const first = anchor.at('0:name', said, box);
    assert.ok(first);
    assert.strictEqual(first.className, 'sign-tip');
    assert.strictEqual(first.hasAttribute('data-tip-character'), false);
    assert.deepStrictEqual(tipOf(first), {
      said,
      at: 'below',
      cut: false,
    });
    assert.deepStrictEqual(
      [
        first.style.left,
        first.style.top,
        first.style.width,
        first.style.height,
      ],
      ['12px', '24px', '140px', '18px'],
    );

    const moved = anchor.at('0:name', said, { ...box, top: 42 });
    assert.strictEqual(moved, first);
    assert.strictEqual(first.style.top, '42px');

    const next = anchor.at('1:name', said, box);
    assert.ok(next && next !== first);
    assert.strictEqual(first.isConnected, false);

    assert.strictEqual(anchor.at('1:name', undefined, box), undefined);
    assert.strictEqual(next.isConnected, false);
    assert.strictEqual(document.querySelectorAll('[data-tip]').length, 0);
  });

  test('marks character tooltips separately so normal and character tooltips at the same place use distinct anchors', () => {
    const { document } = new JSDOM('<!doctype html><body>').window;
    const anchor = new TipAnchor(document);

    const plain = anchor.at('0:0', 'Group label', box);
    assert.ok(plain);
    assert.strictEqual(plain.hasAttribute('data-tip-character'), false);

    const charTip = anchor.at('0:0', 'Group label', box, { character: true });
    assert.ok(charTip && charTip !== plain);
    assert.strictEqual(charTip.hasAttribute('data-tip-character'), true);

    anchor.clear();
    assert.strictEqual(charTip.isConnected, false);
  });
});
