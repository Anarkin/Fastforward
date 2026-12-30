import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { SearchBar } from '../../../../lib/page/searchBar';
import { plainSearch } from '../../../../lib/shared/searchOptions';
import { ContextMenu } from '../../../../shell/page/contextMenu';
import { MenuButton } from '../../../../lib/page/menu';
import { defaultScrolling } from '../../../../lib/page/scrollSettings';
import { cascaded } from '../../../helpers/cascade';
import {
  ContextMenuShown,
  NoticesShown,
  ShortcutsPopupShown,
  TabBarShown,
} from '../../../helpers/styleFixtures';
import {
  noop,
  looks,
  looksAlike,
  bodyVariable,
  lengthOf,
  layer,
  hovered,
  focused,
  unwrapped,
} from './stylesheetFixtures';
import { popupOf, scrollbarCover } from '../../../helpers/styleMarkup';
import { allWithClass, rendered, withClass } from '../../../helpers/markup';

const zIndexOf = (className: string) =>
  Number(cascaded(rendered(<div className={className} />), 'z-index'));

suite('Style', () => {
  test('keeps every menu from dragging the window where it reaches over the tab row, which does, as the first item of a tall submenu pushed up to the top of the window took no pointer there and never opened its own submenu', () => {
    for (const className of [
      'menu',
      'menu context-menu scrolls',
      'menu submenu scrolls',
      'menu filtered-menu',
    ]) {
      assert.strictEqual(
        cascaded(
          withClass(rendered(<div className={className} />), 'menu'),
          '-webkit-app-region',
        ),
        'no-drag',
        className,
      );
    }
  });

  test('starts the labels of every menu alike, leaving the same room before each for an icon, a check or nothing, as an item without an icon started further left than those with one', () => {
    const menu = rendered(
      <ContextMenu
        menu={{
          x: 0,
          y: 0,
          items: [
            {
              label: 'New',
              icon: 'terminal',
              onClick: noop,
            },
            { label: 'Group by Color', checked: true, onClick: noop },
            { label: 'Details', checked: false, onClick: noop },
            { separator: true },
            { label: '...', onClick: noop },
            { label: 'Git', submenu: [{ label: 'Open...', onClick: noop }] },
          ],
        }}
        onClose={noop}
      />,
    );
    const widths = allWithClass(menu, 'menu-check').map((check) =>
      cascaded(check, 'width'),
    );

    assert.strictEqual(widths.length, 5);
    assert.deepStrictEqual(new Set(widths), new Set(['24px']));
  });

  test('starts the label of an item with a submenu where the others start, keeping its gap only before the arrow', () => {
    const menu = rendered(
      <ContextMenu
        menu={{
          x: 0,
          y: 0,
          items: [
            { label: 'Checkout', submenu: [{ label: 'main', onClick: noop }] },
          ],
        }}
        onClose={noop}
      />,
    );
    looks(withClass(menu, 'menu-item', 'has-submenu'), { gap: undefined });
    const arrow = withClass(menu, 'submenu-arrow');
    looks(arrow, { 'margin-left': 'auto' });
    assert.ok(lengthOf(cascaded(arrow, 'padding-left')) > 0);
  });

  test('pushes a trailing note to the right edge of its item in the muted color with breathing room before it, keeping any submenu arrow flush beside it', () => {
    const menu = rendered(
      <ContextMenu
        menu={{
          x: 0,
          y: 0,
          items: [
            {
              label: '2560 × 1440',
              note: 'Larger than display',
              onClick: noop,
            },
            {
              label: 'More',
              note: 'Hint',
              submenu: [{ label: 'One', onClick: noop }],
            },
          ],
        }}
        onClose={noop}
      />,
    );
    const [plain, sub] = allWithClass(menu, 'menu-item');
    looks(plain, { display: 'flex', 'align-items': 'center' });
    const note = withClass(plain, 'menu-note');
    looks(note, {
      'margin-left': 'auto',
      color: 'var(--muted-foreground)',
    });
    assert.ok(lengthOf(cascaded(note, 'padding-left')) > 0);
    looks(withClass(sub, 'submenu-arrow'), { 'margin-left': '0' });
    looks(
      withClass(
        rendered(
          <ContextMenu
            menu={{
              x: 0,
              y: 0,
              items: [{ label: '800 × 600 px', details: ['1'], onClick: noop }],
            }}
            onClose={noop}
          />,
        ),
        'menu-detail',
      ),
      { 'font-variant-numeric': 'tabular-nums' },
    );
  });

  test('draws the line between groups of a menu as a border, which Chromium keeps a whole number of screen pixels thick wherever it falls, as a box a pixel tall came out one or two thick at 125%, in a gap one item tall, so the items of a menu stay on whole rows level with those of its submenus', () => {
    const menu = rendered(
      <ContextMenu
        menu={{
          x: 0,
          y: 0,
          items: [
            { label: 'Browse...', onClick: noop },
            { separator: true },
            { label: 'app', onClick: noop },
          ],
        }}
        onClose={noop}
      />,
    );
    const separator = withClass(menu, 'menu-separator');
    looks(separator, {
      height: 'var(--menu-item-height)',
      background: undefined,
    });
    looks(
      separator,
      { 'border-top': '1px solid var(--color-border)' },
      { pseudoElement: '::before' },
    );
  });

  test("puts a removable item's X at the right end of its entry, a square as tall as the line of the menu, rounded like a tab's X and shown only on hovering or reaching the entry, keeping the label clear of it", () => {
    const menu = rendered(
      <ContextMenu
        menu={{
          x: 0,
          y: 0,
          items: [{ label: 'app', onRemove: noop, removeTitle: 'Remove app' }],
        }}
        onClose={noop}
      />,
    );
    const entry = withClass(menu, 'menu-entry');
    const remove = withClass(menu, 'menu-remove');
    const tabClose = withClass(rendered(<TabBarShown />), 'tab-close');
    looks(
      remove,
      Object.fromEntries(
        ['border-radius'].map((property) => [
          property,
          cascaded(tabClose, property),
        ]),
      ),
    );
    looks(remove, {
      position: 'absolute',
      top: '0',
      right: '0',
      width: 'var(--menu-item-height)',
      height: 'var(--menu-item-height)',
      visibility: 'hidden',
    });
    looks(remove, { visibility: undefined }, { hover: entry });
    looks(
      remove,
      { visibility: undefined },
      { focus: withClass(menu, 'menu-item') },
    );
    looks(remove, { background: 'var(--hover-background)' }, hovered);
    looks(withClass(menu, 'menu-item'), {
      'padding-right': 'calc(var(--menu-item-height) + var(--bar-space))',
    });
  });

  test('draws a menu like the other popups, its separators in the border color and the item under the pointer like a selected row', () => {
    for (const menu of [rendered(<ContextMenuShown />)]) {
      looks(menu, {
        background: 'var(--color-panel-background)',
        'box-shadow': 'var(--popup-drop)',
        border: 'var(--popup-line) solid var(--popup-edge-color)',
      });
    }
    looks(
      withClass(rendered(<ContextMenuShown />), 'menu-separator'),
      { 'border-top': '1px solid var(--color-border)' },
      { pseudoElement: '::before' },
    );
    looks(
      withClass(rendered(<ContextMenuShown />), 'menu-item'),
      { background: 'var(--selection-background)' },
      hovered,
    );
  });

  test('makes a menu with a filter at least 260 px wide, so what is typed stays readable beside its counter and toggles however narrow its items are', () => {
    looks(rendered(<div className="menu filtered-menu" />), {
      'min-width': '260px',
    });
  });

  test("stands the filter of a filtered menu atop it as it scrolls, its box one item tall with the room of the menu's padding above it and none below, the edge of the menu a border outside it that it cannot cover", () => {
    const menu = rendered(
      <div className="menu filtered-menu">
        <SearchBar
          font="proportional"
          compact
          query=""
          options={plainSearch}
          found={{ current: 0, matches: 0 }}
          onQuery={noop}
          onOptions={noop}
        />
      </div>,
    );
    assert.strictEqual(
      unwrapped(cascaded(menu, '--menu-search-height')),
      'calc(var(--menu-item-height) + var(--menu-padding))',
    );
    looks(withClass(menu, 'search-bar'), {
      position: 'sticky',
      top: '0',
      height: 'var(--menu-search-height)',
      padding: 'var(--menu-padding) 0 0',
      background: 'var(--color-panel-background)',
    });
    looks(withClass(menu, 'search-box'), {
      '--search-height': 'var(--menu-item-height)',
    });
  });

  test('scrolls a submenu taller than the window, which lists every ref at a commit', () => {
    looks(rendered(<div className="menu submenu" />), {
      'box-sizing': 'border-box',
      'max-height': '100vh',
      'overflow-y': 'auto',
    });
  });

  test('snaps a menu scrolled to whole rows below its padding rather than at its edge, so its rows stay level with those of the menu that opened it however far it scrolls', () => {
    looks(rendered(<div className="menu submenu" />), {
      'scroll-padding-top': 'var(--menu-padding)',
    });
  });

  test('lines the first item of a submenu up with the item that opens it, the page lifting the submenu by its padding and its edge, which it reads from the menu as drawn', () => {
    const submenu = rendered(<div className="menu submenu" />);
    looks(submenu, {
      padding: 'var(--menu-padding)',
      border: 'var(--popup-line) solid var(--popup-edge-color)',
    });
    assert.strictEqual(cascaded(submenu, '--menu-padding'), 'var(--space)');
    assert.strictEqual(lengthOf(cascaded(submenu, '--menu-padding')), 4);
  });

  test('highlights no disabled menu item on hover, whose text would vanish in the selection color', () => {
    const [enabled, disabled] = allWithClass(
      rendered(<ContextMenuShown />),
      'menu-item',
    );
    assert.ok(disabled.attributes.has('disabled'));
    looks(enabled, { color: 'var(--color-foreground)' }, hovered);
    for (const states of [hovered, focused]) {
      looksAlike(disabled, ['color', 'background'], states);
    }
  });

  test('highlights the menu item the keys are on like the one under the pointer, without an outline', () => {
    const [item] = allWithClass(rendered(<ContextMenuShown />), 'menu-item');
    looksAlike(item, ['color', 'background'], focused, hovered);
    assert.notStrictEqual(
      cascaded(item, 'background', focused),
      cascaded(item, 'background'),
    );
    for (const states of [{}, focused]) {
      looks(item, { outline: 'none' }, states);
    }
  });

  test('edges a menu, a notice and a tooltip alike, 2 pixels rounded down to whole device pixels in the muted color of the text mixed onto the panel, opaque so it looks alike over any ground, while framing modal windows with the subtler hairline and shadow of a window', () => {
    assert.strictEqual(
      bodyVariable('popup-edge'),
      'round(down, 2px, var(--device-pixel, 1px))',
    );
    assert.strictEqual(
      bodyVariable('popup-shadow'),
      'inset 0 0 0 var(--popup-edge) var(--popup-edge-color), var(--popup-drop)',
    );
    assert.strictEqual(
      bodyVariable('popup-drop-far'),
      'light-dark(rgba(0, 0, 0, 0.22), rgba(0, 0, 0, 0.72))',
    );
    assert.strictEqual(
      bodyVariable('popup-drop-near'),
      'light-dark(rgba(0, 0, 0, 0.16), rgba(0, 0, 0, 0.58))',
    );
    assert.strictEqual(
      bodyVariable('popup-drop-ring'),
      'light-dark(transparent, rgba(0, 0, 0, 0.6))',
    );
    assert.strictEqual(
      bodyVariable('window-edge-color'),
      'color-mix( in srgb, var(--color-foreground) 14%, var(--color-background) )',
    );
    assert.strictEqual(
      bodyVariable('window-shadow'),
      'inset 0 0 0 var(--hairline) var(--window-edge-color), var(--popup-drop)',
    );
    looks(rendered(<ContextMenuShown />), {
      '--popup-line': 'var(--popup-edge)',
      border: 'var(--popup-line) solid var(--popup-edge-color)',
      'box-shadow': 'var(--popup-drop)',
    });
    looks(withClass(rendered(<NoticesShown />), 'notice'), {
      'box-shadow': 'var(--popup-shadow)',
      border: undefined,
    });
    const dialog = popupOf(<ShortcutsPopupShown />);
    looks(dialog, {
      'box-shadow': 'var(--window-shadow)',
      border: undefined,
      padding: 'var(--tabs-top) var(--gutter-width) var(--gutter-width)',
    });
    looks(
      dialog,
      {
        content: undefined,
        'box-shadow': undefined,
      },
      { pseudoElement: '::after' },
    );
  });

  test('keeps every context menu within the window, scrolling one taller than it even when it opens fixed submenus, and keeps a filtered context menu capped at its filter height', () => {
    looks(withClass(rendered(<ContextMenuShown />), 'context-menu'), {
      'box-sizing': 'border-box',
      'max-height': '100vh',
      'overflow-y': 'auto',
    });
    looks(
      withClass(
        rendered(
          <ContextMenu
            menu={{
              x: 0,
              y: 0,
              items: [{ label: 'Bookmark', submenu: [{ label: 'main' }] }],
            }}
            onClose={noop}
          />,
        ),
        'context-menu',
      ),
      {
        'box-sizing': 'border-box',
        'max-height': '100vh',
        'overflow-y': 'auto',
      },
    );
    looks(
      withClass(
        rendered(
          <ContextMenu
            menu={{
              x: 0,
              y: 0,
              filtered: true,
              items: [{ label: 'Bookmark', submenu: [{ label: 'main' }] }],
            }}
            onClose={noop}
          />,
        ),
        'context-menu',
      ),
      {
        'box-sizing': 'border-box',
        'max-height': 'min(480px, 70vh)',
        'overflow-y': 'auto',
      },
    );
  });

  test('draws a menu, a context menu and so their submenus over the notices, which take the pointer only on a notice, and both over the overlay scrollbars of the lists under them', () => {
    assert.strictEqual(
      cascaded(rendered(<ContextMenuShown />), 'position'),
      'fixed',
    );
    assert.ok(
      layer(rendered(<ContextMenuShown />)) > layer(rendered(<NoticesShown />)),
    );
    assert.ok(layer(scrollbarCover()) < layer(rendered(<ContextMenuShown />)));
    looks(rendered(<NoticesShown />), { 'pointer-events': 'none' });
    looks(withClass(rendered(<NoticesShown />), 'notice'), {
      'pointer-events': 'auto',
    });
  });

  test('writes the choice shown on a dropdown button in the font size of the settings, as the text around it', () => {
    const button = withClass(
      rendered(
        <MenuButton
          scrolling={defaultScrolling}
          title="Encoding"
          label="UTF-8"
          items={[]}
        />,
      ),
      'menu-button-trigger',
    );
    assert.strictEqual(cascaded(button, 'font'), 'inherit');
    assert.strictEqual(
      cascaded(withClass(button, 'menu-button-label'), 'font-size'),
      undefined,
    );
  });

  test('draws the menu of a part of a path over the dialogs, their scrollbars and the other menus, as a part in a dialog or a menu opens it over them', () => {
    const pathMenu = zIndexOf('menu context-menu path-menu');
    assert.ok(pathMenu > zIndexOf('backdrop') + 1, String(pathMenu));
    assert.ok(pathMenu > zIndexOf('menu context-menu'), String(pathMenu));
  });
});
