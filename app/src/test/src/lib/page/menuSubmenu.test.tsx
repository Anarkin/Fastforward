import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test } from 'vitest';
import { plainFilter } from '../../../helpers/filters';
import { MenuItems } from '../../../../lib/page/menuItems';
import { defaultScrolling } from '../../../../lib/page/scrollSettings';
import { noop } from '../../../helpers/fixtures';

const rectOf = (
  left: number,
  top: number,
  width: number,
  height: number,
): DOMRect => ({
  left,
  top,
  right: left + width,
  bottom: top + height,
  width,
  height,
  x: left,
  y: top,
  toJSON: () => ({}),
});

suite('Submenu scroll and filter lifecycle', () => {
  test('repositions an open submenu when its parent menu scrolls and clears stale submenu state when filtering removes it', async () => {
    const dom = new JSDOM('<!doctype html><main class="menu"></main>');
    Object.assign(dom.window, { innerWidth: 800, innerHeight: 400 });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      MutationObserver: dom.window.MutationObserver,
      ResizeObserver: class {
        observe() {}
        disconnect() {}
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      let entryTop = 100;
      dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
        if (this.classList.contains('menu-entry')) {
          return rectOf(100, entryTop, 160, 20);
        }
        if (this.classList.contains('submenu')) {
          return rectOf(0, 0, 120, 60);
        }
        return rectOf(0, 0, 120, 20);
      };
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      const fullItems = [
        { label: 'Actions', submenu: [{ label: 'Run', onClick: noop }] },
        { label: 'Checkout', onClick: noop },
      ];
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={fullItems}
            onClose={noop}
          />,
        );
      });
      const trigger = main.querySelector<HTMLButtonElement>('.menu-item');
      assert.ok(trigger);
      await act(async () => {
        trigger.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true, detail: 0 }),
        );
      });
      const submenu = main.querySelector<HTMLElement>('.submenu');
      assert.ok(submenu);
      assert.strictEqual(submenu.style.top, '100px');

      entryTop = 60;
      await act(async () => {
        main.dispatchEvent(new dom.window.Event('scroll'));
      });
      assert.strictEqual(submenu.style.top, '60px');

      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={[{ label: 'Checkout', onClick: noop }]}
            filter={plainFilter('check')}
            onClose={noop}
          />,
        );
      });
      assert.strictEqual(main.querySelector('.submenu'), null);

      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={fullItems}
            onClose={noop}
          />,
        );
      });
      assert.strictEqual(main.querySelector('.submenu'), null);

      const twoSubmenus = [
        { label: 'First', submenu: [{ label: 'One', onClick: noop }] },
        { label: 'Second', submenu: [{ label: 'Two', onClick: noop }] },
      ];
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={twoSubmenus}
            onClose={noop}
          />,
        );
      });
      const buttons = () => [
        ...main.querySelectorAll<HTMLButtonElement>(
          ':scope > .menu-entry > .menu-item',
        ),
      ];
      await act(async () => {
        buttons()[0]?.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true, detail: 0 }),
        );
      });
      assert.strictEqual(
        main.querySelector('.submenu .menu-item')?.textContent,
        'One',
      );
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={twoSubmenus}
            onClose={noop}
          />,
        );
      });
      await act(async () => {
        buttons()[1]?.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true, detail: 0 }),
        );
      });
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={twoSubmenus}
            onClose={noop}
          />,
        );
      });
      assert.strictEqual(
        main.querySelector('.submenu .menu-item')?.textContent,
        'Two',
      );

      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={twoSubmenus.slice(1)}
            onClose={noop}
          />,
        );
      });
      assert.strictEqual(main.querySelector('.submenu'), null);

      const shifted = [
        { label: 'Alpha', submenu: [{ label: 'A1', onClick: noop }] },
        { label: 'Beta', submenu: [{ label: 'B1', onClick: noop }] },
      ];
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={shifted}
            onClose={noop}
          />,
        );
      });
      await act(async () => {
        buttons()[0]?.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true, detail: 0 }),
        );
      });
      assert.strictEqual(
        main.querySelector('.submenu .menu-item')?.textContent,
        'A1',
      );
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={shifted.slice(1)}
            onClose={noop}
          />,
        );
      });
      assert.strictEqual(main.querySelector('.submenu'), null);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
