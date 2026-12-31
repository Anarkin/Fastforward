import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { listenForDismiss } from '../../../../lib/page/dismiss';
import { scrollbarCovered } from '../../../../lib/page/scrollbarLinks';
import { noModifiers } from '../../../helpers/keys';

function keyDown(key: string): Event {
  return Object.assign(new Event('keydown', { cancelable: true }), {
    key,
    code: '',
    ...noModifiers,
  });
}

function pointerDown(target: object | null): Event {
  const event = new Event('pointerdown');
  Object.defineProperty(event, 'target', { value: target });
  return event;
}

function element(className: string) {
  const node = {
    nodeType: 1,
    className,
    contains: (other: unknown) => other === node,
    closest: (selector: string) => (selector === `.${className}` ? node : null),
  };
  return node;
}

function open(
  window: EventTarget,
  options: Parameters<typeof listenForDismiss>[3] = {},
) {
  const menu = { closed: 0, element: element('menu') };
  const stop = listenForDismiss(
    window,
    { current: menu.element },
    () => menu.closed++,
    options,
  );
  return { menu, stop };
}

suite('Dismissing menus and popups', () => {
  test('closes only the top one on Escape, keeping it from anything else', () => {
    const window = new EventTarget();
    const popup = open(window);
    const menu = open(window);
    try {
      window.dispatchEvent(keyDown('Enter'));
      assert.strictEqual(menu.menu.closed, 0);
      assert.strictEqual(popup.menu.closed, 0);

      const escape = keyDown('Escape');
      window.dispatchEvent(escape);
      assert.strictEqual(menu.menu.closed, 1);
      assert.strictEqual(popup.menu.closed, 0);
      assert.strictEqual(escape.cancelBubble, true);

      menu.stop();
      window.dispatchEvent(keyDown('Escape'));
      assert.strictEqual(popup.menu.closed, 1);
      assert.strictEqual(menu.menu.closed, 1);
    } finally {
      menu.stop();
      popup.stop();
    }
  });

  test('closes on a click outside or on another scrollbar cover, but not in what it ignores or on its own scrollbar', () => {
    const window = new EventTarget();
    const { menu, stop } = open(window, { ignore: '.context-menu' });
    try {
      const ownCover = element('scrollbar-cover');
      scrollbarCovered.set(ownCover, menu.element);
      const otherCover = element('scrollbar-cover');
      scrollbarCovered.set(otherCover, element('list'));
      window.dispatchEvent(pointerDown(menu.element));
      window.dispatchEvent(pointerDown(element('context-menu')));
      window.dispatchEvent(pointerDown(ownCover));
      assert.strictEqual(menu.closed, 0);
      window.dispatchEvent(pointerDown(otherCover));
      assert.strictEqual(menu.closed, 1);
      window.dispatchEvent(pointerDown(element('elsewhere')));
      assert.strictEqual(menu.closed, 2);
      window.dispatchEvent(pointerDown(null));
      assert.strictEqual(menu.closed, 3);
    } finally {
      stop();
    }
  });

  test('closes only on Escape when asked, staying open on a click outside or the window losing focus', () => {
    const window = new EventTarget();
    const { menu, stop } = open(window, { byKeyOnly: true });
    try {
      window.dispatchEvent(pointerDown(element('elsewhere')));
      window.dispatchEvent(new Event('blur'));
      assert.strictEqual(menu.closed, 0);
      window.dispatchEvent(keyDown('Escape'));
      assert.strictEqual(menu.closed, 1);
    } finally {
      stop();
    }
  });

  test('closes when the window loses focus, and on scrolling when asked', () => {
    const window = new EventTarget();
    const { menu, stop } = open(window);
    const scrolled = open(window, { onScroll: true });
    try {
      window.dispatchEvent(new Event('wheel'));
      assert.strictEqual(menu.closed, 0);
      assert.strictEqual(scrolled.menu.closed, 1);
      window.dispatchEvent(new Event('blur'));
      assert.strictEqual(menu.closed, 1);
    } finally {
      scrolled.stop();
      stop();
    }
  });

  test('stays open on scrolling inside it, so a long menu scrolls', () => {
    const window = new EventTarget();
    const { menu, stop } = open(window, { onScroll: true });
    try {
      const inside = new Event('wheel');
      Object.defineProperty(inside, 'target', { value: menu.element });
      window.dispatchEvent(inside);
      assert.strictEqual(menu.closed, 0);
    } finally {
      stop();
    }
  });

  test('stays open while the wheel turns over its own scrollbar, which the cover of the page lies over, and closes on a wheel over the scrollbar of anything else, as a menu taller than the window closed once the wheel turned over its scrollbar', () => {
    const window = new EventTarget();
    const { menu, stop } = open(window, { onScroll: true });
    try {
      const cover = element('scrollbar-cover');
      const over = new Event('wheel');
      Object.defineProperty(over, 'target', { value: cover });
      scrollbarCovered.set(cover, menu.element);
      window.dispatchEvent(over);
      assert.strictEqual(menu.closed, 0);
      scrollbarCovered.set(cover, element('list'));
      window.dispatchEvent(over);
      assert.strictEqual(menu.closed, 1);
    } finally {
      stop();
    }
  });

  test('closes nothing once stopped', () => {
    const window = new EventTarget();
    const { menu, stop } = open(window, { onScroll: true });
    stop();
    window.dispatchEvent(keyDown('Escape'));
    window.dispatchEvent(new Event('blur'));
    window.dispatchEvent(new Event('wheel'));
    window.dispatchEvent(pointerDown(element('elsewhere')));
    assert.strictEqual(menu.closed, 0);
  });
});
