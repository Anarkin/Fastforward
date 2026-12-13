import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ToolId } from '../../../../shell/shared/tools';
import { strings } from '../../../../lib/shared/strings';
import { noop } from '../../../helpers/fixtures';
import { newTabItems, tabMenuItems } from '../../../../shell/page/tabMenus';

suite('Menu of the + button', () => {
  test('offers every tool that starts without a file in the + menu, in the order of the Shortcuts window, by name, with its icon, as a submenu where the tool gives one, or opening a new tab of it', () => {
    const opened: ToolId[] = [];
    const recent = [{ label: 'main', onClick: noop }];
    const items = newTabItems({ git: recent }, (tool) => opened.push(tool));
    assert.deepStrictEqual(
      items.map((item) => ('label' in item ? item.label : undefined)),
      [
        strings.tools.terminal,
        strings.tools.commander,
        strings.tools.git,
        strings.tools.editor,
        strings.tools.canvas,
        strings.tools.http,
        strings.tools.paint,
        strings.tools.settings,
      ],
    );
    const [, files, git] = items;
    assert.ok(git && 'label' in git && files && 'label' in files);
    assert.strictEqual(git.submenu, recent);
    assert.ok(
      items.every((item) => 'label' in item && item.icon !== undefined),
    );
    for (const item of items) {
      if ('label' in item) {
        item.onClick?.();
      }
    }
    assert.deepStrictEqual(opened, [
      'terminal',
      'commander',
      'editor',
      'canvas',
      'http',
      'paint',
      'settings',
    ]);
  });
});

suite('Menu of a tab', () => {
  test('offers pinning first, then moves the tab to a new window unless it is the only tab of its window, or into another window named after the tab it shows', () => {
    const pinned: (readonly [string, boolean])[] = [];
    const moved: (readonly [string, string | undefined])[] = [];
    const pin = (tab: string, value: boolean) => pinned.push([tab, value]);
    const move = (tab: string, window?: string) => moved.push([tab, window]);
    const items = tabMenuItems(
      '4',
      false,
      false,
      [
        { id: '2', name: 'repo' },
        { id: '3', name: strings.tabs.noTabWindow },
      ],
      pin,
      move,
    );
    assert.deepStrictEqual(
      items.map((item) =>
        'separator' in item
          ? '-'
          : [
              item.label,
              item.disabled === true,
              item.submenu?.map((each) =>
                'separator' in each ? '-' : each.label,
              ),
            ],
      ),
      [
        ['Pin', false, undefined],
        ['Move to New Window', false, undefined],
        ['Move to Window', false, ['repo', 'Window with no tab']],
      ],
    );
    for (const item of items) {
      if (!('separator' in item)) {
        item.onClick?.();
        for (const each of item.submenu ?? []) {
          if (!('separator' in each)) {
            each.onClick?.();
          }
        }
      }
    }
    assert.deepStrictEqual(pinned, [['4', true]]);
    assert.deepStrictEqual(moved, [
      ['4', undefined],
      ['4', '2'],
      ['4', '3'],
    ]);
  });

  test('offers unpinning first for a pinned tab, disables Move to Window while there is no other window, and disables Move to New Window for the only tab of a window', () => {
    const pinned: (readonly [string, boolean])[] = [];
    const [unpin, only, other, ...rest] = tabMenuItems(
      '1',
      true,
      true,
      [],
      (tab, value) => pinned.push([tab, value]),
      () => 0,
    );
    assert.ok(unpin && !('separator' in unpin));
    assert.strictEqual(unpin.label, 'Unpin');
    unpin.onClick?.();
    assert.deepStrictEqual(pinned, [['1', false]]);
    assert.ok(only && !('separator' in only));
    assert.strictEqual(only.disabled, true);
    assert.ok(other && !('separator' in other));
    assert.strictEqual(other.label, strings.tabs.moveToWindow);
    assert.strictEqual(other.disabled, true);
    assert.deepStrictEqual(other.submenu, []);
    assert.deepStrictEqual(rest, []);
  });
});
