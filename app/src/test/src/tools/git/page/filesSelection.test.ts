import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  changesTree,
  changesTreeRows,
} from '../../../../../tools/git/page/changesRows';
import {
  filesRows,
  type FilesRow,
} from '../../../../../tools/git/page/filesRows';
import {
  allSectionPaths,
  clickSelection,
  folderClickSelection,
  type SelectionAnchor,
} from '../../../../../tools/git/page/filesSelection';
import { fileChange } from '../../../../helpers/gitValues';

function workingTreeRows(): FilesRow[] {
  return filesRows([
    { area: undefined, header: true, rows: [] },
    {
      area: 'staged',
      header: true,
      rows: changesTreeRows(
        changesTree([fileChange('staged/a.ts'), fileChange('staged/b.ts')]),
        new Set(),
      ),
    },
    {
      area: 'unstaged',
      header: true,
      rows: changesTreeRows(
        changesTree(
          [
            fileChange('src/a.ts'),
            fileChange('src/b.ts'),
            fileChange('src/c.ts'),
            fileChange('z.ts'),
          ],
          ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/clean.ts', 'z.ts'],
        ),
        new Set(),
      ),
    },
  ]);
}

function indexOfFile(
  rows: readonly FilesRow[],
  area: string | undefined,
  path: string,
): number {
  return rows.findIndex(
    (row) =>
      row.kind === 'tree' &&
      row.area === area &&
      row.rows[row.index]?.kind === 'file' &&
      row.rows[row.index]?.path === path,
  );
}

suite('Git files multi-selection', () => {
  test('toggles changed files within the same section on Ctrl+click and starts fresh when switching sections', () => {
    const rows = workingTreeRows();
    const a = indexOfFile(rows, 'unstaged', 'src/a.ts');
    const c = indexOfFile(rows, 'unstaged', 'src/c.ts');
    const clean = indexOfFile(rows, 'unstaged', 'src/clean.ts');
    const stagedA = indexOfFile(rows, 'staged', 'staged/a.ts');

    const added = clickSelection(
      rows,
      c,
      'toggle',
      { area: 'unstaged', path: 'src/a.ts', paths: undefined },
      { area: 'unstaged', path: 'src/a.ts' },
    );
    assert.deepStrictEqual(added, {
      area: 'unstaged',
      path: undefined,
      paths: ['src/a.ts', 'src/c.ts'],
      anchor: { area: 'unstaged', path: 'src/c.ts' },
      focusKey: 'unstaged:file:src/c.ts',
    });

    const removed = clickSelection(
      rows,
      a,
      'toggle',
      { area: 'unstaged', path: undefined, paths: ['src/a.ts', 'src/c.ts'] },
      { area: 'unstaged', path: 'src/c.ts' },
    );
    assert.deepStrictEqual(removed, {
      area: 'unstaged',
      path: 'src/c.ts',
      paths: undefined,
      anchor: { area: 'unstaged', path: 'src/a.ts' },
      focusKey: 'unstaged:file:src/c.ts',
    });

    const cleared = clickSelection(
      rows,
      c,
      'toggle',
      { area: 'unstaged', path: 'src/c.ts', paths: undefined },
      { area: 'unstaged', path: 'src/c.ts' },
    );
    assert.deepStrictEqual(cleared, {
      area: 'unstaged',
      path: undefined,
      paths: undefined,
      anchor: undefined,
      focusKey: 'unstaged:changes',
    });

    const switched = clickSelection(
      rows,
      stagedA,
      'toggle',
      { area: 'unstaged', path: undefined, paths: ['src/a.ts', 'src/c.ts'] },
      { area: 'unstaged', path: 'src/c.ts' },
    );
    assert.deepStrictEqual(switched, {
      area: 'staged',
      path: 'staged/a.ts',
      paths: undefined,
      anchor: { area: 'staged', path: 'staged/a.ts' },
      focusKey: 'staged:file:staged/a.ts',
    });

    assert.strictEqual(
      clickSelection(
        rows,
        clean,
        'toggle',
        { area: 'unstaged', path: 'src/a.ts', paths: undefined },
        { area: 'unstaged', path: 'src/a.ts' },
      ),
      undefined,
    );
    assert.strictEqual(
      clickSelection(
        rows,
        0,
        'toggle',
        { area: 'unstaged', path: 'src/a.ts', paths: undefined },
        undefined,
      ),
      undefined,
    );
  });

  test('selects contiguous changed-file ranges on Shift+click skipping folders and unchanged files while preserving anchor', () => {
    const rows = workingTreeRows();
    const a = indexOfFile(rows, 'unstaged', 'src/a.ts');
    const b = indexOfFile(rows, 'unstaged', 'src/b.ts');
    const z = indexOfFile(rows, 'unstaged', 'z.ts');
    const anchor: SelectionAnchor = { area: 'unstaged', path: 'src/a.ts' };

    const down = clickSelection(
      rows,
      z,
      'range',
      { area: 'unstaged', path: 'src/a.ts', paths: undefined },
      anchor,
    );
    assert.deepStrictEqual(down, {
      area: 'unstaged',
      path: undefined,
      paths: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'z.ts'],
      anchor,
      focusKey: 'unstaged:file:z.ts',
    });

    const shrunk = clickSelection(
      rows,
      b,
      'range',
      {
        area: 'unstaged',
        path: undefined,
        paths: ['src/a.ts', 'src/b.ts', 'src/c.ts', 'z.ts'],
      },
      anchor,
    );
    assert.deepStrictEqual(shrunk, {
      area: 'unstaged',
      path: undefined,
      paths: ['src/a.ts', 'src/b.ts'],
      anchor,
      focusKey: 'unstaged:file:src/b.ts',
    });

    const up = clickSelection(
      rows,
      a,
      'range',
      { area: 'unstaged', path: 'src/c.ts', paths: undefined },
      { area: 'unstaged', path: 'src/c.ts' },
    );
    assert.deepStrictEqual(up, {
      area: 'unstaged',
      path: undefined,
      paths: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
      anchor: { area: 'unstaged', path: 'src/c.ts' },
      focusKey: 'unstaged:file:src/a.ts',
    });

    const addedRange = clickSelection(
      rows,
      z,
      'addRange',
      { area: 'unstaged', path: 'src/a.ts', paths: undefined },
      { area: 'unstaged', path: 'src/c.ts' },
    );
    assert.deepStrictEqual(addedRange, {
      area: 'unstaged',
      path: undefined,
      paths: ['src/a.ts', 'src/c.ts', 'z.ts'],
      anchor: { area: 'unstaged', path: 'src/c.ts' },
      focusKey: 'unstaged:file:z.ts',
    });
  });

  test('selects all changed files in the active section on Ctrl+A', () => {
    const sides = [
      { area: undefined, files: [] },
      {
        area: 'staged' as const,
        files: [fileChange('staged/a.ts'), fileChange('staged/b.ts')],
      },
      {
        area: 'unstaged' as const,
        files: [
          fileChange('src/a.ts'),
          fileChange('src/b.ts'),
          fileChange('z.ts'),
        ],
      },
    ];
    assert.deepStrictEqual(allSectionPaths(sides, 'staged', true), {
      area: 'staged',
      paths: ['staged/a.ts', 'staged/b.ts'],
    });
    assert.deepStrictEqual(allSectionPaths(sides, 'unstaged', true), {
      area: 'unstaged',
      paths: ['src/a.ts', 'src/b.ts', 'z.ts'],
    });
    assert.deepStrictEqual(allSectionPaths(sides, undefined, true), {
      area: 'unstaged',
      paths: ['src/a.ts', 'src/b.ts', 'z.ts'],
    });
    assert.deepStrictEqual(
      allSectionPaths(
        [sides[0], sides[1], { area: 'unstaged', files: [] }],
        undefined,
        true,
      ),
      {
        area: 'staged',
        paths: ['staged/a.ts', 'staged/b.ts'],
      },
    );
    assert.deepStrictEqual(
      allSectionPaths(
        [{ area: undefined, files: [fileChange('a.ts'), fileChange('b.ts')] }],
        undefined,
        false,
      ),
      {
        area: undefined,
        paths: ['a.ts', 'b.ts'],
      },
    );
  });

  test('selects all changed files inside a clicked folder and toggles them on Ctrl+click', () => {
    const sectionFiles = [
      fileChange('src/a.ts'),
      fileChange('src/sub/b.ts'),
      fileChange('other.ts'),
    ];
    assert.deepStrictEqual(
      folderClickSelection('unstaged', 'src', sectionFiles, undefined, {
        area: 'unstaged',
        path: 'other.ts',
        paths: undefined,
      }),
      {
        area: 'unstaged',
        path: undefined,
        paths: ['src/a.ts', 'src/sub/b.ts'],
        anchor: { area: 'unstaged', path: 'src/a.ts' },
        focusKey: 'unstaged:file:src/a.ts',
      },
    );
    assert.deepStrictEqual(
      folderClickSelection('unstaged', 'src', sectionFiles, 'toggle', {
        area: 'unstaged',
        path: 'other.ts',
        paths: undefined,
      }),
      {
        area: 'unstaged',
        path: undefined,
        paths: ['src/a.ts', 'src/sub/b.ts', 'other.ts'],
        anchor: { area: 'unstaged', path: 'src/a.ts' },
        focusKey: 'unstaged:file:src/a.ts',
      },
    );
    assert.deepStrictEqual(
      folderClickSelection('unstaged', 'src', sectionFiles, 'toggle', {
        area: 'unstaged',
        path: undefined,
        paths: ['src/a.ts', 'src/sub/b.ts', 'other.ts'],
      }),
      {
        area: 'unstaged',
        path: 'other.ts',
        paths: undefined,
        anchor: { area: 'unstaged', path: 'src/a.ts' },
        focusKey: 'unstaged:file:other.ts',
      },
    );
  });

  test('drops a currently selected unchanged file when Ctrl+clicking a changed file or folder', () => {
    const rows = workingTreeRows();
    const a = indexOfFile(rows, 'unstaged', 'src/a.ts');
    const sectionFiles = [
      fileChange('src/a.ts'),
      fileChange('src/b.ts'),
      fileChange('src/c.ts'),
      fileChange('z.ts'),
    ];
    assert.deepStrictEqual(
      clickSelection(
        rows,
        a,
        'toggle',
        { area: 'unstaged', path: 'src/clean.ts', paths: undefined },
        { area: 'unstaged', path: 'src/clean.ts' },
        sectionFiles,
      ),
      {
        area: 'unstaged',
        path: 'src/a.ts',
        paths: undefined,
        anchor: { area: 'unstaged', path: 'src/a.ts' },
        focusKey: 'unstaged:file:src/a.ts',
      },
    );
    assert.deepStrictEqual(
      folderClickSelection('unstaged', 'src', sectionFiles, 'toggle', {
        area: 'unstaged',
        path: 'src/clean.ts',
        paths: undefined,
      }),
      {
        area: 'unstaged',
        path: undefined,
        paths: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
        anchor: { area: 'unstaged', path: 'src/a.ts' },
        focusKey: 'unstaged:file:src/a.ts',
      },
    );
  });
});
