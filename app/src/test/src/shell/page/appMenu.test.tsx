import { brand } from '../../../../lib/shared/brand';
import * as assert from 'node:assert';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import type { UpdateStatus } from '../../../../shell/shared/protocol';
import { updateLabel } from '../../../../shell/page/updateLabel';
import { AppMenu } from '../../../../shell/page/appMenu';
import { createShellStore } from '../../../../shell/page/store';
import type { ContextMenuItem } from '../../../../lib/page/contextMenuItem';
import { cascaded } from '../../../helpers/cascade';
import { withStores, renderedBy } from '../../../helpers/componentFixtures';
import { allWithClass, rendered } from '../../../helpers/markup';

function menuOf(
  update: UpdateStatus,
  picked: string[],
  installsCommand = false,
): { items: readonly ContextMenuItem[]; marked: boolean } {
  const shell = createShellStore(
    (message) => {
      const named: Partial<Record<string, string>> = {
        openSettings: 'settings',
        openDefaultSettings: 'defaults',
        checkForUpdates: 'check',
        installUpdate: 'install',
        installTerminalCommand: 'command',
        newWindow: 'window',
        quitApp: 'quit',
      };
      const name = named[message.type];
      if (name !== undefined) {
        picked.push(name);
      }
    },
    { update, installsCommand },
  );
  shell.subscribe((state, before) => {
    for (const popup of state.popups) {
      if (!before.popups.includes(popup)) {
        picked.push(popup);
      }
    }
  });
  const menu = renderedBy(AppMenu, {}, { shell });
  assert.ok(
    isValidElement<{ items: readonly ContextMenuItem[]; marked: boolean }>(
      menu,
    ),
  );
  return menu.props;
}

suite('App menu', () => {
  test('offers a new window, then opening the settings files, then checking for updates, then the shortcuts and the About, then Quit, each in a group of its own', () => {
    const picked: string[] = [];
    const { items } = menuOf({ kind: 'idle' }, picked);
    assert.deepStrictEqual(
      items.map((item) => ('separator' in item ? '-' : item.label)),
      [
        'New Window',
        '-',
        'Open Default Settings',
        'Open User Settings',
        '-',
        'Check for Updates',
        '-',
        'Shortcuts',
        'About',
        '-',
        'Quit',
      ],
    );
    for (const item of items) {
      if (!('separator' in item)) {
        item.onClick?.();
      }
    }
    assert.deepStrictEqual(picked, [
      'window',
      'defaults',
      'settings',
      'check',
      'shortcuts',
      'about',
      'quit',
    ]);
  });

  test('offers installing the command before the shortcuts where the app installs it itself, on macOS and from an AppImage', () => {
    const picked: string[] = [];
    const { items: all } = menuOf({ kind: 'idle' }, picked, true);
    assert.deepStrictEqual(
      all.map((item) => ('separator' in item ? '-' : item.label)).slice(-6),
      [
        '-',
        `Install the ${brand.command} Command`,
        'Shortcuts',
        'About',
        '-',
        'Quit',
      ],
    );
    const items = all.flatMap((item) => ('separator' in item ? [] : [item]));
    items
      .find((item) => item.label === `Install the ${brand.command} Command`)
      ?.onClick?.();
    assert.deepStrictEqual(picked, ['command']);
  });

  test("opens from the app's icon, as the menu of the whole app, named Settings for a screen reader with no tooltip, as the icon is the app's own", () => {
    const html = renderToStaticMarkup(withStores(<AppMenu />));
    assert.match(
      html,
      /^<div class="menu-button"><button [^>]*aria-label="Settings"[^>]*><svg class="title-bar-icon"[^]*<\/svg><\/button><\/div>$/,
    );
    assert.doesNotMatch(html, /data-tip=/);
  });

  test('drops its menu to the right, from the left end of the tab row, opening its submenus on the window, where the page places them beside their item, so no menu that scrolls cuts them off', () => {
    const bar = rendered(
      <nav className="tabs">
        <div className="menu-button">
          <div className="menu">
            <div className="menu submenu" />
          </div>
        </div>
      </nav>,
    );
    const [menu, submenu] = allWithClass(bar, 'menu');
    assert.deepStrictEqual(
      [cascaded(menu, 'left'), cascaded(menu, 'right')],
      ['0', 'auto'],
    );
    assert.deepStrictEqual(
      [cascaded(submenu, 'position'), cascaded(submenu, 'right')],
      ['fixed', 'auto'],
    );
  });

  test('names the update item after how far updating got', () => {
    assert.deepStrictEqual(
      (
        [
          { kind: 'idle' },
          { kind: 'checking' },
          { kind: 'upToDate' },
          { kind: 'downloading', version: '7.0.0', percent: 42 },
          { kind: 'failed' },
          { kind: 'ready', version: '7.0.0' },
          { kind: 'available', version: '7.0.0' },
        ] as const
      ).map(updateLabel),
      [
        'Check for Updates',
        'Check for Updates (checking...)',
        'Check for Updates (up to date)',
        'Check for Updates (downloading 7.0.0, 42%)',
        'Check for Updates (failed)',
        'Restart to Update to 7.0.0',
        'Download 7.0.0',
      ],
    );
  });

  test('checks for updates from its menu until one is ready, then installs it from there, marking the menu button', () => {
    for (const [update, action, marked] of [
      [{ kind: 'downloading', version: '7.0.0', percent: 42 }, 'check', false],
      [{ kind: 'ready', version: '7.0.0' }, 'install', true],
      [{ kind: 'available', version: '7.0.0' }, 'install', true],
    ] as const) {
      const picked: string[] = [];
      const menu = menuOf(update, picked);
      assert.strictEqual(menu.marked, marked);
      const item = menu.items.find(
        (entry) =>
          !('separator' in entry) && entry.label === updateLabel(update),
      );
      assert.ok(item && !('separator' in item));
      item.onClick?.();
      assert.deepStrictEqual(picked, [action]);
    }
  });
});
