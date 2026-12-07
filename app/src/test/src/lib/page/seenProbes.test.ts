import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { attachSeenProbe } from '../../../../lib/page/seenProbes';
import {
  registerTipUnder,
  tipSource,
  tipUnderAt,
} from '../../../../lib/page/tips';

const firstProbe = () => [{ text: 'first' }];
const secondProbe = () => [{ text: 'second' }];
const noTipLookup = () => undefined;

suite('Seen probes and tip registries', () => {
  test('attaches, replaces, and removes a non-enumerable seen probe on an element', () => {
    const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>');
    try {
      const host = dom.window.document.getElementById('host');
      assert.ok(host instanceof dom.window.HTMLElement);
      attachSeenProbe(host, 'seenRows', firstProbe);
      assert.strictEqual(host.seenRows, firstProbe);
      assert.deepStrictEqual(Object.keys(host), []);

      attachSeenProbe(host, 'seenRows', secondProbe);
      assert.strictEqual(host.seenRows, secondProbe);

      attachSeenProbe(host, 'seenRows', undefined);
      assert.strictEqual(host.seenRows, undefined);
      assert.strictEqual('seenRows' in host, false);
    } finally {
      dom.window.close();
    }
  });

  test('registers and releases dynamic tip lookup callbacks without mutating element properties', () => {
    const dom = new JSDOM('<!doctype html><body><div id="cells"></div></body>');
    try {
      const cells = dom.window.document.getElementById('cells');
      assert.ok(cells instanceof dom.window.HTMLElement);
      const firstLookup = () => cells;
      const releaseFirst = registerTipUnder(cells, firstLookup);
      assert.strictEqual(tipUnderAt(cells), firstLookup);
      assert.strictEqual(cells.hasAttribute(tipSource), true);
      assert.deepStrictEqual(Object.keys(cells), []);

      const releaseSecond = registerTipUnder(cells, noTipLookup);
      releaseFirst();
      assert.strictEqual(tipUnderAt(cells), noTipLookup);
      assert.strictEqual(cells.hasAttribute(tipSource), true);

      releaseSecond();
      assert.strictEqual(tipUnderAt(cells), undefined);
      assert.strictEqual(cells.hasAttribute(tipSource), false);
    } finally {
      dom.window.close();
    }
  });
});
