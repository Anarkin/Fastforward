import assert from 'node:assert';
import { describe, test } from 'vitest';
import {
  diffContextHitAt,
  rowSelectionOf,
  type DiffContextHit,
} from '../../../../../components/diff/page/contextHit';
import { parsePatch } from '../../../../../components/diff/page/diff';
import { diffRows } from '../../../../../components/diff/page/rows';
import { strings } from '../../../../../lib/shared/strings';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import type { DiscardAsk } from '../../../../../tools/git/page/discardAsk';
import {
  diffStagingItems,
  type DiffStagingContext,
  type StageLinesAsk,
} from '../../../../../tools/git/page/diffStaging';

const twoHunkPatch = [
  'diff --git a/app.ts b/app.ts',
  'index 1111111111111111111111111111111111111111..2222222222222222222222222222222222222222 100644',
  '--- a/app.ts',
  '+++ b/app.ts',
  '@@ -1,4 +1,4 @@',
  ' one',
  '-two',
  '+TWO',
  ' three',
  ' four',
  '@@ -10,4 +10,5 @@',
  ' ten',
  '-eleven',
  '+ELEVEN',
  '+TWELVE',
  ' thirteen',
  ' fourteen',
  '',
].join('\n');

const entireFilePatch = [
  'diff --git a/big.ts b/big.ts',
  'index 1111111111111111111111111111111111111111..2222222222222222222222222222222222222222 100644',
  '--- a/big.ts',
  '+++ b/big.ts',
  '@@ -1,14 +1,14 @@',
  ' l1',
  '-l2',
  '+L2',
  ' l3',
  ' l4',
  ' l5',
  ' l6',
  ' l7',
  ' l8',
  ' l9',
  ' l10',
  '-l11',
  '+L11',
  ' l12',
  ' l13',
  '',
].join('\n');

function buildHit(
  patch: string,
  options: {
    readonly sideBySide?: boolean;
    readonly findRow: (row: ReturnType<typeof diffRows>[number]) => boolean;
    readonly selection?: DiffContextHit['selection'];
  },
): DiffContextHit {
  const files = parsePatch(patch);
  const rows = diffRows(
    files,
    new Map(),
    undefined,
    false,
    options.sideBySide ?? false,
  );
  const rowIndex = rows.findIndex(options.findRow);
  assert.ok(rowIndex >= 0, 'expected matching diff row');
  return {
    x: 40,
    y: 80,
    rows,
    files,
    rowIndex,
    row: rows[rowIndex],
    selection: options.selection,
  };
}

function labelsOf(items: ReturnType<typeof diffStagingItems>): string[] {
  return (items ?? []).map((item) =>
    'separator' in item ? '---' : item.label,
  );
}

describe('diffStagingItems', () => {
  test('offers Stage and Discard Line/Hunk on an unstaged inline changed line and sends line numbers and blobs', () => {
    const calls: StageLinesAsk[] = [];
    const discards: DiscardAsk[] = [];
    const hit = buildHit(twoHunkPatch, {
      findRow: (row) => row.kind === 'line' && row.line.text === 'TWO',
    });
    const context: DiffStagingContext = {
      hash: workingTreeHash,
      area: 'unstaged',
      entire: false,
      files: [
        {
          path: 'app.ts',
          oldPath: undefined,
          status: 'M',
          insertions: 3,
          deletions: 2,
        },
      ],
      stageLines: (ask) => calls.push(ask),
      askDiscard: (ask) => discards.push(ask),
    };

    const items = diffStagingItems(hit, context);
    assert.deepStrictEqual(labelsOf(items), [
      strings.diff.stageLine,
      strings.diff.stageHunk,
      '---',
      strings.diff.discardLine,
      strings.diff.discardHunk,
    ]);
    for (const item of items ?? []) {
      if (!('separator' in item)) {
        item.onClick?.();
      }
    }
    assert.deepStrictEqual(calls, [
      {
        path: 'app.ts',
        area: 'unstaged',
        removed: [],
        added: [2],
        oldBlob: '1111111111111111111111111111111111111111',
        newBlob: '2222222222222222222222222222222222222222',
      },
      {
        path: 'app.ts',
        area: 'unstaged',
        removed: [2],
        added: [2],
        oldBlob: '1111111111111111111111111111111111111111',
        newBlob: '2222222222222222222222222222222222222222',
      },
    ]);
    assert.deepStrictEqual(discards, [
      {
        kind: 'lines',
        label: 'line',
        path: 'app.ts',
        removed: [],
        added: [2],
        oldBlob: '1111111111111111111111111111111111111111',
        newBlob: '2222222222222222222222222222222222222222',
      },
      {
        kind: 'lines',
        label: 'hunk',
        path: 'app.ts',
        removed: [2],
        added: [2],
        oldBlob: '1111111111111111111111111111111111111111',
        newBlob: '2222222222222222222222222222222222222222',
      },
    ]);
  });

  test('offers Stage Hunk and Discard Hunk when right-clicking a context line inside an unstaged hunk without selection', () => {
    const calls: StageLinesAsk[] = [];
    const discards: DiscardAsk[] = [];
    const hit = buildHit(twoHunkPatch, {
      findRow: (row) => row.kind === 'line' && row.line.text === 'ten',
    });
    const items = diffStagingItems(hit, {
      hash: workingTreeHash,
      area: 'unstaged',
      entire: false,
      files: [],
      stageLines: (ask) => calls.push(ask),
      askDiscard: (ask) => discards.push(ask),
    });
    assert.deepStrictEqual(labelsOf(items), [
      strings.diff.stageHunk,
      '---',
      strings.diff.discardHunk,
    ]);
    const hunkItem = items?.[0];
    assert.ok(hunkItem !== undefined && !('separator' in hunkItem));
    hunkItem.onClick?.();
    assert.deepStrictEqual(calls[0]?.removed, [11]);
    assert.deepStrictEqual(calls[0]?.added, [11, 12]);
    const discardHunk = items?.[2];
    assert.ok(discardHunk !== undefined && !('separator' in discardHunk));
    discardHunk.onClick?.();
    assert.deepStrictEqual(discards[0], {
      kind: 'lines',
      label: 'hunk',
      path: 'app.ts',
      removed: [11],
      added: [11, 12],
      oldBlob: '1111111111111111111111111111111111111111',
      newBlob: '2222222222222222222222222222222222222222',
    });
  });

  test('offers Unstage Selection and Unstage Hunk without Discard when right-clicking inside a staged selection', () => {
    const calls: StageLinesAsk[] = [];
    const discards: DiscardAsk[] = [];
    const files = parsePatch(twoHunkPatch);
    const rows = diffRows(files, new Map(), undefined, false, false);
    const first = rows.findIndex(
      (row) => row.kind === 'line' && row.line.text === 'eleven',
    );
    const last = rows.findIndex(
      (row) => row.kind === 'line' && row.line.text === 'ELEVEN',
    );
    const items = diffStagingItems(
      {
        x: 10,
        y: 20,
        rows,
        files,
        rowIndex: last,
        row: rows[last],
        selection: { pane: 0, firstRow: first, lastRow: last },
      },
      {
        hash: workingTreeHash,
        area: 'staged',
        entire: false,
        files: [],
        stageLines: (ask) => calls.push(ask),
        askDiscard: (ask) => discards.push(ask),
      },
    );
    assert.deepStrictEqual(labelsOf(items), [
      strings.diff.unstageSelection,
      strings.diff.unstageHunk,
    ]);
    const selectionItem = items?.[0];
    assert.ok(selectionItem !== undefined && !('separator' in selectionItem));
    selectionItem.onClick?.();
    assert.deepStrictEqual(calls[0]?.area, 'staged');
    assert.deepStrictEqual(calls[0]?.removed, [11]);
    assert.deepStrictEqual(calls[0]?.added, [11]);
    assert.deepStrictEqual(discards, []);
  });

  test('stages and discards both sides of touched split rows in side-by-side mode', () => {
    const calls: StageLinesAsk[] = [];
    const discards: DiscardAsk[] = [];
    const hit = buildHit(twoHunkPatch, {
      sideBySide: true,
      findRow: (row) =>
        row.kind === 'split' && row.left?.line.text === 'eleven',
    });
    const items = diffStagingItems(hit, {
      hash: workingTreeHash,
      area: 'unstaged',
      entire: false,
      files: [],
      stageLines: (ask) => calls.push(ask),
      askDiscard: (ask) => discards.push(ask),
    });
    assert.deepStrictEqual(labelsOf(items), [
      strings.diff.stageLine,
      strings.diff.stageHunk,
      '---',
      strings.diff.discardLine,
      strings.diff.discardHunk,
    ]);
    const lineItem = items?.[0];
    assert.ok(lineItem !== undefined && !('separator' in lineItem));
    lineItem.onClick?.();
    assert.deepStrictEqual(calls[0]?.removed, [11]);
    assert.deepStrictEqual(calls[0]?.added, [11]);
    const discardLine = items?.[3];
    assert.ok(discardLine !== undefined && !('separator' in discardLine));
    discardLine.onClick?.();
    assert.strictEqual(discards[0]?.kind, 'lines');
    if (discards[0]?.kind === 'lines') {
      assert.deepStrictEqual(discards[0].removed, [11]);
      assert.deepStrictEqual(discards[0].added, [11]);
    }
  });

  test('groups nearby changes into virtual hunks when Show Entire File is enabled', () => {
    const calls: StageLinesAsk[] = [];
    const firstChange = buildHit(entireFilePatch, {
      findRow: (row) => row.kind === 'line' && row.line.text === 'L2',
    });
    const items = diffStagingItems(firstChange, {
      hash: workingTreeHash,
      area: 'unstaged',
      entire: true,
      files: [],
      stageLines: (ask) => calls.push(ask),
      askDiscard: () => undefined,
    });
    assert.deepStrictEqual(labelsOf(items), [
      strings.diff.stageLine,
      strings.diff.stageHunk,
      '---',
      strings.diff.discardLine,
      strings.diff.discardHunk,
    ]);
    const hunkItem = items?.[1];
    assert.ok(hunkItem !== undefined && !('separator' in hunkItem));
    hunkItem.onClick?.();
    assert.deepStrictEqual(calls[0]?.removed, [2]);
    assert.deepStrictEqual(calls[0]?.added, [2]);

    const farContext = buildHit(entireFilePatch, {
      findRow: (row) => row.kind === 'line' && row.line.text === 'l7',
    });
    assert.strictEqual(
      diffStagingItems(farContext, {
        hash: workingTreeHash,
        area: 'unstaged',
        entire: true,
        files: [],
        stageLines: () => undefined,
        askDiscard: () => undefined,
      }),
      undefined,
    );
  });

  test('omits staging items outside staged/unstaged or for binary, symlink, submodule, utf-16, bare-CR, or conflicted files', () => {
    const hit = buildHit(twoHunkPatch, {
      findRow: (row) => row.kind === 'line' && row.line.text === 'TWO',
    });
    const base: DiffStagingContext = {
      hash: workingTreeHash,
      area: 'unstaged',
      entire: false,
      files: [],
      stageLines: () => undefined,
      askDiscard: () => undefined,
    };

    assert.strictEqual(
      diffStagingItems(hit, { ...base, hash: 'abc1234' }),
      undefined,
    );
    assert.strictEqual(
      diffStagingItems(hit, { ...base, area: undefined }),
      undefined,
    );
    assert.strictEqual(
      diffStagingItems(hit, {
        ...base,
        files: [
          {
            path: 'app.ts',
            oldPath: undefined,
            status: 'M',
            insertions: 1,
            deletions: 1,
            conflict: true,
          },
        ],
      }),
      undefined,
    );

    const submodulePatch = [
      'diff --git a/sub b/sub',
      'index 1111111..2222222 160000',
      '--- a/sub',
      '+++ b/sub',
      '@@ -1 +1 @@',
      '-Subproject commit 1111111',
      '+Subproject commit 2222222',
      '',
    ].join('\n');
    const subHit = buildHit(submodulePatch, {
      findRow: (row) => row.kind === 'line',
    });
    assert.strictEqual(diffStagingItems(subHit, base), undefined);

    const utf16Patch = [
      'diff --git a/utf16.txt b/utf16.txt',
      'encoding utf-16le utf-16le',
      'index 1111111..2222222 100644',
      '--- a/utf16.txt',
      '+++ b/utf16.txt',
      '@@ -1 +1 @@',
      '-old',
      '+new',
      '',
    ].join('\n');
    const utf16Hit = buildHit(utf16Patch, {
      findRow: (row) => row.kind === 'line',
    });
    assert.strictEqual(diffStagingItems(utf16Hit, base), undefined);

    const mismatchedPatch = [
      'diff --git a/mixed.txt b/mixed.txt',
      'encoding utf-8 windows-1252',
      'index 1111111..2222222 100644',
      '--- a/mixed.txt',
      '+++ b/mixed.txt',
      '@@ -1 +1 @@',
      '-café',
      '+café!',
      '',
    ].join('\n');
    const mismatchedHit = buildHit(mismatchedPatch, {
      findRow: (row) => row.kind === 'line',
    });
    assert.strictEqual(diffStagingItems(mismatchedHit, base), undefined);

    const bareCrPatch = [
      'diff --git a/cr.txt b/cr.txt',
      'index 1111111..2222222 100644',
      '--- a/cr.txt',
      '+++ b/cr.txt',
      '@@ -1 +1 @@',
      '-foo\rbar',
      '+baz',
      '',
    ].join('\n');
    const bareCrHit = buildHit(bareCrPatch, {
      findRow: (row) => row.kind === 'line',
    });
    assert.strictEqual(diffStagingItems(bareCrHit, base), undefined);
  });

  test('rowSelectionOf excludes the trailing row when selection ends at column 0', () => {
    assert.deepStrictEqual(
      rowSelectionOf(0, {
        anchor: { start: 3, char: 0 },
        focus: { start: 6, char: 0 },
      }),
      { pane: 0, firstRow: 3, lastRow: 5 },
    );
    assert.deepStrictEqual(
      rowSelectionOf(1, {
        anchor: { start: 5, char: 4 },
        focus: { start: 3, char: 2 },
      }),
      { pane: 1, firstRow: 3, lastRow: 5 },
    );
    assert.strictEqual(
      rowSelectionOf(0, {
        anchor: { start: 3, char: 2 },
        focus: { start: 3, char: 2 },
      }),
      undefined,
    );
  });

  test('diffContextHitAt ignores keyboard menus without selection, anchors keyboard menus to selection inside the viewport, and rejects pointers outside the list box', () => {
    const files = parsePatch(twoHunkPatch);
    const rows = diffRows(files, new Map(), undefined, false, false);
    const measurements = rows.map((_, index) => ({
      start: index * 20,
      size: 20,
    }));
    const listBox = { left: 100, right: 500, top: 50, bottom: 250 };

    assert.strictEqual(
      diffContextHitAt({
        byKeyboard: true,
        clientX: 0,
        clientY: 0,
        listBox,
        spacerTop: -100,
        rows,
        files,
        measurements,
        selection: undefined,
      }),
      undefined,
    );

    const keyHit = diffContextHitAt({
      byKeyboard: true,
      clientX: 0,
      clientY: 0,
      listBox,
      spacerTop: -40,
      rows,
      files,
      measurements,
      selection: { pane: 0, firstRow: 4, lastRow: 5 },
    });
    assert.ok(keyHit !== undefined);
    assert.strictEqual(keyHit.rowIndex, 4);
    assert.strictEqual(keyHit.x, 124);
    assert.strictEqual(keyHit.y, 60);

    assert.strictEqual(
      diffContextHitAt({
        byKeyboard: false,
        clientX: 0,
        clientY: 0,
        listBox,
        spacerTop: -100,
        rows,
        files,
        measurements,
        selection: undefined,
      }),
      undefined,
    );

    const pointerHit = diffContextHitAt({
      byKeyboard: false,
      clientX: 200,
      clientY: 110,
      listBox,
      spacerTop: 50,
      rows,
      files,
      measurements,
      selection: undefined,
    });
    assert.ok(pointerHit !== undefined);
    assert.strictEqual(pointerHit.rowIndex, 3);
    assert.strictEqual(pointerHit.x, 200);
    assert.strictEqual(pointerHit.y, 110);
  });
});
