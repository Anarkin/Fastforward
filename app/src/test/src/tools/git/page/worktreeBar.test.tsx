import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, suite, test, vi } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { type WorktreeInfo } from '../../../../../tools/git/shared/protocol';
import { WorktreeBar } from '../../../../../tools/git/page/worktreeBar';
import { GitStore } from '../../../../../tools/git/page/store';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import { noop } from '../../../../helpers/fixtures';
import {
  gitStore,
  rested,
  withStores,
} from '../../../../helpers/componentFixtures';
import { tagsWith } from '../../../../helpers/markup';

function rowsShown(worktrees: WorktreeInfo[] | undefined): number {
  return tagsWith(
    renderToStaticMarkup(
      withStores(
        <GitStore
          value={gitStore({
            ...(worktrees && { worktrees }),
            tab: { root: '/a' },
          })}
        >
          <WorktreeBar />
        </GitStore>,
      ),
    ),
    'worktrees',
  ).length;
}

suite('Worktree bar', () => {
  afterEach(() => vi.useRealTimers());

  type Worktree = {
    'data-tip': string;
    className: string;
    onPointerEnter: () => void;
    onClick?: () => void;
    children: React.ReactNode[];
  };

  function worktreesOf(
    selected: string[],
    preloaded: string[],
  ): React.ReactElement<Worktree>[] {
    const store = gitStore(
      {
        worktrees: [
          {
            root: '/a',
            name: 'main',
            folder: 'app',
            main: true,
            missing: false,
          },
          {
            root: '/b',
            name: 'gone',
            folder: 'gone',
            main: false,
            missing: true,
          },
          {
            root: '/c',
            name: 'feature',
            folder: 'app-feature',
            main: false,
            missing: false,
          },
        ],
        tab: { root: '/a' },
      },
      (message) => {
        if (message.type === 'selectWorktree') {
          selected.push(message.root);
        } else if (message.type === 'preloadWorktree') {
          preloaded.push(message.root);
        }
      },
    );
    let nav: React.ReactNode;
    const Capture = () => {
      nav = WorktreeBar();
      return null;
    };
    renderToStaticMarkup(
      <ShellStore value={createShellStore(noop)}>
        <GitStore value={store}>
          <Capture />
        </GitStore>
      </ShellStore>,
    );
    assert.ok(isValidElement<{ children: React.ReactElement }>(nav));
    const list = nav.props.children;
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(list));
    return list.props.children.map((worktree) => {
      assert.ok(isValidElement<Worktree>(worktree));
      return worktree;
    });
  }

  test('marks the worktree shown, naming each folder in its tooltip and the main one by its branch alone', () => {
    const [main, gone, feature] = worktreesOf([], []);
    assert.strictEqual(main.props['data-tip'], '/a');
    assert.match(main.props.className, /\bactive\b/);
    const [name, folder] = main.props.children;
    assert.ok(isValidElement<{ className: string }>(name));
    assert.strictEqual(name.props.className, 'tab-name');
    assert.strictEqual(folder, false);
    assert.doesNotMatch(feature.props.className, /\bactive\b/);
    assert.match(gone.props.className, /\bmissing\b/);
    assert.strictEqual(gone.props['data-tip'], "/b doesn't exist anymore");
  });

  test('shows the folder of a linked worktree dimmed after its branch, unless they are named the same', () => {
    const [main, gone, feature] = worktreesOf([], []);
    const shown = feature.props.children[1];
    assert.ok(isValidElement<{ className: string; children: string }>(shown));
    assert.strictEqual(shown.props.className, 'tab-folder');
    assert.strictEqual(shown.props.children, 'app-feature');
    assert.strictEqual(main.props.children[1], false);
    assert.strictEqual(gone.props.children[1], false);
  });

  test('shows no row while the worktrees are listed or the main clone is the only one, but does beside a worktree whose folder is gone', () => {
    const main = {
      root: '/a',
      name: 'main',
      folder: 'a',
      main: true,
      missing: false,
    };
    assert.strictEqual(rowsShown(undefined), 0);
    assert.strictEqual(rowsShown([main]), 0);
    assert.strictEqual(
      rowsShown([
        main,
        { root: '/b', name: 'b', folder: 'b', main: false, missing: true },
      ]),
      1,
    );
  });

  test('opens and preloads a worktree, but neither a missing one', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const selected: string[] = [];
    const preloaded: string[] = [];
    const [, gone, feature] = worktreesOf(selected, preloaded);
    gone.props.onPointerEnter();
    gone.props.onClick?.();
    rested();
    assert.deepStrictEqual([selected, preloaded], [[], []]);
    feature.props.onPointerEnter();
    rested();
    feature.props.onClick?.();
    assert.deepStrictEqual([selected, preloaded], [['/c'], ['/c']]);
  });

  test('shows locked worktree tooltip and opens context menu on right-click', () => {
    const shell = createShellStore(noop);
    const store = gitStore({
      worktrees: [
        {
          root: '/a',
          name: 'main',
          folder: 'app',
          main: true,
          missing: false,
        },
        {
          root: '/b',
          name: 'gone',
          folder: 'gone',
          main: false,
          missing: true,
        },
        {
          root: '/c',
          name: 'locked-wt',
          folder: 'locked-wt',
          main: false,
          missing: false,
          locked: true,
          lockReason: 'usb drive',
        },
        {
          root: '/d',
          name: 'locked-plain',
          folder: 'locked-plain',
          main: false,
          missing: false,
          locked: true,
        },
      ],
      tab: { root: '/a' },
    });
    let nav: React.ReactNode;
    const Capture = () => {
      nav = WorktreeBar();
      return null;
    };
    renderToStaticMarkup(
      <ShellStore value={shell}>
        <GitStore value={store}>
          <Capture />
        </GitStore>
      </ShellStore>,
    );
    assert.ok(isValidElement<{ children: React.ReactElement }>(nav));
    const list = nav.props.children;
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(list));
    const [, gone, locked, lockedPlain] = list.props.children;
    type TabProps = {
      'data-tip': string;
      onContextMenu: (event: {
        clientX: number;
        clientY: number;
        preventDefault: () => void;
        stopPropagation: () => void;
      }) => void;
    };
    assert.ok(isValidElement<TabProps>(gone));
    assert.ok(isValidElement<TabProps>(locked));
    assert.ok(isValidElement<TabProps>(lockedPlain));
    assert.strictEqual(locked.props['data-tip'], '/c\nLocked: usb drive');
    assert.strictEqual(lockedPlain.props['data-tip'], '/d\nLocked');
    gone.props.onContextMenu({
      clientX: 10,
      clientY: 20,
      preventDefault: noop,
      stopPropagation: noop,
    });
    const shown = shell.getState().menu?.menu;
    assert.ok(shown !== undefined);
    assert.strictEqual(shown.x, 10);
    assert.strictEqual(shown.y, 20);
    assert.ok(
      !('separator' in shown.items[2]) &&
        shown.items[2].label === strings.worktreeMenu.remove &&
        shown.items[2].disabled === false,
    );
    shown.items[2].onClick?.();
    assert.deepStrictEqual(store.getState().refAsk, {
      kind: 'removeWorktree',
      targetRoot: '/b',
      name: 'gone',
      missing: true,
    });

    const shellPosted: unknown[] = [];
    const shellForPath = createShellStore((message) =>
      shellPosted.push(message),
    );
    renderToStaticMarkup(
      <ShellStore value={shellForPath}>
        <GitStore value={store}>
          <Capture />
        </GitStore>
      </ShellStore>,
    );
    assert.ok(isValidElement<{ children: React.ReactElement }>(nav));
    const list2 = nav.props.children;
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(list2));
    const locked2 = list2.props.children[2];
    assert.ok(isValidElement<TabProps>(locked2));
    locked2.props.onContextMenu({
      clientX: 15,
      clientY: 25,
      preventDefault: noop,
      stopPropagation: noop,
    });
    assert.deepStrictEqual(shellPosted.at(-1), {
      type: 'pathFacts',
      ask: 1,
      path: '/c',
    });
    shellForPath.getState().receive({
      type: 'pathFacts',
      ask: 1,
      facts: {
        kind: 'folder',
        inRepository: true,
        gitMissing: false,
      },
    });
    const pathShown = shellForPath.getState().pathMenu?.menu;
    assert.ok(pathShown !== undefined);
    assert.ok(
      !('separator' in pathShown.items[2]) &&
        pathShown.items[2].label === strings.worktreeMenu.remove &&
        !('separator' in pathShown.items[4]) &&
        pathShown.items[4].label === strings.files.pathMenu &&
        pathShown.items[4].disabled !== true &&
        (pathShown.items[4].submenu?.length ?? 0) > 0,
    );
  });
});

suite('Worktree bar for assistive technology', () => {
  test('tells that the worktrees form a tab list, which one is open, and which are gone', () => {
    const document = new JSDOM(
      renderToStaticMarkup(
        withStores(
          <GitStore
            value={gitStore({
              worktrees: [
                {
                  root: '/a',
                  name: 'main',
                  folder: 'a',
                  main: true,
                  missing: false,
                },
                {
                  root: '/b',
                  name: 'b',
                  folder: 'b',
                  main: false,
                  missing: true,
                },
              ],
              tab: { root: '/a' },
            })}
          >
            <WorktreeBar />
          </GitStore>,
        ),
      ),
    ).window.document;
    assert.strictEqual(
      document.querySelector('[role="tablist"]')?.getAttribute('aria-label'),
      'Worktrees',
    );
    assert.deepStrictEqual(
      Array.from(document.querySelectorAll('[role="tab"]'), (tab) => [
        tab.getAttribute('aria-selected'),
        tab.getAttribute('aria-disabled'),
      ]),
      [
        ['true', null],
        ['false', 'true'],
      ],
    );
  });
});
