import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { PathMenuButton } from '../../../../shell/page/pathMenuButton';
import { createShellStore } from '../../../../shell/page/store';
import type { ToHost } from '../../../../shell/shared/protocol';
import { strings } from '../../../../lib/shared/strings';
import { withStores } from '../../../helpers/componentFixtures';
import { clicked, mounted } from '../../../helpers/mounted';

const clickedPosting = async (button: React.ReactNode) => {
  const posted: ToHost[] = [];
  const shell = createShellStore((message) => posted.push(message));
  let label: string | null = null;
  await mounted(withStores(button, { shell }), (main, window) => {
    const shown = main.querySelector('button.path-menu-button');
    assert.ok(shown instanceof window.HTMLButtonElement);
    assert.ok(shown.querySelector('svg'));
    label = shown.getAttribute('aria-label');
    clicked(shown);
  });
  return { posted, label };
};

suite('Path menu button', () => {
  test('shows the menu of the path of the tab as Ctrl+Shift+O does, named as F1 names that key', async () => {
    assert.deepStrictEqual(await clickedPosting(<PathMenuButton />), {
      posted: [{ type: 'openIn' }],
      label: strings.actions.openIn,
    });
  });

  test('shows the menu of the path it is given, as each side of a commander shows a folder of its own', async () => {
    assert.deepStrictEqual(
      (await clickedPosting(<PathMenuButton path="/code" />)).posted,
      [{ type: 'openIn', path: '/code' }],
    );
  });
});
