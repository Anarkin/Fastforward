import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import { strings } from '../../../../../lib/shared/strings';
import { worktreeMenuItems } from '../../../../../tools/git/page/worktreeMenu';
import type { WorktreeInfo } from '../../../../../tools/git/shared/protocol';

const mainWt: WorktreeInfo = {
  root: '/code/app',
  name: 'main',
  folder: 'app',
  main: true,
  missing: false,
};

const linkedWt: WorktreeInfo = {
  root: '/code/app-feat',
  name: 'feat',
  folder: 'app-feat',
  main: false,
  missing: false,
};

const missingWt: WorktreeInfo = {
  root: '/code/app-gone',
  name: 'gone',
  folder: 'app-gone',
  main: false,
  missing: true,
};

const samplePathItems: readonly ContextMenuItem[] = [
  { label: 'Copy Path', onClick: () => undefined },
];

suite('Worktree tab context menu', () => {
  test('shows scope header, disables Remove on main worktree, and includes Path Menu', () => {
    const asked: WorktreeInfo[] = [];
    const items = worktreeMenuItems(mainWt, samplePathItems, {
      operating: false,
      askRemove: (wt) => asked.push(wt),
    });
    assert.ok(!('separator' in items[0]) && items[0].label === 'main');
    assert.strictEqual(items[0].disabled, true);
    assert.ok('separator' in items[1]);
    assert.ok(
      !('separator' in items[2]) &&
        items[2].label === strings.worktreeMenu.remove &&
        items[2].disabled === true,
    );
    assert.ok('separator' in items[3]);
    assert.ok(
      !('separator' in items[4]) &&
        items[4].label === strings.files.pathMenu &&
        items[4].disabled !== true &&
        items[4].submenu === samplePathItems,
    );
    assert.deepStrictEqual(asked, []);
  });

  test('enables Remove on linked worktree, disables while operating, and disables Path Menu when missing', () => {
    const asked: WorktreeInfo[] = [];
    const linked = worktreeMenuItems(linkedWt, samplePathItems, {
      operating: false,
      askRemove: (wt) => asked.push(wt),
    });
    assert.ok(!('separator' in linked[2]) && linked[2].disabled === false);
    linked[2].onClick?.();
    assert.deepStrictEqual(asked, [linkedWt]);

    const busy = worktreeMenuItems(linkedWt, samplePathItems, {
      operating: true,
      askRemove: (wt) => asked.push(wt),
    });
    assert.ok(!('separator' in busy[2]) && busy[2].disabled === true);

    const missing = worktreeMenuItems(missingWt, [], {
      operating: false,
      askRemove: (wt) => asked.push(wt),
    });
    assert.ok(!('separator' in missing[2]) && missing[2].disabled === false);
    assert.ok(
      !('separator' in missing[4]) &&
        missing[4].disabled === true &&
        Array.isArray(missing[4].submenu) &&
        missing[4].submenu.length === 0,
    );
  });
});
