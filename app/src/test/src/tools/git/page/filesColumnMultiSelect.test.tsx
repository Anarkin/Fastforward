import * as assert from 'node:assert';
import { isValidElement } from 'react';
import { suite, test } from 'vitest';
import type { VisibleRows } from '../../../../../lib/page/listMoves';
import type { ListedRows } from '../../../../../lib/page/listRows';
import type { RowsDrawn } from '../../../../../lib/page/virtualRows';
import {
  maxStagedPaths,
  workingTreeHash,
  type ChangeArea,
  type FileChange,
  type GitToHost,
} from '../../../../../tools/git/shared/protocol';
import { CommitHistory } from '../../../../../tools/git/page/commitHistory';
import { Files } from '../../../../../tools/git/page/filesColumn';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import {
  emptyTabView,
  type TabView,
} from '../../../../../tools/git/page/shownTab';
import { createGitStore } from '../../../../../tools/git/page/store';
import { renderedBy } from '../../../../helpers/componentFixtures';
import { noop } from '../../../../helpers/fixtures';
import { fileChange as change } from '../../../../helpers/gitValues';
import { keyPress } from '../../../../helpers/keys';

function renderFiles(
  shown: {
    readonly files?: readonly FileChange[];
    readonly staged?: readonly FileChange[];
    readonly selected?: string;
    readonly selectedPaths?: readonly string[];
    readonly area?: ChangeArea;
  },
  post: (message: GitToHost) => void,
) {
  const tab: TabView = {
    ...emptyTabView,
    root: '/repo',
    history: new CommitHistory(0),
    hash: workingTreeHash,
    files: shown.files ?? [],
    staged: shown.staged,
    path: shown.selected,
    paths: shown.selectedPaths,
    area: shown.area,
  };
  const store = createGitStore(post, { tab });
  const column = renderedBy(Files, {}, { git: store });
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
        }>[];
      }>;
      onKeyDown: (
        event: ReturnType<typeof keyPress> & { preventDefault: () => void },
        visible: VisibleRows,
      ) => void;
    }>(list),
  );
  const { rows, renderCanvas, onKeyDown } = list.props;
  const pointer = renderCanvas({
    count: rows.count,
    placeOf: () => undefined,
    pinnedAt: () => [],
  }).props.children.find((child) => child.props.onRow !== undefined);
  const onRow = pointer?.props.onRow;
  assert.ok(onRow);
  return {
    store,
    keys: Array.from({ length: rows.count }, (_, index) => rows.keyOf(index)),
    click: onRow,
    press: (key: string, extra?: Partial<ReturnType<typeof keyPress>>) =>
      onKeyDown(
        { ...keyPress(key, extra), preventDefault: noop },
        { first: 0, last: rows.count - 1 },
      ),
  };
}

suite('Files column multi-selection', () => {
  test('supports Ctrl+click, Shift+click, folder click-to-diff, Ctrl+A, and arrow navigation out of multi-selection', () => {
    const posted: GitToHost[] = [];
    const shown = renderFiles(
      {
        staged: [change('s1.ts')],
        files: [change('dir/a.ts'), change('dir/b.ts'), change('c.ts')],
        selected: 'dir/a.ts',
        area: 'unstaged',
      },
      (message) => {
        if (message.type === 'selectFile') {
          posted.push(message);
        }
      },
    );
    const indexOf = (key: string) => shown.keys.indexOf(key);
    shown.click(indexOf('unstaged:file:c.ts'), 'range');
    shown.click(indexOf('unstaged:file:c.ts'), 'toggle');
    shown.click(indexOf('unstaged:folder:dir'));
    shown.press('a', { ctrlKey: true });
    assert.deepStrictEqual(
      posted.map((msg) =>
        msg.type === 'selectFile' ? [msg.path, msg.paths, msg.area] : undefined,
      ),
      [
        [undefined, ['dir/a.ts', 'dir/b.ts', 'c.ts'], 'unstaged'],
        [undefined, ['dir/a.ts', 'c.ts'], 'unstaged'],
        [undefined, ['dir/a.ts', 'dir/b.ts'], 'unstaged'],
        [undefined, ['dir/a.ts', 'dir/b.ts', 'c.ts'], 'unstaged'],
      ],
    );

    const cleared: GitToHost[] = [];
    const multi = renderFiles(
      {
        staged: [change('s1.ts')],
        files: [change('a.ts'), change('b.ts')],
        selectedPaths: ['a.ts', 'b.ts'],
        area: 'unstaged',
      },
      (message) => {
        if (message.type === 'selectFile') {
          cleared.push(message);
        }
      },
    );
    multi.press('ArrowUp');
    assert.deepStrictEqual(
      cleared.map((msg) =>
        msg.type === 'selectFile' ? [msg.path, msg.paths, msg.area] : undefined,
      ),
      [[undefined, undefined, 'unstaged']],
    );

    const redundant: GitToHost[] = [];
    const single = renderFiles(
      {
        staged: [],
        files: [change('only.ts')],
        selected: 'only.ts',
        area: 'unstaged',
      },
      (message) => {
        if (message.type === 'selectFile') {
          redundant.push(message);
        }
      },
    );
    single.press('a', { ctrlKey: true });
    assert.deepStrictEqual(redundant, []);
  });

  test('folds and expands the file tree to depth levels on 1, 2, 3, and 0', () => {
    const deepFiles = [
      change('app/src/components/editing/page/cursor.ts'),
      change('app/src/lib/page/zoomControl.tsx'),
      change('app/src/lib/shared/strings.ts'),
      change('docs/FEATURES.md'),
    ];
    const shown = renderFiles({ files: deepFiles, staged: [] }, noop);
    const currentKeys = () => {
      const nextStore = createGitStore(noop, {
        tab: shown.store.getState().tab,
        worktreeStates: shown.store.getState().worktreeStates,
      });
      const column = renderedBy(Files, {}, { git: nextStore });
      assert.ok(isValidElement<{ children: React.ReactNode[] }>(column));
      const list = column.props.children.find(
        (child) =>
          isValidElement<{ rows?: ListedRows }>(child) &&
          child.props.rows !== undefined,
      );
      assert.ok(isValidElement<{ rows: ListedRows }>(list));
      return Array.from({ length: list.props.rows.count }, (_, i) =>
        list.props.rows.keyOf(i),
      );
    };

    shown.press('1');
    assert.deepStrictEqual(currentKeys(), [
      'changes',
      'staged:changes',
      'unstaged:changes',
      'unstaged:folder:app/src',
      'unstaged:folder:docs',
    ]);

    shown.press('2');
    assert.deepStrictEqual(currentKeys(), [
      'changes',
      'staged:changes',
      'unstaged:changes',
      'unstaged:folder:app/src',
      'unstaged:folder:app/src/components/editing/page',
      'unstaged:folder:app/src/lib',
      'unstaged:folder:docs',
      'unstaged:file:docs/FEATURES.md',
    ]);

    shown.press('3');
    assert.deepStrictEqual(currentKeys(), [
      'changes',
      'staged:changes',
      'unstaged:changes',
      'unstaged:folder:app/src',
      'unstaged:folder:app/src/components/editing/page',
      'unstaged:file:app/src/components/editing/page/cursor.ts',
      'unstaged:folder:app/src/lib',
      'unstaged:folder:app/src/lib/page',
      'unstaged:folder:app/src/lib/shared',
      'unstaged:folder:docs',
      'unstaged:file:docs/FEATURES.md',
    ]);

    shown.press('0');
    assert.ok(
      currentKeys().includes('unstaged:file:app/src/lib/page/zoomControl.tsx'),
    );
    assert.ok(
      currentKeys().includes('unstaged:file:app/src/lib/shared/strings.ts'),
    );
  });

  test('falls back to whole-section selection on Ctrl+A above maxStagedPaths and caps store selectFiles to maxStagedPaths', () => {
    const many = Array.from({ length: maxStagedPaths + 5 }, (_, i) =>
      change(`f${i}.ts`),
    );
    const posted: GitToHost[] = [];
    const shown = renderFiles(
      {
        staged: [],
        files: many,
        selected: 'f0.ts',
        area: 'unstaged',
      },
      (message) => {
        if (message.type === 'selectFile') {
          posted.push(message);
        }
      },
    );
    shown.press('a', { ctrlKey: true });
    assert.deepStrictEqual(posted, [
      {
        type: 'selectFile',
        root: '/repo',
        hash: workingTreeHash,
        path: undefined,
        area: 'unstaged',
      },
    ]);

    const capped: GitToHost[] = [];
    const store = createGitStore(
      (message) => {
        if (message.type === 'selectFile') {
          capped.push(message);
        }
      },
      {
        tab: {
          ...emptyTabView,
          root: '/repo',
          history: new CommitHistory(0),
          hash: workingTreeHash,
        },
      },
    );
    store.getState().selectFiles(
      many.map((file) => file.path),
      'unstaged',
    );
    assert.strictEqual(capped.length, 1);
    assert.strictEqual(
      capped[0]?.type === 'selectFile' ? capped[0].paths?.length : undefined,
      maxStagedPaths,
    );
    assert.strictEqual(store.getState().tab.paths?.length, maxStagedPaths);
  });
});
