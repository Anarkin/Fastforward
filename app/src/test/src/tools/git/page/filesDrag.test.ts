import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import {
  maxStagedPaths,
  workingTreeHash,
} from '../../../../../tools/git/shared/protocol';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import {
  dragPayloadForRow,
  dropTargetAt,
  edgeScrollStep,
  emptySpaceArea,
  needsFloatingDropZone,
  visibleDropAreas,
} from '../../../../../tools/git/page/filesDrag';
import { fileChange } from '../../../../helpers/gitValues';

const unstagedFile: FileRowLook = {
  kind: 'file',
  key: 'unstaged:file:src/a.ts',
  area: 'unstaged',
  selected: true,
  name: 'a.ts',
  path: 'src/a.ts',
  root: '/repo/src',
  depth: 1,
  change: fileChange('src/a.ts'),
};

const stagedFile: FileRowLook = {
  kind: 'file',
  key: 'staged:file:src/b.ts',
  area: 'staged',
  selected: false,
  name: 'b.ts',
  path: 'src/b.ts',
  root: '/repo/src',
  depth: 1,
  change: fileChange('src/b.ts'),
};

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

suite('Git files drag and drop', () => {
  test('builds drag payloads for single files, multi-selections, and folders while rejecting non-draggable rows', () => {
    const base = {
      hash: workingTreeHash,
      busy: false,
      selectionArea: 'unstaged' as const,
      selectedPaths: ['src/a.ts', 'src/c.ts'],
      filtering: false,
      sectionFiles: [fileChange('src/a.ts'), fileChange('src/c.ts')],
    };

    assert.deepStrictEqual(dragPayloadForRow(unstagedFile, base), {
      sourceArea: 'unstaged',
      targetArea: 'staged',
      paths: ['src/a.ts', 'src/c.ts'],
      label: strings.files.dragFiles(2),
    });

    assert.deepStrictEqual(dragPayloadForRow(stagedFile, base), {
      sourceArea: 'staged',
      targetArea: 'unstaged',
      paths: ['src/b.ts'],
      label: 'b.ts',
    });

    assert.deepStrictEqual(dragPayloadForRow(unstagedFolder, base), {
      sourceArea: 'unstaged',
      targetArea: 'staged',
      paths: ['src'],
      label: 'src',
    });

    assert.deepStrictEqual(
      dragPayloadForRow(unstagedFolder, {
        ...base,
        filtering: true,
        sectionFiles: [fileChange('src/a.ts'), fileChange('other.ts')],
      }),
      {
        sourceArea: 'unstaged',
        targetArea: 'staged',
        paths: ['src/a.ts'],
        label: 'src',
      },
    );

    assert.strictEqual(
      dragPayloadForRow(unstagedFile, {
        ...base,
        hash: '0123456789abcdef0123456789abcdef01234567',
      }),
      undefined,
    );
    assert.strictEqual(
      dragPayloadForRow(unstagedFile, { ...base, busy: true }),
      undefined,
    );
    assert.strictEqual(
      dragPayloadForRow({ ...unstagedFile, change: undefined }, base),
      undefined,
    );
    assert.strictEqual(
      dragPayloadForRow({ ...unstagedFolder, changed: false }, base),
      undefined,
    );
    assert.strictEqual(
      dragPayloadForRow(
        {
          kind: 'header',
          key: 'unstaged:changes',
          area: 'unstaged',
          selected: false,
          text: strings.files.unstaged,
        },
        base,
      ),
      undefined,
    );
    assert.strictEqual(
      dragPayloadForRow(unstagedFolder, {
        ...base,
        filtering: true,
        sectionFiles: Array.from({ length: maxStagedPaths + 1 }, (_, i) =>
          fileChange(`src/f${i}.ts`),
        ),
      }),
      undefined,
    );
  });

  test('resolves valid opposite-section drop targets, floating drop zone need, and edge auto-scroll speed', () => {
    assert.strictEqual(dropTargetAt('staged', 'staged', false), 'staged');
    assert.strictEqual(dropTargetAt('staged', 'unstaged', false), undefined);
    assert.strictEqual(dropTargetAt('staged', undefined, false), undefined);
    assert.strictEqual(dropTargetAt('staged', undefined, true), 'staged');

    assert.strictEqual(
      needsFloatingDropZone('staged', ['unstaged', 'unstaged']),
      true,
    );
    assert.strictEqual(
      needsFloatingDropZone('staged', ['staged', 'unstaged']),
      false,
    );

    assert.ok(edgeScrollStep(4, 200) < 0);
    assert.strictEqual(edgeScrollStep(100, 200), 0);
    assert.ok(edgeScrollStep(196, 200) > 0);
    assert.strictEqual(edgeScrollStep(4, 200, true), 0);
    assert.strictEqual(edgeScrollStep(196, 200, true), 0);

    assert.strictEqual(
      emptySpaceArea(50, 120, 200, 300, 90, 'unstaged'),
      'unstaged',
    );
    assert.strictEqual(
      emptySpaceArea(50, 80, 200, 300, 90, 'unstaged'),
      undefined,
    );
    assert.strictEqual(
      emptySpaceArea(250, 120, 200, 300, 90, 'unstaged'),
      undefined,
    );
    assert.strictEqual(
      emptySpaceArea(50, 120, 200, 300, 90, 'staged'),
      undefined,
    );
  });

  test('excludes off-screen and pinned-occluded rows when determining visible drop areas', () => {
    const areas = new Map<number, 'staged' | 'unstaged'>([
      [0, 'staged'],
      [1, 'staged'],
      [2, 'unstaged'],
      [3, 'unstaged'],
      [4, 'unstaged'],
    ]);
    const hits = [
      { index: 2, top: 0, height: 20, pinned: true },
      { index: 1, top: 0, height: 20, pinned: false },
      { index: 3, top: 20, height: 20, pinned: false },
      { index: 0, top: 100, height: 20, pinned: false },
    ];
    assert.deepStrictEqual(
      visibleDropAreas(hits, 100, (index) => areas.get(index)),
      ['unstaged', 'unstaged'],
    );
    assert.strictEqual(
      needsFloatingDropZone(
        'staged',
        visibleDropAreas(hits, 100, (index) => areas.get(index)),
      ),
      true,
    );
    assert.deepStrictEqual(
      visibleDropAreas(
        [
          { index: 0, top: 80, height: 20, pinned: false },
          { index: 4, top: 100, height: 20, pinned: false },
        ],
        100,
        (index) => areas.get(index),
      ),
      ['staged'],
    );
  });
});
