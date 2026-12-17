import { shortHash } from '../../../../../lib/shared/hashes';
import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import {
  plainSearch,
  type SearchOptions,
} from '../../../../../lib/shared/searchOptions';
import {
  workingTreeHash,
  type ChangeArea,
  type FileChange,
  type GitToHost,
  type InProgressKind,
} from '../../../../../tools/git/shared/protocol';
import { CommitHistory } from '../../../../../tools/git/page/commitHistory';
import { Files } from '../../../../../tools/git/page/filesColumn';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import {
  fileFilterOf,
  folderViewOf,
  shownFoldersOf,
} from '../../../../../tools/git/page/selectors';
import {
  emptyTabView,
  type TabView,
} from '../../../../../tools/git/page/shownTab';
import type { VisibleRows } from '../../../../../lib/page/listMoves';
import type { Folders } from '../../../../../tools/git/page/viewFolders';
import { revealAgain, type ListedRows } from '../../../../../lib/page/listRows';
import type { RowsDrawn } from '../../../../../lib/page/virtualRows';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import { renderIn, renderedBy } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';
import { fileChange as change } from '../../../../helpers/gitValues';
import { keyPress } from '../../../../helpers/keys';
import { tagWith } from '../../../../helpers/markup';

const commit = '0123456789abcdef0123456789abcdef01234567';
const otherCommit = 'fedcba9876543210fedcba9876543210fedcba98';

interface Shown {
  readonly hash?: string | undefined;
  readonly headCommit?: string | undefined;
  readonly showAll?: boolean;
  readonly files?: readonly FileChange[];
  readonly staged?: readonly FileChange[];
  readonly all?: readonly FileChange[];
  readonly loading?: boolean;
  readonly tree?: readonly string[] | undefined;
  readonly closedFolders?: ReadonlySet<string>;
  readonly openedFolders?: ReadonlySet<string>;
  readonly selected?: string;
  readonly selectedPaths?: readonly string[];
  readonly area?: ChangeArea;
  readonly filter?: string;
  readonly filterOptions?: SearchOptions;
  readonly inProgress?: InProgressKind;
  readonly operating?: boolean;
}

type Store = ReturnType<typeof createGitStore>;

function filesState(shown: Shown) {
  const hash = 'hash' in shown ? shown.hash : commit;
  const tab: TabView = {
    ...emptyTabView,
    root: '/repo',
    repository:
      shown.inProgress === undefined && shown.headCommit === undefined
        ? undefined
        : {
            head: 'main',
            headCommit: shown.headCommit ?? commit,
            refs: [],
            stashes: [],
            ...(shown.inProgress !== undefined && {
              inProgress: shown.inProgress,
            }),
          },
    operating: shown.operating ?? false,
    history: new CommitHistory(0),
    hash,
    files: shown.files ?? [],
    staged: shown.staged,
    all: shown.all,
    filesLoading: shown.loading ?? false,
    tree:
      hash === undefined || shown.tree === undefined
        ? undefined
        : { type: 'tree', hash, paths: shown.tree },
    path: shown.selected,
    paths: shown.selectedPaths,
    area: shown.area,
  };
  return {
    tab,
    showAllFiles: shown.showAll ?? false,
    worktreeStates: new Map([
      [
        '/repo',
        {
          ...(shown.filter !== undefined && {
            fileFilter: {
              query: shown.filter,
              options: shown.filterOptions ?? plainSearch,
            },
          }),
          folders: {
            view: folderViewOf(tab),
            open: shown.openedFolders ?? new Set<string>(),
            closed: shown.closedFolders ?? new Set<string>(),
          },
        },
      ],
    ]),
  };
}

function filesStore(
  shown: Shown = {},
  post: (message: GitToHost) => void = noop,
): Store {
  return createGitStore(post, filesState(shown));
}

function filesOf(store: Store): React.ReactNode {
  return renderedBy(Files, {}, { git: store });
}

function foldersShown(store: Store): Folders {
  const { open, closed } = shownFoldersOf(store.getState());
  return { open, closed };
}

function picking(picked: (string | undefined)[]) {
  return (message: GitToHost) => {
    if (message.type === 'selectFile') {
      picked.push(message.path);
    }
  };
}

function listOf(column: React.ReactNode) {
  assert.ok(isValidElement<{ children: React.ReactNode[] }>(column));
  const list = column.props.children.find(
    (child) =>
      isValidElement<{ rows?: ListedRows }>(child) &&
      child.props.rows !== undefined,
  );
  assert.ok(
    isValidElement<{
      rows: ListedRows;
      renderCanvas: (drawn: RowsDrawn) => React.ReactElement<{
        children: readonly React.ReactElement<{
          lookOf?: (index: number) => FileRowLook | undefined;
          onRow?: (
            index: number,
            mode?: 'toggle' | 'range' | 'addRange',
          ) => void;
          onToggleFolder?: (index: number) => void;
        }>[];
      }>;
      selectedKey: string | undefined;
      revealWith: readonly unknown[];
      onKeyDown: (
        event: ReturnType<typeof keyPress> & { preventDefault: () => void },
        visible: VisibleRows,
      ) => void;
    }>(list),
  );
  const { rows, renderCanvas, selectedKey, revealWith, onKeyDown } = list.props;
  const pointer = renderCanvas({
    count: rows.count,
    placeOf: () => undefined,
    pinnedAt: () => [],
  }).props.children.find((child) => child.props.onRow !== undefined);
  const lookOf = pointer?.props.lookOf;
  const onRow = pointer?.props.onRow;
  const onToggleFolder = pointer?.props.onToggleFolder;
  assert.ok(lookOf && onRow && onToggleFolder);
  return {
    keys: Array.from({ length: rows.count }, (_, index) => rows.keyOf(index)),
    rows: Array.from({ length: rows.count }, (_, index) => {
      const look = lookOf(index);
      assert.ok(look);
      return look;
    }),
    click: onRow,
    toggleFolder: onToggleFolder,
    selectedKey,
    revealWith,
    press: (key: string, extra?: Partial<ReturnType<typeof keyPress>>) =>
      onKeyDown(
        { ...keyPress(key, extra), preventDefault: noop },
        { first: 0, last: rows.count - 1 },
      ),
  };
}

function changesRows(shown: Shown, post?: (message: GitToHost) => void) {
  return listOf(filesOf(filesStore(shown, post)));
}

function startButtonsOf(column: React.ReactNode) {
  assert.ok(
    isValidElement<{
      start?: React.ReactElement<{
        children: React.ReactElement<{
          disabled?: boolean;
          onClick: () => void;
        }>[];
      }>;
    }>(column),
  );
  return {
    start: column.props.start,
    buttons: column.props.start?.props.children ?? [],
  };
}

function startButton(column: React.ReactNode, title: string) {
  assert.ok(
    isValidElement<{
      actions: React.ReactElement<{
        children: React.ReactElement<{
          'data-tip': string;
          disabled?: boolean;
          onClick: () => void;
        }>[];
      }>;
    }>(column),
  );
  const found = column.props.actions.props.children.find(
    (each) => each.props['data-tip'] === title,
  );
  assert.ok(found, title);
  assert.ok(!found.props.disabled, title);
  return found;
}

async function drawing(
  check: (
    draw: (shown: Shown) => Promise<void>,
    drawn: () => React.ReactNode,
    store: Store,
  ) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
  const globals = {
    window: dom.window,
    document: dom.window.document,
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
    const store = filesStore();
    let column: React.ReactNode;
    function Drawn() {
      column = Files();
      return null;
    }
    await check(
      (shown) =>
        act(async () => {
          store.setState(filesState(shown));
          renderIn(
            root,
            <GitStore value={store}>
              <Drawn />
            </GitStore>,
          );
        }),
      () => column,
      store,
    );
    await act(async () => {
      root.unmount();
    });
  } finally {
    Object.assign(globalThis, saved);
  }
}

function reveal(tree: string[] | undefined, showAll = true, hash = commit) {
  return {
    key: 'file:b.ts',
    rows: changesRows({
      hash,
      showAll,
      files: [change('b.ts')],
      tree,
      selected: 'b.ts',
    }).revealWith,
  };
}

function noChangesShown(
  files: ReturnType<typeof change>[],
  loading: boolean,
  showAll = false,
): string {
  const column = filesOf(
    filesStore({ showAll, files, loading, tree: ['kept.ts'] }),
  );
  assert.ok(isValidElement<{ children: React.ReactNode[] }>(column));
  return renderToStaticMarkup(<>{column.props.children.at(-1)}</>);
}

function statusShown(shown: Shown): string | null | undefined {
  const column = filesOf(filesStore(shown));
  assert.ok(isValidElement<{ status: React.ReactNode }>(column));
  return new JSDOM(
    renderToStaticMarkup(<>{column.props.status}</>),
  ).window.document.querySelector('.column-status')?.textContent;
}

suite('Files column', () => {
  test('tells in its bar how many files the commit shown changed, or how many of them its filter keeps, then the commit, the commit alone while none changed, and nothing before they load', () => {
    const files = [change('src/a.ts'), change('src/b.ts'), change('c.md')];
    const shown = shortHash(commit);
    assert.strictEqual(statusShown({ files }), `3${shown}`);
    assert.strictEqual(statusShown({ files, filter: 'src' }), `2 / 3${shown}`);
    assert.strictEqual(statusShown({ files: [] }), shown);
    assert.strictEqual(statusShown({ files, loading: true }), '');
  });

  test('names nothing in its bar, which holds its buttons alone, showing all files only while its toggle is on', () => {
    for (const showAll of [false, true]) {
      const store = filesStore({ hash: undefined, showAll });
      const column = filesOf(store);
      assert.ok(
        isValidElement<{ title?: string; actions: React.ReactElement }>(column),
      );
      assert.strictEqual(column.props.title, undefined);
      const html = renderToStaticMarkup(column.props.actions);
      const toggle = tagWith(
        html,
        'data-tip="Show All Files"',
        'nav-button',
        'toggle',
      );
      assert.strictEqual(toggle.includes('aria-pressed="true"'), showAll);
      assert.ok(
        isValidElement<{
          children: React.ReactElement<{ onClick: () => void }>[];
        }>(column.props.actions),
      );
      column.props.actions.props.children[0].props.onClick();
      assert.strictEqual(store.getState().showAllFiles, !showAll);
    }
  });

  test('shows Commit and Stash buttons in its bar only when the working tree is selected, opening their dialogs on click', () => {
    const commitColumn = filesOf(filesStore({ hash: 'abc1234' }));
    assert.ok(isValidElement<{ start?: React.ReactElement }>(commitColumn));
    assert.strictEqual(commitColumn.props.start, undefined);

    const store = filesStore({
      hash: workingTreeHash,
      headCommit: commit,
      files: [change('a.ts')],
    });
    const { start, buttons } = startButtonsOf(filesOf(store));
    assert.match(renderToStaticMarkup(start), />Commit<.*>Stash</);
    buttons[0]?.props.onClick();
    assert.strictEqual(store.getState().commitOpen, true);
    buttons[1]?.props.onClick();
    assert.deepStrictEqual(store.getState().refModal, { kind: 'createStash' });
  });

  test('shows Abort beside Commit during a merge and Continue, Skip, Abort during a rebase on Working Tree', () => {
    const mergeStore = filesStore({
      hash: workingTreeHash,
      inProgress: 'merge',
    });
    const merge = startButtonsOf(filesOf(mergeStore));
    const mergeHtml = renderToStaticMarkup(merge.start);
    assert.match(mergeHtml, />Commit</);
    assert.match(mergeHtml, />Abort</);
    merge.buttons[1].props.onClick();
    assert.deepStrictEqual(mergeStore.getState().remoteAsked, {
      kind: 'abortMerge',
    });

    const posted: GitToHost[] = [];
    const conflictedRebase = filesStore(
      {
        hash: workingTreeHash,
        inProgress: 'rebase',
        files: [{ ...change('a.ts'), conflict: true }],
        all: [],
      },
      (message) => posted.push(message),
    );
    const rebaseButtons = startButtonsOf(filesOf(conflictedRebase)).buttons;
    assert.strictEqual(rebaseButtons.length, 3);
    assert.strictEqual(rebaseButtons[0].props.disabled, true);
    rebaseButtons[1].props.onClick();
    assert.deepStrictEqual(conflictedRebase.getState().remoteAsked, {
      kind: 'skipRebase',
    });
    rebaseButtons[2].props.onClick();
    assert.deepStrictEqual(conflictedRebase.getState().remoteAsked, {
      kind: 'abortRebase',
    });

    const resolvedRebase = filesStore(
      { hash: workingTreeHash, inProgress: 'rebase', staged: [change('a.ts')] },
      (message) => posted.push(message),
    );
    const continueButton = startButtonsOf(filesOf(resolvedRebase)).buttons[0];
    assert.strictEqual(continueButton?.props.disabled, false);
    continueButton?.props.onClick();
    assert.deepStrictEqual(posted, [
      {
        type: 'finishOperation',
        kind: 'rebase',
        step: 'continue',
        root: '/repo',
      },
    ]);

    const busyButtons = startButtonsOf(
      filesOf(
        filesStore({
          hash: workingTreeHash,
          inProgress: 'rebase',
          operating: true,
        }),
      ),
    ).buttons;
    assert.ok(busyButtons.every((button) => button.props.disabled === true));
  });

  test('shows that nothing changed only once loaded, while it lists no file', () => {
    assert.strictEqual(
      noChangesShown([], false),
      '<div class="row empty">No changes</div>',
    );
    assert.strictEqual(noChangesShown([], true), '');
    assert.strictEqual(noChangesShown([change('a.ts')], false), '');
    assert.strictEqual(noChangesShown([], false, true), '');
  });

  test('collapses every folder, or expands every folder shown, the unchanged ones too while all files show', () => {
    for (const showAll of [false, true]) {
      const store = filesStore({
        showAll,
        closedFolders: new Set(['src']),
        files: [change('src/app/a.ts'), change('src/b.ts')],
        tree: ['docs/guide/intro.md', 'src/app/a.ts', 'src/b.ts'],
        openedFolders: new Set(['docs']),
      });
      const column = filesOf(store);
      const replaced: Folders[] = [];
      startButton(column, 'Collapse All').props.onClick();
      replaced.push(foldersShown(store));
      startButton(column, 'Expand All').props.onClick();
      replaced.push(foldersShown(store));
      assert.deepStrictEqual(replaced, [
        { open: new Set(), closed: new Set(['src', 'src/app']) },
        {
          open: new Set(showAll ? ['docs/guide'] : []),
          closed: new Set(),
        },
      ]);
    }
  });

  test('shows no rows without changes, not even their header', () => {
    assert.deepStrictEqual(changesRows({}).rows, []);
  });

  test('scrolls All Changes into view when it is selected, as Home or Page Up may select it', () => {
    assert.strictEqual(
      changesRows({ files: [change('a.ts')] }).selectedKey,
      'changes',
    );
  });

  test('shows All Changes above the staged and unstaged changes of the working tree, which it shows in sections, with a file in both', () => {
    const picked: [string | undefined, string | undefined][] = [];
    const { keys, rows, click, selectedKey } = changesRows(
      {
        files: [change('a.ts')],
        staged: [change('a.ts'), change('b.ts')],
        area: 'unstaged',
      },
      (message) => {
        if (message.type === 'selectFile') {
          picked.push([message.path, message.area]);
        }
      },
    );
    assert.deepStrictEqual(keys, [
      'changes',
      'staged:changes',
      'staged:file:a.ts',
      'staged:file:b.ts',
      'unstaged:changes',
      'unstaged:file:a.ts',
    ]);
    assert.strictEqual(selectedKey, 'unstaged:changes');
    const header = (index: number) => {
      const look = rows[index];
      return look?.kind === 'header' ? look.text : undefined;
    };
    assert.strictEqual(header(0), 'All Changes');
    assert.strictEqual(header(1), 'Staged');
    assert.strictEqual(header(4), 'Unstaged');
    click(0);
    click(1);
    click(5);
    assert.deepStrictEqual(picked, [
      [undefined, undefined],
      [undefined, 'staged'],
      ['a.ts', 'unstaged'],
    ]);
  });

  test('marks All Changes of the working tree while no side is picked, keeping its header with nothing changed', () => {
    const { keys, selectedKey } = changesRows({ files: [], staged: [] });
    assert.deepStrictEqual(keys, [
      'changes',
      'staged:changes',
      'unstaged:changes',
    ]);
    assert.strictEqual(selectedKey, 'changes');
  });

  test('deselects the selected file on a click, and selects another', () => {
    const picked: (string | undefined)[] = [];
    const { keys, click, selectedKey } = changesRows(
      { files: [change('a.ts'), change('b.ts')], selected: 'a.ts' },
      picking(picked),
    );
    assert.strictEqual(selectedKey, 'file:a.ts');
    assert.deepStrictEqual(keys, ['changes', 'file:a.ts', 'file:b.ts']);
    click(1);
    click(2);
    assert.deepStrictEqual(picked, [undefined, 'b.ts']);
  });

  test('selects all changes with their header, marked while no file is, leaving them be when they are', () => {
    const picked: (string | undefined)[] = [];
    const marked = changesRows({ files: [change('a.ts')] }, picking(picked));
    const [header] = marked.rows;
    assert.ok(header?.selected);
    assert.strictEqual(
      header.kind === 'header' ? header.text : undefined,
      'All Changes',
    );
    marked.click(0);
    assert.strictEqual(picked.length, 0);
    const unmarked = changesRows(
      { files: [change('a.ts')], selected: 'a.ts' },
      picking(picked),
    );
    assert.strictEqual(unmarked.rows[0]?.selected, false);
    unmarked.click(0);
    assert.deepStrictEqual(picked, [undefined]);
  });

  test('puts the cursor on the nearest folder shown of a selected file a closed folder hides, going on from there with the keys', () => {
    const picked: (string | undefined)[] = [];
    const shown = (closed: string[], area?: 'unstaged') =>
      changesRows(
        {
          files: [
            change('src/app/a.ts'),
            change('src/app/b.ts'),
            change('src/lib/c.ts'),
            change('z.ts'),
          ],
          ...(area ? { staged: [change('y.ts')], area } : {}),
          selected: 'src/app/a.ts',
          closedFolders: new Set(closed),
        },
        picking(picked),
      );
    assert.strictEqual(shown(['src/app']).selectedKey, 'folder:src/app');
    assert.strictEqual(
      shown(['unstaged:src'], 'unstaged').selectedKey,
      'unstaged:folder:src',
    );
    const collapsed = shown(['src', 'src/app', 'src/lib']);
    assert.deepStrictEqual(collapsed.keys, [
      'changes',
      'folder:src',
      'file:z.ts',
    ]);
    assert.strictEqual(collapsed.selectedKey, 'folder:src');
    assert.ok(collapsed.rows[1]?.selected);
    collapsed.press('ArrowDown');
    assert.deepStrictEqual(picked, ['z.ts']);
  });

  test('scrolls to the cursor again once all files load or show for a commit or tab, but not as they are listed again, as untracked files come and go in the working tree', () => {
    const loaded = reveal(['a.ts', 'b.ts']);
    assert.ok(!revealAgain(loaded, reveal(['a.ts', 'b.ts'])));
    assert.ok(!revealAgain(loaded, reveal(['a.ts', 'b.ts', 'c.ts'])));
    assert.ok(revealAgain(reveal(undefined), loaded));
    assert.ok(revealAgain(reveal(['a.ts', 'b.ts'], false), loaded));
    assert.ok(revealAgain(loaded, reveal(['a.ts', 'b.ts'], false)));
    assert.ok(revealAgain(loaded, reveal(['a.ts', 'b.ts'], true, otherCommit)));
  });
});

suite('Files search', () => {
  const found = [
    change('src/deals/DealsView.tsx'),
    change('src/deals/api.ts'),
    change('src/leads/LeadsView.tsx'),
    change('README.md'),
  ];

  test('lists only the files whose path holds every word searched for, opening every folder holding one, the closed ones too', () => {
    assert.deepStrictEqual(
      changesRows({
        filter: 'view',
        closedFolders: new Set(['src/deals']),
        files: found,
      }).keys,
      [
        'changes',
        'folder:src',
        'folder:src/deals',
        'file:src/deals/DealsView.tsx',
        'folder:src/leads',
        'file:src/leads/LeadsView.tsx',
      ],
    );
    assert.strictEqual(
      changesRows({ filter: '  ', files: found }).keys.length,
      changesRows({ files: found }).keys.length,
    );
  });

  test('searches the unchanged files too while all files show, opening their folders', () => {
    assert.deepStrictEqual(
      changesRows({
        filter: 'kept',
        showAll: true,
        tree: ['lib/kept.ts', 'lib/other.ts', 'a.ts'],
        files: [change('a.ts')],
      }).keys,
      ['folder:lib', 'file:lib/kept.ts'],
    );
  });

  test('collapses and expands every folder the search shows while it is open, the unchanged ones too while all files show, leaving the folders of the commit as they were', async () => {
    for (const showAll of [false, true]) {
      await drawing(async (draw, drawn, store) => {
        await draw({
          filter: 'view',
          files: found,
          showAll,
          tree: ['lib/old/OldView.tsx', ...found.map(({ path }) => path)],
        });
        const folders = store.getState().worktreeStates.get('/repo')?.folders;
        const opened = listOf(drawn()).keys;
        await act(async () => {
          startButton(drawn(), 'Collapse All').props.onClick();
        });
        assert.deepStrictEqual(
          listOf(drawn()).keys,
          showAll
            ? ['changes', 'folder:lib/old', 'folder:src']
            : ['changes', 'folder:src'],
        );
        await act(async () => {
          startButton(drawn(), 'Expand All').props.onClick();
        });
        assert.deepStrictEqual(listOf(drawn()).keys, opened);
        assert.strictEqual(
          store.getState().worktreeStates.get('/repo')?.folders,
          folders,
        );
      });
    }
  });

  test('keeps a folder closed while searching only on the commit and tab it was closed on, as the search stays open as they change', async () => {
    await drawing(async (draw, drawn) => {
      await draw({ filter: 'view', files: found });
      const opened = listOf(drawn()).keys;
      const shown = listOf(drawn());
      assert.strictEqual(shown.rows[1]?.kind, 'folder');
      await act(async () => {
        shown.toggleFolder(1);
      });
      assert.deepStrictEqual(listOf(drawn()).keys, ['changes', 'folder:src']);
      await draw({ filter: 'view', files: found, hash: otherCommit });
      assert.deepStrictEqual(listOf(drawn()).keys, opened);
    });
  });

  test('says that no file matches the search, rather than showing nothing', () => {
    const column = filesOf(filesStore({ filter: 'zzz', files: found }));
    assert.ok(isValidElement<{ children: React.ReactNode[] }>(column));
    assert.strictEqual(
      renderToStaticMarkup(<>{column.props.children.at(-1)}</>),
      '<div class="row empty">No files match</div>',
    );
  });

  test('has no button of its own for the search, Ctrl+F opening it, floating it over the top of the files as the search of every tool floats, as above the files is the row of tabs, taking the keyboard only when asked so a tab switched back to keeps it where it was', () => {
    const closed = filesOf(filesStore());
    assert.ok(
      isValidElement<{
        search: unknown;
        searching: unknown;
      }>(closed),
    );
    assert.strictEqual(closed.props.search, undefined);
    assert.ok(!closed.props.searching);
    assert.ok(!('searchOverTitle' in closed.props));
    const open = filesOf(filesStore({ filter: 'view' }));
    assert.ok(isValidElement<{ searching: React.ReactNode }>(open));
    const html = renderToStaticMarkup(<>{open.props.searching}</>);
    assert.match(html, /class="toolbar search-bar"/);
    assert.doesNotMatch(html, /autofocus/i);
    assert.match(html, /<input[^>]*placeholder="Search…"[^>]*value="view"/);
  });

  test('counts the selected file of the files kept, steps among them around and around, and keeps its toggles with its query, the X closing it as Esc does', () => {
    const store = filesStore({
      filter: 'view',
      filterOptions: { ...plainSearch, caseSensitive: true },
      files: found,
      selected: 'src/leads/LeadsView.tsx',
    });
    const open = filesOf(store);
    assert.ok(
      isValidElement<{
        searching: React.ReactElement<{
          found: { current: number; matches: number };
          options: SearchOptions;
          onStep: (step: 1 | -1) => void;
          onOptions: (options: SearchOptions) => void;
          onClose: () => void;
        }>;
      }>(open),
    );
    const bar = open.props.searching;
    assert.deepStrictEqual(bar.props.found, { current: -1, matches: 0 });
    const viewedStore = filesStore({
      filter: 'View',
      files: found,
      selected: 'src/leads/LeadsView.tsx',
    });
    const viewed = filesOf(viewedStore);
    assert.ok(
      isValidElement<{
        searching: React.ReactElement<{
          found: { current: number; matches: number };
          onStep: (step: 1 | -1) => void;
        }>;
      }>(viewed),
    );
    assert.deepStrictEqual(viewed.props.searching.props.found, {
      current: 1,
      matches: 2,
    });
    assert.match(
      renderToStaticMarkup(<>{viewed.props.searching}</>),
      /<span class="search-count">2 of 2<\/span>/,
    );
    viewed.props.searching.props.onStep(1);
    assert.strictEqual(
      viewedStore.getState().tab.path,
      'src/deals/DealsView.tsx',
    );
    bar.props.onOptions({ ...plainSearch, wholeWord: true });
    assert.deepStrictEqual(fileFilterOf(store.getState()), {
      query: 'view',
      options: { ...plainSearch, wholeWord: true },
    });
    bar.props.onClose();
    assert.strictEqual(fileFilterOf(store.getState()), undefined);
  });
});
