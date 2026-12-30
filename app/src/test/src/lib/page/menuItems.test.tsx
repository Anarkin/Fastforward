import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { plainFilter } from '../../../helpers/filters';
import { onMenuKeyDown } from '../../../../lib/page/menuControls';
import { MenuItems } from '../../../../lib/page/menuItems';
import { defaultScrolling } from '../../../../lib/page/scrollSettings';
import { SubmenuIcon } from '../../../../lib/page/icons';
import { noop } from '../../../helpers/fixtures';
import { renderedBy } from '../../../helpers/componentFixtures';
import { tagsWith } from '../../../helpers/markup';
import { named, sentence } from '../../../../lib/shared/sentences';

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

async function mounted(
  items: Parameters<typeof MenuItems>[0]['items'],
  onClose: () => void,
  check: (main: HTMLElement, window: JSDOM['window']) => Promise<void> | void,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main class="menu"></main>');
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
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    await act(async () => {
      root.render(
        <MenuItems
          scrolling={defaultScrolling}
          items={items}
          onClose={onClose}
        />,
      );
    });
    await check(main, dom.window);
    await act(async () => {
      root.unmount();
    });
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Menu items', () => {
  test('draws the details of an item before its label, each in a column of its own, marking the words of the filter in them too', () => {
    const document = new JSDOM(
      renderToStaticMarkup(
        <MenuItems
          scrolling={defaultScrolling}
          items={[
            { label: 'docs: one', details: ['917d84c', '2026-10-12 01:44'] },
          ]}
          filter={plainFilter('917d')}
          onClose={noop}
        />,
      ),
    ).window.document;
    const item = document.querySelector('.menu-item');
    assert.deepStrictEqual(
      [...(item?.children ?? [])].map((child) => [
        child.className,
        child.textContent,
      ]),
      [
        ['menu-check', ''],
        ['menu-detail', '917d84c'],
        ['menu-detail', '2026-10-12 01:44'],
        ['', 'docs: one'],
      ].filter(([className]) => className !== ''),
    );
    assert.strictEqual(
      item?.querySelector('.menu-detail .match')?.textContent,
      '917d',
    );
  });

  test('draws a note after the label on the right and marks filter matches in it too', () => {
    const document = new JSDOM(
      renderToStaticMarkup(
        <MenuItems
          scrolling={defaultScrolling}
          items={[
            {
              label: '2560 × 1440',
              details: ['9'],
              note: 'Larger than display',
            },
          ]}
          filter={plainFilter('larger')}
          onClose={noop}
        />,
      ),
    ).window.document;
    const item = document.querySelector('.menu-item');
    assert.ok(item?.classList.contains('has-note'));
    assert.deepStrictEqual(
      [...(item?.children ?? [])].map((child) => [
        child.className,
        child.textContent,
      ]),
      [
        ['menu-check', ''],
        ['menu-detail', '9'],
        ['menu-note', 'Larger than display'],
      ],
    );
    assert.strictEqual(
      item?.querySelector('.menu-note .match')?.textContent,
      'Larger',
    );
    assert.strictEqual(item?.lastElementChild?.className, 'menu-note');
  });

  test('renders custom item content between details and trailing note when provided', () => {
    const document = new JSDOM(
      renderToStaticMarkup(
        <MenuItems
          scrolling={defaultScrolling}
          items={[
            {
              label: 'plain fallback label',
              content: (
                <span className="custom-content">
                  <span>800</span> × <span>600</span> px
                </span>
              ),
              details: ['1'],
              note: 'Hint',
            },
          ]}
          onClose={noop}
        />,
      ),
    ).window.document;
    const item = document.querySelector('.menu-item');
    assert.strictEqual(item?.textContent, '1800 × 600 pxHint');
    assert.deepStrictEqual(
      [...(item?.children ?? [])].map((child) => [
        child.className,
        child.textContent,
      ]),
      [
        ['menu-check', ''],
        ['menu-detail', '1'],
        ['custom-content', '800 × 600 px'],
        ['menu-note', 'Hint'],
      ],
    );
  });

  test('marks every word of the filter wherever the label of an item shows it, in a name or a sentence too, in the yellow of every filter, and nothing found only in the keywords of an item', () => {
    const document = new JSDOM(
      renderToStaticMarkup(
        <MenuItems
          scrolling={defaultScrolling}
          items={[
            { label: 'UTF-8' },
            { label: 'Auto: UTF-8, utf' },
            { label: 'Latin', keywords: 'utf' },
            { label: 'C:\\utf-data', path: true },
            {
              label: 'UTF-8, from tools.editor.charset in the settings',
              sentence: sentence`UTF-8, from ${named('tools.editor.charset')} in the settings`,
            },
          ]}
          filter={plainFilter('utf charset')}
          onClose={noop}
        />,
      ),
    ).window.document;

    assert.deepStrictEqual(
      [...document.querySelectorAll('.menu-item')].map((item) =>
        [...item.querySelectorAll('mark.match')].map(
          (mark) => mark.textContent,
        ),
      ),
      [['UTF'], ['UTF', 'utf'], [], ['utf'], ['UTF', 'charset']],
    );
    assert.strictEqual(
      document.querySelectorAll('.menu-item')[3].textContent,
      'C:\\utf-data',
    );
  });

  test('sets an item whose label is a name, as a folder or a drive, apart as a name, and the others in the words of the menu', () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          { label: 'C:\\', path: true },
          { label: 'Open', onClick: () => undefined },
        ]}
        onClose={() => undefined}
      />,
    );
    assert.deepStrictEqual(
      [...html.matchAll(/<code class="name named-path">(.*?)<\/code>/g)].map(
        ([, inner]) => inner.replaceAll(/<[^>]*>/g, ''),
      ),
      ['C:\\'],
    );
    assert.match(html, />Open</);
  });

  test('strikes a struck item through with one line across its whole label, its names in monospace too, rather than by the line of each font, which stood at another height in a name and skipped some names', () => {
    const struck = sentence`No ${named('tab_width')} here`;
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          { label: 'a', sentence: struck, struck: true, disabled: true },
          { label: 'b', sentence: struck, disabled: true },
        ]}
        onClose={() => undefined}
      />,
    );
    assert.deepStrictEqual(
      [...html.matchAll(/<span class="menu-struck">(.*?)<\/span><\/button>/g)]
        .map(([, inner]) => inner.replaceAll(/<[^>]*>/g, ''))
        .map((text) => text.trim()),
      ['No tab_width here'],
    );
  });

  test('keys items apart that have the same label', () => {
    const items = renderedBy(MenuItems, {
      scrolling: defaultScrolling,
      items: [
        { label: 'v1', onClick: noop },
        { separator: true },
        { label: 'v1', onClick: noop },
      ],
      onClose: noop,
    });
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(items));
    const keys = items.props.children.map((item) => item.key);
    assert.strictEqual(new Set(keys).size, 3);
  });

  test("points to a submenu with the icon set's chevron, as the other icons are drawn, rather than a character of the font", () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[{ label: 'sub', submenu: [{ label: 'x', onClick: noop }] }]}
        onClose={noop}
      />,
    );
    assert.ok(
      html.includes(
        `<span class="submenu-arrow">${renderToStaticMarkup(<SubmenuIcon />)}</span>`,
      ),
    );
  });

  test('runs the item of the access key pressed, as the drive of its letter, closing the menu', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      Element: dom.window.Element,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const log: string[] = [];
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        root.render(
          <div className="menu" onKeyDown={(event) => onMenuKeyDown(event)}>
            <MenuItems
              scrolling={defaultScrolling}
              items={[
                { label: 'C:', accessKey: 'C', onClick: () => log.push('C') },
                { label: 'D:', accessKey: 'D', onClick: () => log.push('D') },
              ]}
              onClose={() => log.push('close')}
            />
          </div>,
        );
      });
      const [first] = main.querySelectorAll('.menu-item');
      assert.ok(first);
      await act(async () => {
        first.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', { key: 'd', bubbles: true }),
        );
        first.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', { key: 'z', bubbles: true }),
        );
      });
      assert.deepStrictEqual(log, ['close', 'D']);
      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('keeps the item whose submenu is open marked while the focus is in the submenu, as Windows menus do', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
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
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={[
              { label: 'plain', onClick: noop },
              { label: 'sub', submenu: [{ label: 'x', onClick: noop }] },
            ]}
            onClose={noop}
          />,
        );
      });
      const [plain, parent] = main.querySelectorAll('.menu-item');
      assert.ok(plain && parent);
      assert.strictEqual(plain.getAttribute('aria-expanded'), null);
      assert.strictEqual(parent.getAttribute('aria-expanded'), 'false');
      await act(async () => {
        parent.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true, detail: 0 }),
        );
      });
      const opened = main.querySelector('.submenu .menu-item');
      assert.strictEqual(dom.window.document.activeElement, opened);
      assert.strictEqual(parent.getAttribute('aria-expanded'), 'true');
      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('opens the submenu of an item once it comes under the pointer, as the list scrolls under a still pointer too', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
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
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={[{ label: 'sub', submenu: [{ label: 'x', onClick: noop }] }]}
            onClose={noop}
          />,
        );
      });
      const item = main.querySelector('.menu-item');
      assert.ok(item);
      await act(async () => {
        item.dispatchEvent(
          new dom.window.MouseEvent('mouseover', { bubbles: true }),
        );
      });
      assert.ok(main.querySelector('.submenu'));
      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('runs a plain item and closes the menu, but keeps it open on a submenu', async () => {
    const log: string[] = [];
    await mounted(
      [
        { label: 'a', onClick: () => log.push('a') },
        { label: 'sub', submenu: [{ label: 'x', onClick: noop }] },
      ],
      () => log.push('close'),
      async (main, window) => {
        const [plain, sub] = main.querySelectorAll(
          ':scope > .menu-entry > .menu-item',
        );
        assert.ok(plain && sub);
        await act(async () => {
          plain.dispatchEvent(
            new window.MouseEvent('click', { bubbles: true, detail: 1 }),
          );
        });
        assert.deepStrictEqual(log, ['close', 'a']);
        await act(async () => {
          sub.dispatchEvent(
            new window.MouseEvent('click', { bubbles: true, detail: 1 }),
          );
        });
        assert.deepStrictEqual(log, ['close', 'a']);
      },
    );
  });

  test('takes the focus to the item under the pointer without scrolling the menu, so a menu gliding under a pointer at rest goes on to where it was going', async () => {
    const focused: (FocusOptions | undefined)[] = [];
    await mounted(
      [{ label: 'a', onClick: noop }],
      noop,
      async (main, window) => {
        const button = main.querySelector<HTMLButtonElement>('.menu-item');
        assert.ok(button);
        button.focus = (options?: FocusOptions) => {
          focused.push(options);
        };
        await act(async () => {
          button.dispatchEvent(
            new window.MouseEvent('mousemove', { bubbles: true }),
          );
        });
      },
    );
    assert.deepStrictEqual(focused, [{ preventScroll: true }]);
  });

  test('removes an item by its X or the Delete key, without running it or closing the menu, and keeps the focus in the menu', async () => {
    const log: string[] = [];
    await mounted(
      [
        {
          label: 'a',
          onClick: () => log.push('a'),
          onRemove: () => log.push('remove'),
          removeTitle: 'Remove a',
        },
      ],
      () => log.push('close'),
      async (main, window) => {
        const button = main.querySelector<HTMLButtonElement>('.menu-item');
        const remove = main.querySelector<HTMLButtonElement>('.menu-remove');
        assert.ok(button && remove);
        assert.strictEqual(remove.getAttribute('aria-label'), 'Remove a');
        assert.strictEqual(remove.getAttribute('data-tip'), null);
        const pressed = new window.MouseEvent('mousedown', {
          bubbles: true,
          cancelable: true,
        });
        await act(async () => {
          remove.dispatchEvent(pressed);
        });
        assert.ok(pressed.defaultPrevented);
        await act(async () => {
          remove.dispatchEvent(
            new window.MouseEvent('click', { bubbles: true }),
          );
        });
        for (const key of ['Delete', 'a']) {
          await act(async () => {
            button.dispatchEvent(
              new window.KeyboardEvent('keydown', {
                key,
                bubbles: true,
                cancelable: true,
              }),
            );
          });
        }
      },
    );
    assert.deepStrictEqual(log, ['remove', 'remove']);
    assert.doesNotMatch(
      renderToStaticMarkup(
        <MenuItems
          scrolling={defaultScrolling}
          items={[{ label: 'b', onClick: noop }]}
          onClose={noop}
        />,
      ),
      /menu-remove/,
    );
  });

  test('marks the items that are on with a check', () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          { label: 'main', checked: true, onClick: noop },
          { label: 'Collapse', checked: false, onClick: noop },
        ]}
        onClose={noop}
      />,
    );
    assert.match(
      html,
      /role="menuitemcheckbox" aria-checked="true"><span class="menu-check">✓<\/span>main/,
    );
    assert.match(
      html,
      /role="menuitemcheckbox" aria-checked="false"><span class="menu-check"><\/span>Collapse/,
    );
  });

  test('shows no key caps in a menu, as only the list of shortcuts names keys, telling the key that picks an item to assistive technology alone', () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          { label: 'C:\\Code', accessKey: '1', checked: true, onClick: noop },
          { label: 'D:\\', accessKey: 'D', onClick: noop },
          { label: 'Details', onClick: noop },
        ]}
        onClose={noop}
      />,
    );
    assert.doesNotMatch(html, /<kbd|menu-keys|shortcut-combo/);
    assert.match(html, /aria-keyshortcuts="1"/);
    assert.match(html, /aria-keyshortcuts="D"/);
  });

  test('leaves room for a check before every item, whether it can be checked or not, so the labels of every menu line up alike', () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          { label: 'Open', onClick: noop },
          { separator: true },
          { label: 'Collapse', checked: true, onClick: noop },
        ]}
        onClose={noop}
      />,
    );
    assert.match(
      html,
      /role="menuitem"><span class="menu-check"><\/span>Open<\/button>/,
    );
    assert.strictEqual(tagsWith(html, 'menu-check').length, 2);
    assert.strictEqual(tagsWith(html, 'menu-access-key').length, 0);
  });

  test('separates groups and greys out what cannot run', () => {
    const html = renderToStaticMarkup(
      <MenuItems
        scrolling={defaultScrolling}
        items={[
          { label: 'Copy', onClick: noop },
          { separator: true },
          { label: 'Checkout', disabled: true, onClick: noop },
        ]}
        onClose={noop}
      />,
    );
    assert.strictEqual(tagsWith(html, 'menu-separator').length, 1);
    assert.match(
      html,
      /role="menuitem"[^>]*disabled=""[^>]*><span class="menu-check"><\/span>Checkout/,
    );
  });

  test('keeps the chevron on a disabled submenu item without opening it on hover', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      Element: dom.window.Element,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main);
      await act(async () => {
        root.render(
          <div className="menu">
            <MenuItems
              scrolling={defaultScrolling}
              items={[{ label: 'Pull', disabled: true, submenu: [] }]}
              onClose={noop}
            />
          </div>,
        );
      });
      const entry = main.querySelector('.menu-entry');
      assert.ok(entry);
      assert.ok(entry.querySelector('.submenu-arrow'));
      await act(async () => {
        entry.dispatchEvent(
          new dom.window.MouseEvent('mouseover', { bubbles: true }),
        );
      });
      assert.strictEqual(main.querySelector('.submenu'), null);
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });

  test('lifts a filtered submenu by the padding and border above its search box so the box lines up with the item that opened it, and counts the search bar in its chrome when fitting whole rows', async () => {
    const dom = new JSDOM(
      '<!doctype html><head><style>.submenu { --menu-padding: 4px; --menu-margin: 4px; border: 2px solid black; }</style></head><main class="menu"></main>',
    );
    Object.assign(dom.window, { innerWidth: 800, innerHeight: 400 });
    const onResize = new Set<() => void>();
    const globals = {
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      MutationObserver: dom.window.MutationObserver,
      ResizeObserver: class {
        readonly #callback: () => void;
        constructor(callback: () => void) {
          this.#callback = callback;
          onResize.add(callback);
        }
        observe() {}
        disconnect() {
          onResize.delete(this.#callback);
        }
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      dom.window.HTMLElement.prototype.getBoundingClientRect = function () {
        if (this.classList.contains('menu-entry')) {
          return rectOf(100, 50, 160, 18);
        }
        if (this.classList.contains('submenu')) {
          return rectOf(0, 0, 260, 300);
        }
        if (this.classList.contains('search-bar')) {
          return rectOf(0, 0, 256, 22);
        }
        if (this.classList.contains('menu-item')) {
          return rectOf(0, 0, 256, 18);
        }
        return rectOf(0, 0, 0, 0);
      };
      Object.defineProperty(dom.window.HTMLElement.prototype, 'scrollHeight', {
        configurable: true,
        get() {
          return this.classList.contains('submenu')
            ? 26 + this.querySelectorAll('.menu-item').length * 18
            : 0;
        },
      });
      const root = createRoot(main);
      await act(async () => {
        root.render(
          <MenuItems
            scrolling={defaultScrolling}
            items={[
              {
                label: 'Branches',
                filtered: true,
                submenu: Array.from({ length: 12 }, (_, index) => ({
                  label: `branch-${index}`,
                  onClick: noop,
                })),
              },
            ]}
            onClose={noop}
          />,
        );
      });
      const trigger = main.querySelector('.menu-item');
      assert.ok(trigger);
      await act(async () => {
        trigger.dispatchEvent(
          new dom.window.MouseEvent('mouseover', { bubbles: true }),
        );
      });
      const submenu = main.querySelector<HTMLElement>('.submenu.filtered-menu');
      assert.ok(submenu);
      assert.strictEqual(submenu.style.left, '260px');
      assert.strictEqual(submenu.style.top, '44px');
      Object.assign(dom.window, { innerHeight: 200 });
      await act(async () => {
        for (const callback of onResize) {
          callback();
        }
      });
      assert.strictEqual(submenu.style.top, '8px');
      assert.strictEqual(submenu.style.maxHeight, '174px');

      const input = submenu.querySelector<HTMLInputElement>('input');
      assert.ok(input);
      const setInput = (value: string) => {
        Object.getOwnPropertyDescriptor(
          dom.window.HTMLInputElement.prototype,
          'value',
        )?.set?.call(input, value);
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      };
      Object.assign(dom.window, { innerHeight: 94 });
      await act(async () => {
        setInput('branch-11');
      });
      assert.strictEqual(submenu.style.top, '26px');
      assert.strictEqual(submenu.style.maxHeight, '64px');
      await act(async () => {
        setInput('');
      });
      assert.strictEqual(submenu.style.top, '8px');
      assert.strictEqual(submenu.style.maxHeight, '66px');
      await act(async () => root.unmount());
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
