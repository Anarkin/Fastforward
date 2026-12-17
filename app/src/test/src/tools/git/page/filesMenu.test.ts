import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type {
  ContextMenuItem,
  OpenMenu,
} from '../../../../../lib/page/contextMenuItem';
import type { PathMenuAsk } from '../../../../../lib/page/pathMenu';
import { strings } from '../../../../../lib/shared/strings';
import {
  maxStagedPaths,
  workingTreeHash,
  type ChangeArea,
  type ConflictSide,
} from '../../../../../tools/git/shared/protocol';
import type { DiscardAsk } from '../../../../../tools/git/page/discardAsk';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import {
  openFilesRowMenu,
  type FilesMenuContext,
} from '../../../../../tools/git/page/filesMenu';
import { fileChange } from '../../../../helpers/gitValues';

function harness(overrides: Partial<FilesMenuContext> = {}) {
  const menus: OpenMenu[] = [];
  const pathAsks: PathMenuAsk[] = [];
  const staged: (readonly string[] | undefined)[] = [];
  const unstaged: (readonly string[] | undefined)[] = [];
  const resolved: (readonly [string, ConflictSide])[] = [];
  const discards: DiscardAsk[] = [];
  const context: FilesMenuContext = {
    hash: workingTreeHash,
    root: '/repo',
    files: [
      fileChange('app/src/test/src/tools/commander/main/one.ts'),
      fileChange('app/src/test/src/tools/commander/main/new.ts', {
        status: 'U',
      }),
    ],
    staged: [fileChange('src/a.ts')],
    inProgress: undefined,
    stage: (paths) => staged.push(paths),
    unstage: (paths) => unstaged.push(paths),
    resolveConflict: (path, side) => resolved.push([path, side]),
    askDiscard: (ask) => discards.push(ask),
    showMenu: (menu) => menus.push(menu),
    openPathMenu: (ask) => pathAsks.push(ask),
    ...overrides,
  };
  return { context, menus, pathAsks, staged, unstaged, resolved, discards };
}

const dummyPathItems: readonly ContextMenuItem[] = [
  { label: strings.commander.copyPath },
];

suite('Files column context menu', () => {
  test('shows Stage All, Unstage All, and Discard All on working tree headers without a Path Menu submenu', () => {
    const { context, menus, pathAsks, staged, unstaged, discards } = harness({
      staged: [],
      files: [fileChange('a.ts'), fileChange('u.ts', { status: 'U' })],
    });

    assert.strictEqual(
      openFilesRowMenu(
        {
          kind: 'header',
          key: 'changes',
          area: undefined,
          selected: true,
          text: strings.files.allChanges,
        },
        { x: 10, y: 20 },
        context,
      ),
      true,
    );
    assert.strictEqual(pathAsks.length, 0);
    assert.strictEqual(menus.length, 1);
    const allItems = menus[0].items;
    assert.deepStrictEqual(
      allItems.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [
        [strings.files.stageAll, false],
        [strings.files.unstageAll, true],
        '---',
        [strings.files.discardAll, false],
      ],
    );
    if (!('separator' in allItems[0])) {
      allItems[0].onClick?.();
    }
    if (!('separator' in allItems[3])) {
      allItems[3].onClick?.();
    }
    assert.deepStrictEqual(staged, [undefined]);
    assert.deepStrictEqual(discards, [
      { kind: 'all', scope: 'all', trackedCount: 1, untrackedCount: 1 },
    ]);

    openFilesRowMenu(
      {
        kind: 'header',
        key: 'staged:changes',
        area: 'staged',
        selected: false,
        text: strings.files.staged,
      },
      { x: 10, y: 30 },
      context,
    );
    assert.deepStrictEqual(
      menus[1].items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [[strings.files.unstageAll, true]],
    );

    openFilesRowMenu(
      {
        kind: 'header',
        key: 'unstaged:changes',
        area: 'unstaged',
        selected: false,
        text: strings.files.unstaged,
      },
      { x: 10, y: 40 },
      context,
    );
    assert.deepStrictEqual(
      menus[2].items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [
        [strings.files.stageAll, false],
        '---',
        [strings.files.discardAll, false],
      ],
    );
    const unstagedDiscard = menus[2].items[2];
    if (unstagedDiscard !== undefined && !('separator' in unstagedDiscard)) {
      unstagedDiscard.onClick?.();
    }
    assert.deepStrictEqual(discards[1], {
      kind: 'all',
      scope: 'unstaged',
      trackedCount: 1,
      untrackedCount: 1,
    });
    assert.deepStrictEqual(unstaged, []);

    const empty = harness({ files: [], staged: [] });
    openFilesRowMenu(
      {
        kind: 'header',
        key: 'changes',
        area: undefined,
        selected: true,
        text: strings.files.allChanges,
      },
      { x: 0, y: 0 },
      empty.context,
    );
    openFilesRowMenu(
      {
        kind: 'header',
        key: 'unstaged:changes',
        area: 'unstaged',
        selected: false,
        text: strings.files.unstaged,
      },
      { x: 0, y: 0 },
      empty.context,
    );
    assert.deepStrictEqual(
      empty.menus[0].items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [
        [strings.files.stageAll, true],
        [strings.files.unstageAll, true],
        '---',
        [strings.files.discardAll, true],
      ],
    );
    assert.deepStrictEqual(
      empty.menus[1].items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [[strings.files.stageAll, true], '---', [strings.files.discardAll, true]],
    );
  });

  test('wraps the path menu under Path Menu for changed files and compacted folders, showing Discard only on unstaged non-conflicted items', () => {
    const { context, pathAsks, staged, unstaged, resolved, discards } =
      harness();
    const folderLook: FileRowLook = {
      kind: 'folder',
      key: 'unstaged:folder:app/src/test/src/tools/commander/main',
      area: 'unstaged',
      selected: false,
      name: 'test/src/tools/commander/main',
      path: 'app/src/test/src/tools/commander/main',
      root: '/repo/app/src',
      depth: 1,
      open: true,
      changed: true,
      dimmed: false,
    };
    const fileLook: FileRowLook = {
      kind: 'file',
      key: 'staged:file:src/a.ts',
      area: 'staged',
      selected: false,
      name: 'a.ts',
      path: 'src/a.ts',
      root: '/repo/src',
      depth: 1,
      change: fileChange('src/a.ts'),
    };
    const untrackedFileLook: FileRowLook = {
      kind: 'file',
      key: 'unstaged:file:app/src/test/src/tools/commander/main/new.ts',
      area: 'unstaged',
      selected: false,
      name: 'new.ts',
      path: 'app/src/test/src/tools/commander/main/new.ts',
      root: '/repo/app/src/test/src/tools/commander/main',
      depth: 2,
      change: fileChange('app/src/test/src/tools/commander/main/new.ts', {
        status: 'U',
      }),
    };
    const conflictFileLook: FileRowLook = {
      kind: 'file',
      key: 'unstaged:file:conflict.ts',
      area: 'unstaged',
      selected: false,
      name: 'conflict.ts',
      path: 'conflict.ts',
      root: '/repo',
      depth: 0,
      change: fileChange('conflict.ts', { conflict: true }),
    };

    openFilesRowMenu(folderLook, { x: 5, y: 6 }, context);
    openFilesRowMenu(fileLook, { x: 7, y: 8 }, context);
    openFilesRowMenu(untrackedFileLook, { x: 9, y: 10 }, context);
    openFilesRowMenu(conflictFileLook, { x: 11, y: 12 }, context);

    assert.strictEqual(pathAsks.length, 4);
    assert.strictEqual(
      pathAsks[0].path,
      '/repo/app/src/test/src/tools/commander/main',
    );
    assert.strictEqual(pathAsks[0].file, false);
    const folderMenu = pathAsks[0].within?.(dummyPathItems) ?? [];
    assert.deepStrictEqual(
      folderMenu.map((item) => ('separator' in item ? '---' : item.label)),
      [
        strings.files.stage,
        '---',
        strings.files.discard,
        '---',
        strings.files.pathMenu,
      ],
    );
    if (!('separator' in folderMenu[0])) {
      folderMenu[0].onClick?.();
    }
    if (!('separator' in folderMenu[2])) {
      folderMenu[2].onClick?.();
    }
    assert.deepStrictEqual(staged, [['app/src/test/src/tools/commander/main']]);
    assert.deepStrictEqual(discards[0], {
      kind: 'folder',
      path: 'app/src/test/src/tools/commander/main',
      trackedCount: 1,
      untrackedCount: 1,
    });

    assert.strictEqual(pathAsks[1].path, '/repo/src/a.ts');
    assert.strictEqual(pathAsks[1].file, true);
    const fileMenu = pathAsks[1].within?.(dummyPathItems) ?? [];
    assert.deepStrictEqual(
      fileMenu.map((item) => ('separator' in item ? '---' : item.label)),
      [strings.files.unstage, '---', strings.files.pathMenu],
    );
    if (!('separator' in fileMenu[0])) {
      fileMenu[0].onClick?.();
    }
    assert.deepStrictEqual(unstaged, [['src/a.ts']]);

    const untrackedMenu = pathAsks[2].within?.(dummyPathItems) ?? [];
    assert.deepStrictEqual(
      untrackedMenu.map((item) => ('separator' in item ? '---' : item.label)),
      [
        strings.files.stage,
        '---',
        strings.files.discard,
        '---',
        strings.files.pathMenu,
      ],
    );
    if (!('separator' in untrackedMenu[2])) {
      untrackedMenu[2].onClick?.();
    }
    assert.deepStrictEqual(discards[1], {
      kind: 'file',
      path: 'app/src/test/src/tools/commander/main/new.ts',
      untracked: true,
    });

    const conflictMenu = pathAsks[3].within?.(dummyPathItems) ?? [];
    assert.deepStrictEqual(
      conflictMenu.map((item) =>
        'separator' in item
          ? '---'
          : `${item.label}${item.disabled ? ':disabled' : ''}`,
      ),
      [
        strings.files.markResolved,
        '---',
        strings.files.useOurs,
        strings.files.useTheirs,
        '---',
        `${strings.files.discard}:disabled`,
        '---',
        strings.files.pathMenu,
      ],
    );
    if (!('separator' in conflictMenu[2])) {
      conflictMenu[2].onClick?.();
    }
    if (!('separator' in conflictMenu[3])) {
      conflictMenu[3].onClick?.();
    }
    assert.deepStrictEqual(resolved, [
      ['conflict.ts', 'ours'],
      ['conflict.ts', 'theirs'],
    ]);

    const rebaseConflict = harness({ inProgress: 'rebase' });
    openFilesRowMenu(conflictFileLook, { x: 1, y: 2 }, rebaseConflict.context);
    const rebaseItems =
      rebaseConflict.pathAsks[0]?.within?.(dummyPathItems) ?? [];
    assert.deepStrictEqual(
      rebaseItems.map((item) =>
        'separator' in item
          ? '---'
          : `${item.label}${item.disabled ? ':disabled' : ''}`,
      ),
      [
        strings.files.markResolved,
        '---',
        strings.files.useOursRebase,
        strings.files.useTheirsRebase,
        '---',
        `${strings.files.discard}:disabled`,
        '---',
        strings.files.pathMenu,
      ],
    );

    const conflictSubmoduleLook: FileRowLook = {
      kind: 'file',
      key: 'unstaged:file:libs/conflict-sub',
      area: 'unstaged',
      selected: false,
      name: 'conflict-sub',
      path: 'libs/conflict-sub',
      root: '/repo/libs',
      depth: 1,
      change: fileChange('libs/conflict-sub', {
        conflict: true,
        submodule: true,
      }),
    };
    const subConflict = harness();
    openFilesRowMenu(
      conflictSubmoduleLook,
      { x: 1, y: 2 },
      subConflict.context,
    );
    assert.deepStrictEqual(
      (subConflict.pathAsks[0]?.within?.(dummyPathItems) ?? []).map((item) =>
        'separator' in item
          ? '---'
          : `${item.label}${item.disabled ? ':disabled' : ''}`,
      ),
      [
        strings.files.markResolved,
        '---',
        `${strings.files.useOurs}:disabled`,
        `${strings.files.useTheirs}:disabled`,
        '---',
        `${strings.files.discard}:disabled`,
        '---',
        strings.files.pathMenu,
      ],
    );

    const nestedRepoLook: FileRowLook = {
      kind: 'file',
      key: 'unstaged:file:subrepo/',
      area: 'unstaged',
      selected: false,
      name: 'subrepo/',
      path: 'subrepo/',
      root: '/repo',
      depth: 0,
      change: fileChange('subrepo/', { status: 'U' }),
    };
    const submoduleLook: FileRowLook = {
      kind: 'file',
      key: 'unstaged:file:libs/sub',
      area: 'unstaged',
      selected: false,
      name: 'sub',
      path: 'libs/sub',
      root: '/repo/libs',
      depth: 1,
      change: fileChange('libs/sub', { submodule: true }),
    };
    openFilesRowMenu(nestedRepoLook, { x: 13, y: 14 }, context);
    openFilesRowMenu(submoduleLook, { x: 15, y: 16 }, context);
    assert.deepStrictEqual(
      (pathAsks[4].within?.(dummyPathItems) ?? []).map((item) =>
        'separator' in item
          ? '---'
          : `${item.label}${item.disabled ? ':disabled' : ''}`,
      ),
      [
        strings.files.stage,
        '---',
        `${strings.files.discard}:disabled`,
        '---',
        strings.files.pathMenu,
      ],
    );
    assert.deepStrictEqual(
      (pathAsks[5].within?.(dummyPathItems) ?? []).map((item) =>
        'separator' in item
          ? '---'
          : `${item.label}${item.disabled ? ':disabled' : ''}`,
      ),
      [
        strings.files.stage,
        '---',
        `${strings.files.discard}:disabled`,
        '---',
        strings.files.pathMenu,
      ],
    );
  });

  test('opens the path menu directly on commits and unchanged files, targeting clicked compacted folder segments, and opens no menu on commit headers', () => {
    const commitHash = '0123456789abcdef0123456789abcdef01234567';
    const { context, pathAsks } = harness({ hash: commitHash });

    assert.strictEqual(
      openFilesRowMenu(
        {
          kind: 'header',
          key: 'changes',
          area: undefined,
          selected: true,
          text: strings.files.allChanges,
        },
        { x: 0, y: 0 },
        context,
      ),
      false,
    );

    assert.strictEqual(
      openFilesRowMenu(
        {
          kind: 'folder',
          key: 'folder:app/src/tools',
          area: undefined,
          selected: false,
          name: 'app/src/tools',
          path: 'app/src/tools',
          root: '/repo',
          depth: 0,
          open: true,
          changed: true,
          dimmed: false,
        },
        { x: 1, y: 2 },
        context,
        { whole: '/repo/app/src', file: false },
      ),
      true,
    );
    assert.strictEqual(pathAsks[0]?.path, '/repo/app/src');
    assert.strictEqual(pathAsks[0]?.file, false);
    assert.strictEqual(pathAsks[0]?.within, undefined);

    const wt = harness();
    openFilesRowMenu(
      {
        kind: 'file',
        key: 'unstaged:file:clean.ts',
        area: 'unstaged',
        selected: false,
        name: 'clean.ts',
        path: 'clean.ts',
        root: '/repo',
        depth: 0,
        change: undefined,
      },
      { x: 1, y: 2 },
      wt.context,
    );
    assert.strictEqual(wt.pathAsks[0]?.within, undefined);
  });

  test('shows bulk Stage, Discard, and Unstage actions when right-clicking inside a multi-selection in working tree', () => {
    const unstagedOne: FileRowLook = {
      kind: 'file',
      key: 'unstaged:file:app/src/test/src/tools/commander/main/one.ts',
      area: 'unstaged',
      selected: true,
      name: 'one.ts',
      path: 'app/src/test/src/tools/commander/main/one.ts',
      root: '/repo/app/src/test/src/tools/commander/main',
      depth: 1,
      change: fileChange('app/src/test/src/tools/commander/main/one.ts'),
    };
    const selectedUnstaged = [
      'app/src/test/src/tools/commander/main/one.ts',
      'app/src/test/src/tools/commander/main/new.ts',
    ];
    const bulk = harness({
      selectedArea: 'unstaged',
      selectedPaths: selectedUnstaged,
    });
    assert.strictEqual(
      openFilesRowMenu(unstagedOne, { x: 20, y: 30 }, bulk.context),
      true,
    );
    assert.strictEqual(bulk.pathAsks.length, 0);
    assert.deepStrictEqual(
      bulk.menus[0]?.items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [
        [strings.files.stageFiles(2), false],
        '---',
        [strings.files.discardFiles(2), false],
      ],
    );
    const stageItem = bulk.menus[0]?.items[0];
    const discardItem = bulk.menus[0]?.items[2];
    if (stageItem !== undefined && !('separator' in stageItem)) {
      stageItem.onClick?.();
    }
    if (discardItem !== undefined && !('separator' in discardItem)) {
      discardItem.onClick?.();
    }
    assert.deepStrictEqual(bulk.staged, [selectedUnstaged]);
    assert.deepStrictEqual(bulk.discards, [
      {
        kind: 'files',
        paths: selectedUnstaged,
        trackedCount: 1,
        untrackedCount: 1,
      },
    ]);

    const stagedBulk = harness({
      staged: [fileChange('src/a.ts'), fileChange('src/b.ts')],
      selectedArea: 'staged',
      selectedPaths: ['src/a.ts', 'src/b.ts'],
    });
    const stagedA: FileRowLook = {
      kind: 'file',
      key: 'staged:file:src/a.ts',
      area: 'staged',
      selected: true,
      name: 'a.ts',
      path: 'src/a.ts',
      root: '/repo/src',
      depth: 1,
      change: fileChange('src/a.ts'),
    };
    openFilesRowMenu(stagedA, { x: 10, y: 15 }, stagedBulk.context);
    assert.deepStrictEqual(
      stagedBulk.menus[0]?.items.map((item) =>
        'separator' in item ? '---' : item.label,
      ),
      [strings.files.unstageFiles(2)],
    );
    const unstageItem = stagedBulk.menus[0]?.items[0];
    if (unstageItem !== undefined && !('separator' in unstageItem)) {
      unstageItem.onClick?.();
    }
    assert.deepStrictEqual(stagedBulk.unstaged, [['src/a.ts', 'src/b.ts']]);

    openFilesRowMenu(stagedA, { x: 10, y: 15 }, bulk.context);
    assert.strictEqual(bulk.pathAsks.length, 1);

    const mixedTwo = harness({
      files: [
        fileChange('a.ts'),
        fileChange('b.ts'),
        fileChange('sub', { submodule: true }),
      ],
      selectedArea: 'unstaged',
      selectedPaths: ['a.ts', 'b.ts', 'sub'],
    });
    openFilesRowMenu(
      {
        kind: 'file',
        key: 'unstaged:file:a.ts',
        area: 'unstaged',
        selected: true,
        name: 'a.ts',
        path: 'a.ts',
        root: '/repo',
        depth: 0,
        change: fileChange('a.ts'),
      },
      { x: 10, y: 15 },
      mixedTwo.context,
    );
    assert.deepStrictEqual(
      mixedTwo.menus[0]?.items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [
        [strings.files.stageFiles(3), false],
        '---',
        [strings.files.discardFiles(2), false],
      ],
    );

    const mixedOne = harness({
      files: [fileChange('a.ts'), fileChange('sub', { submodule: true })],
      selectedArea: 'unstaged',
      selectedPaths: ['a.ts', 'sub'],
    });
    openFilesRowMenu(
      {
        kind: 'file',
        key: 'unstaged:file:a.ts',
        area: 'unstaged',
        selected: true,
        name: 'a.ts',
        path: 'a.ts',
        root: '/repo',
        depth: 0,
        change: fileChange('a.ts'),
      },
      { x: 10, y: 15 },
      mixedOne.context,
    );
    assert.deepStrictEqual(
      mixedOne.menus[0]?.items.map((item) =>
        'separator' in item ? '---' : [item.label, item.disabled === true],
      ),
      [
        [strings.files.stageFiles(2), false],
        '---',
        [strings.files.discard, false],
      ],
    );
  });

  test('passes the clicked row area to openPathMenu and scopes folder actions to matched files when filtering', () => {
    const pathAreas: (ChangeArea | undefined)[] = [];
    const unstaged = harness({
      files: [
        fileChange('src/keep.ts'),
        fileChange('src/wip.ts'),
        fileChange('src/keep-new.ts', { status: 'U' }),
      ],
      staged: [fileChange('src/keep.ts'), fileChange('src/wip.ts')],
      filtering: true,
      filteredFiles: [
        fileChange('src/keep.ts'),
        fileChange('src/keep-new.ts', { status: 'U' }),
      ],
      filteredStaged: [fileChange('src/keep.ts')],
      openPathMenu: (ask, area) => {
        unstaged.pathAsks.push(ask);
        pathAreas.push(area);
      },
    });
    const unstagedFolder: FileRowLook = {
      kind: 'folder',
      key: 'unstaged:folder:src',
      area: 'unstaged',
      selected: false,
      name: 'src',
      path: 'src',
      root: '/repo',
      depth: 0,
      open: true,
      changed: true,
      dimmed: false,
    };
    openFilesRowMenu(unstagedFolder, { x: 1, y: 2 }, unstaged.context);
    assert.deepStrictEqual(pathAreas, ['unstaged']);
    const unstagedItems = unstaged.pathAsks[0]?.within?.(dummyPathItems) ?? [];
    if (unstagedItems[0] !== undefined && !('separator' in unstagedItems[0])) {
      unstagedItems[0].onClick?.();
    }
    if (unstagedItems[2] !== undefined && !('separator' in unstagedItems[2])) {
      unstagedItems[2].onClick?.();
    }
    assert.deepStrictEqual(unstaged.staged, [
      ['src/keep.ts', 'src/keep-new.ts'],
    ]);
    assert.deepStrictEqual(unstaged.discards, [
      {
        kind: 'files',
        paths: ['src/keep.ts', 'src/keep-new.ts'],
        trackedCount: 1,
        untrackedCount: 1,
      },
    ]);

    const stagedFolder: FileRowLook = {
      ...unstagedFolder,
      key: 'staged:folder:src',
      area: 'staged',
    };
    openFilesRowMenu(stagedFolder, { x: 1, y: 2 }, unstaged.context);
    assert.deepStrictEqual(pathAreas, ['unstaged', 'staged']);
    const stagedItems = unstaged.pathAsks[1]?.within?.(dummyPathItems) ?? [];
    if (stagedItems[0] !== undefined && !('separator' in stagedItems[0])) {
      stagedItems[0].onClick?.();
    }
    assert.deepStrictEqual(unstaged.unstaged, [['src/keep.ts']]);

    const tooMany = Array.from({ length: maxStagedPaths + 1 }, (_, i) =>
      fileChange(`src/file-${i}.ts`),
    );
    const capped = harness({
      files: tooMany,
      staged: tooMany,
      filtering: true,
      filteredFiles: tooMany,
      filteredStaged: tooMany,
    });
    openFilesRowMenu(unstagedFolder, { x: 1, y: 2 }, capped.context);
    openFilesRowMenu(stagedFolder, { x: 1, y: 2 }, capped.context);
    const cappedUnstaged = capped.pathAsks[0]?.within?.(dummyPathItems) ?? [];
    const cappedStaged = capped.pathAsks[1]?.within?.(dummyPathItems) ?? [];
    assert.strictEqual(
      !('separator' in cappedUnstaged[0]) && cappedUnstaged[0].disabled,
      true,
    );
    assert.strictEqual(
      !('separator' in cappedUnstaged[2]) && cappedUnstaged[2].disabled,
      true,
    );
    assert.strictEqual(
      !('separator' in cappedStaged[0]) && cappedStaged[0].disabled,
      true,
    );
  });
});
