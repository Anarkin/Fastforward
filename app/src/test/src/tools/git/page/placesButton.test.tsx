import * as assert from 'node:assert';
import { act, useRef } from 'react';
import { suite, test } from 'vitest';
import { PlacesButton } from '../../../../../tools/git/page/placesButton';
import { placesMenu } from '../../../../../tools/git/page/placesMenu';
import {
  placesTrigger,
  usePlacesMenu,
} from '../../../../../tools/git/page/placesMenuShown';
import { createShellStore } from '../../../../../shell/page/store';
import { createGitStore } from '../../../../../tools/git/page/store';
import { strings } from '../../../../../lib/shared/strings';
import type { ContextMenuItem } from '../../../../../lib/page/contextMenuItem';
import { withStores } from '../../../../helpers/componentFixtures';
import { clicked, mounted } from '../../../../helpers/mounted';
import { noop } from '../../../../helpers/fixtures';

const labelsOf = (items: readonly ContextMenuItem[] | undefined) =>
  items?.map((item) => ('separator' in item ? '-' : item.label));

const clickedAt = async (
  git: ReturnType<typeof createGitStore>,
  shell: ReturnType<typeof createShellStore>,
  check: (button: HTMLButtonElement) => void = noop,
) =>
  mounted(withStores(<PlacesButton />, { git, shell }), (main, window) => {
    const button = main.querySelector('button');
    assert.ok(button instanceof window.HTMLButtonElement);
    check(button);
    button.getBoundingClientRect = () =>
      window.DOMRect.fromRect({ x: 40, y: 500, width: 50, height: 20 });
    clicked(button);
  });

function CommitsColumn() {
  const list = useRef<HTMLDivElement>(null);
  usePlacesMenu(list, true);
  return (
    <section className="column">
      <div ref={list} />
      <header>
        <PlacesButton />
      </header>
    </section>
  );
}

suite('Places button', () => {
  test('reads Go to and opens the menu Ctrl+D opens, of the bookmarks, branches, tags and stashes, at its top left so it opens above it in the bar below the commits, and closes it on a second click', async () => {
    const git = createGitStore(noop, {
      bookmarks: [{ kind: 'commit', name: 'a'.repeat(40) }],
    });
    const shell = createShellStore(noop);
    await clickedAt(git, shell, (button) => {
      assert.strictEqual(button.textContent, strings.common.goToFace);
      assert.strictEqual(button.dataset.tip, strings.actions.places);
      assert.strictEqual(button.getAttribute('aria-expanded'), 'false');
    });
    const opened = shell.getState().menu?.menu;
    assert.deepStrictEqual(
      {
        x: opened?.x,
        y: opened?.y,
        trigger: opened?.trigger,
        filtered: opened?.filtered,
      },
      { x: 40, y: 500, trigger: placesTrigger, filtered: true },
    );
    const state = git.getState();
    assert.deepStrictEqual(
      labelsOf(opened?.items),
      labelsOf(
        placesMenu(
          {
            bookmarks: state.bookmarks,
            refs: [],
            groups: state.refIndex,
            stashes: [],
          },
          noop,
        ),
      ),
    );
    assert.strictEqual(labelsOf(opened?.items)?.[0], 'aaaaaaa');
    await clickedAt(git, shell);
    assert.strictEqual(shell.getState().menu, undefined);
  });

  test('opens the same menu at the button on Ctrl+D, so the key and the button open it in one place, and closes it on Ctrl+D again', async () => {
    const shell = createShellStore(noop);
    const git = createGitStore(noop);
    await mounted(
      withStores(<CommitsColumn />, { git, shell }),
      (main, window) => {
        const button = main.querySelector('button');
        assert.ok(button);
        button.getBoundingClientRect = () =>
          window.DOMRect.fromRect({ x: 40, y: 500, width: 50, height: 20 });
        const press = () =>
          act(() => {
            window.dispatchEvent(
              new window.KeyboardEvent('keydown', {
                key: 'd',
                ctrlKey: true,
                bubbles: true,
                cancelable: true,
              }),
            );
          });
        press();
        const opened = shell.getState().menu?.menu;
        assert.deepStrictEqual(
          { x: opened?.x, y: opened?.y, trigger: opened?.trigger },
          { x: 40, y: 500, trigger: placesTrigger },
        );
        press();
        assert.strictEqual(shell.getState().menu, undefined);
      },
    );
  });
});
