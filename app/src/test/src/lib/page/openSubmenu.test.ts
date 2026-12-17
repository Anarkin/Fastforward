import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import { openSubmenuStore, scrollRest } from '../../../../lib/page/openSubmenu';

suite('Open submenu', () => {
  test('tells only when the submenu opened changes, so the entries of a long menu are left alone while the pointer stays on one', () => {
    const store = openSubmenuStore();
    const told: (number | undefined)[] = [];
    const stop = store.subscribe(() => told.push(store.get().at));
    store.open(3, false);
    store.open(3, false);
    store.open(5, true);
    store.open(undefined, false);
    store.open(undefined, false);
    stop();
    store.open(1, false);
    assert.deepStrictEqual(told, [3, 5, undefined]);
    assert.deepStrictEqual(store.get(), { at: 1, byKey: false });
  });

  test('opens the submenu of the item the pointer comes over at once, but while its menu scrolls only that of the item under the pointer once the scroll rests, as opening one for every row a glide passed under the pointer lagged', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const store = openSubmenuStore();
      store.hover(2);
      assert.strictEqual(store.get().at, 2);
      store.scrolled();
      store.hover(3);
      store.hover(4);
      assert.strictEqual(store.get().at, 2);
      vi.advanceTimersByTime(scrollRest - 1);
      store.scrolled();
      vi.advanceTimersByTime(scrollRest - 1);
      assert.strictEqual(store.get().at, 2);
      vi.advanceTimersByTime(1);
      assert.deepStrictEqual(store.get(), { at: 4, byKey: false });
      store.hover(undefined);
      assert.strictEqual(store.get().at, undefined);
      store.scrolled();
      store.stop();
      vi.advanceTimersByTime(scrollRest);
      assert.strictEqual(store.get().at, undefined);
      store.hover(2);
      store.scrolled();
      store.clear();
      vi.advanceTimersByTime(scrollRest);
      assert.deepStrictEqual(store.get(), { at: undefined, byKey: false });
    } finally {
      vi.useRealTimers();
    }
  });
});
