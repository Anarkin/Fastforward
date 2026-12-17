import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  ancestorRows,
  changesTree,
  changesTreeRows,
  foldersAtLevel,
  treeFolderDepths,
  treeFolders,
} from '../../../../../tools/git/page/changesRows';
import { countingReads } from '../../../../helpers/fixtures';
import { files } from './changesRowsFixtures';
import { fileChange } from '../../../../helpers/gitValues';

const lines = (rows: ReturnType<typeof changesTreeRows>) =>
  rows.map((row) =>
    row.kind === 'folder'
      ? `${'  '.repeat(row.depth)}${row.open ? '▾' : '▸'} ${row.name}`
      : `${'  '.repeat(row.depth)}${row.name}`,
  );

suite('Changes tree', () => {
  test('lists folders first, merging single-folder ones', () => {
    assert.deepStrictEqual(
      lines(changesTreeRows(changesTree(files), new Set())),
      [
        '▾ src',
        '  ▾ Gyurma',
        '    MethodSetup.cs',
        '    VoidMethodSetup.cs',
        '  ▾ Gyurma.Generators',
        '    GyurmaGenerator.cs',
        '▾ tests/Gyurma.Tests',
        '  SignatureTests.cs',
        '.editorconfig',
      ],
    );
  });

  test('lists an untracked nested repository by its name', () => {
    const nested = [fileChange('vendor/lib/', { status: 'U' })];
    assert.deepStrictEqual(
      lines(changesTreeRows(changesTree(nested), new Set())),
      ['▾ vendor', '  lib/'],
    );
  });

  test('hides what is in a closed folder', () => {
    const rows = changesTreeRows(
      changesTree(files),
      new Set(['src', 'tests/Gyurma.Tests']),
    );
    assert.deepStrictEqual(lines(rows), [
      '▸ src',
      '▸ tests/Gyurma.Tests',
      '.editorconfig',
    ]);
  });

  test('adds the unchanged files, keeping the folders without changes closed until opened', () => {
    const changed = [fileChange('src/a.ts')];
    const all = ['src/a.ts', 'src/b.ts', 'docs/c.md', 'README.md'];
    assert.deepStrictEqual(
      lines(changesTreeRows(changesTree(changed, all), new Set())),
      ['▸ docs', '▾ src', '  a.ts', '  b.ts', 'README.md'],
    );
    assert.deepStrictEqual(
      lines(
        changesTreeRows(
          changesTree(changed, all),
          new Set(['src']),
          new Set(['docs']),
        ),
      ),
      ['▾ docs', '  c.md', '▸ src', 'README.md'],
    );
  });

  test('marks which folders and files hold changes', () => {
    const rows = changesTreeRows(
      changesTree(
        [fileChange('src/a.ts')],
        ['src/a.ts', 'src/b.ts', 'docs/c.md'],
      ),
      new Set(),
      new Set(['docs']),
    );
    assert.deepStrictEqual(
      rows.map((row) =>
        row.kind === 'folder'
          ? `${row.path} ${row.changed ? 'changed' : 'unchanged'}`
          : `${row.path} ${row.change ? 'changed' : 'unchanged'}`,
      ),
      [
        'docs unchanged',
        'docs/c.md unchanged',
        'src changed',
        'src/a.ts changed',
        'src/b.ts unchanged',
      ],
    );
  });

  test('finds the folders a row is in, outermost first', () => {
    const rows = changesTreeRows(changesTree(files), new Set());
    const at = (text: string) => lines(rows).indexOf(text);
    assert.deepStrictEqual(ancestorRows(rows, at('    VoidMethodSetup.cs')), [
      at('▾ src'),
      at('  ▾ Gyurma'),
    ]);
    assert.deepStrictEqual(ancestorRows(rows, at('  ▾ Gyurma.Generators')), [
      at('▾ src'),
    ]);
    assert.deepStrictEqual(ancestorRows(rows, at('.editorconfig')), []);
  });

  test('lists the folders of a tree built once, opening and closing them without building it again', () => {
    const tree = changesTree(files);
    assert.deepStrictEqual(lines(changesTreeRows(tree, new Set(['src']))), [
      '▸ src',
      '▾ tests/Gyurma.Tests',
      '  SignatureTests.cs',
      '.editorconfig',
    ]);
    assert.deepStrictEqual(lines(changesTreeRows(tree, new Set())), [
      '▾ src',
      '  ▾ Gyurma',
      '    MethodSetup.cs',
      '    VoidMethodSetup.cs',
      '  ▾ Gyurma.Generators',
      '    GyurmaGenerator.cs',
      '▾ tests/Gyurma.Tests',
      '  SignatureTests.cs',
      '.editorconfig',
    ]);
  });

  test('lists every folder of the tree by whether it holds changes', () => {
    const tree = changesTree(
      [fileChange('src/lib/a.ts')],
      ['src/lib/a.ts', 'src/b.ts', 'docs/api/c.md', 'docs/api/d.md'],
    );
    assert.deepStrictEqual(treeFolders([{ area: undefined, tree }]), {
      changed: ['src', 'src/lib'],
      unchanged: ['docs/api'],
    });
  });

  test('keys the folders of the staged and unstaged trees by their side', () => {
    assert.deepStrictEqual(
      treeFolders([
        { area: 'staged', tree: changesTree([fileChange('src/a.ts')]) },
        {
          area: 'unstaged',
          tree: changesTree([fileChange('lib/b.ts')], ['lib/b.ts', 'docs/c']),
        },
      ]),
      {
        changed: ['staged:src', 'unstaged:lib'],
        unchanged: ['unstaged:docs'],
      },
    );
  });

  test('lists the folders of a tree with more folders than a call can take arguments', () => {
    const paths = Array.from({ length: 200_000 }, (_, i) => `f${i}/a`);
    const tree = changesTree([fileChange('f0/a')], paths);
    const { changed, unchanged } = treeFolders([{ area: 'unstaged', tree }]);
    assert.strictEqual(changed.length + unchanged.length, 200_000);
  });

  test('lists the folders of the rows of a large folder once, then finds those of a row without reading the rows before it', () => {
    const tree = changesTree(
      Array.from({ length: 10_000 }, (_, i) => fileChange(`src/lib/${i}.ts`)),
      ['src/a.ts'],
    );
    const listed = changesTreeRows(tree, new Set());
    const rows = countingReads(listed);
    ancestorRows(rows.counted, 0);
    rows.reads = 0;
    assert.deepStrictEqual(
      ancestorRows(rows.counted, listed.length - 2),
      [0, 1],
    );
    assert.ok(rows.reads < 100, `${rows.reads} reads`);
  });

  test('computes folder open and closed sets for depth levels 1 through 9 and 0 across changed, Show All, and filtered trees', () => {
    const deep = [
      fileChange('app/src/components/editing/page/cursor.ts'),
      fileChange('app/src/lib/page/zoomControl.tsx'),
      fileChange('app/src/lib/shared/strings.ts'),
      fileChange('docs/FEATURES.md'),
    ];
    const all = [
      ...deep.map((file) => file.path),
      'vendor/nested/deep/readme.md',
    ];
    const tree = changesTree(deep, all);
    const folders = treeFolderDepths([{ area: 'unstaged', tree }]);
    assert.deepStrictEqual(folders, [
      { key: 'unstaged:app/src', depth: 0, changed: true },
      {
        key: 'unstaged:app/src/components/editing/page',
        depth: 1,
        changed: true,
      },
      { key: 'unstaged:app/src/lib', depth: 1, changed: true },
      { key: 'unstaged:app/src/lib/page', depth: 2, changed: true },
      { key: 'unstaged:app/src/lib/shared', depth: 2, changed: true },
      { key: 'unstaged:docs', depth: 0, changed: true },
      { key: 'unstaged:vendor/nested/deep', depth: 0, changed: false },
    ]);

    const level1 = foldersAtLevel(folders, 1, false);
    assert.deepStrictEqual([...level1.open], []);
    assert.deepStrictEqual(
      [...level1.closed],
      [
        'unstaged:app/src',
        'unstaged:app/src/components/editing/page',
        'unstaged:app/src/lib',
        'unstaged:app/src/lib/page',
        'unstaged:app/src/lib/shared',
        'unstaged:docs',
      ],
    );

    const level2 = foldersAtLevel(folders, 2, false);
    assert.deepStrictEqual([...level2.open], []);
    assert.deepStrictEqual(
      [...level2.closed],
      [
        'unstaged:app/src/components/editing/page',
        'unstaged:app/src/lib',
        'unstaged:app/src/lib/page',
        'unstaged:app/src/lib/shared',
      ],
    );

    const level3 = foldersAtLevel(folders, 3, false);
    assert.deepStrictEqual([...level3.open], []);
    assert.deepStrictEqual(
      [...level3.closed],
      ['unstaged:app/src/lib/page', 'unstaged:app/src/lib/shared'],
    );

    const level0 = foldersAtLevel(folders, 0, false);
    assert.deepStrictEqual([...level0.open], ['unstaged:vendor/nested/deep']);
    assert.deepStrictEqual([...level0.closed], []);

    const filteredLevel2 = foldersAtLevel(folders, 2, true);
    assert.deepStrictEqual(
      [...filteredLevel2.closed],
      [
        'unstaged:app/src/components/editing/page',
        'unstaged:app/src/lib',
        'unstaged:app/src/lib/page',
        'unstaged:app/src/lib/shared',
      ],
    );
    const filteredLevel1 = foldersAtLevel(folders, 1, true);
    assert.strictEqual(filteredLevel1.closed.size, folders.length);
    const filteredLevel0 = foldersAtLevel(folders, 0, true);
    assert.strictEqual(filteredLevel0.closed.size, 0);

    const unchangedTree = changesTree([], ['a/b/c.ts', 'a/d/e.ts']);
    const unchangedOnly = treeFolderDepths([
      { area: undefined, tree: unchangedTree },
    ]);
    assert.deepStrictEqual(
      [...foldersAtLevel(unchangedOnly, 1, false).open],
      [],
    );
    assert.deepStrictEqual(
      [...foldersAtLevel(unchangedOnly, 2, false).open],
      ['a'],
    );
    assert.deepStrictEqual(
      [...foldersAtLevel(unchangedOnly, 0, false).open],
      ['a', 'a/b', 'a/d'],
    );
  });
});
