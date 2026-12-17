import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  patchBlobs,
  slicePatch,
} from '../../../../../tools/git/main/patchSlice';

const buf = (text: string) => Buffer.from(text, 'utf8');

const lines = (removed: number[], added: number[]) => ({
  removed: new Set(removed),
  added: new Set(added),
});

suite('Patch slicing for line-level staging and unstaging', () => {
  test('reads old and new blob hashes from the index line, treating zero hashes as absent', () => {
    const patch = buf(
      [
        'diff --git a/a.ts b/a.ts',
        'index 1111111111111111111111111111111111111111..2222222222222222222222222222222222222222 100644',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -1,1 +1,1 @@',
        '-a',
        '+b',
        '',
      ].join('\n'),
    );
    assert.deepStrictEqual(patchBlobs(patch), {
      old: '1111111111111111111111111111111111111111',
      new: '2222222222222222222222222222222222222222',
    });

    const added = buf(
      [
        'diff --git a/a.ts b/a.ts',
        'new file mode 100644',
        'index 0000000000000000000000000000000000000000..2222222222222222222222222222222222222222',
        '--- /dev/null',
        '+++ b/a.ts',
        '',
      ].join('\n'),
    );
    assert.deepStrictEqual(patchBlobs(added), {
      old: undefined,
      new: '2222222222222222222222222222222222222222',
    });
  });

  test('stages a subset of removed and added lines in a hunk, keeping unselected removals as context and dropping unselected additions', () => {
    const raw = buf(
      [
        'diff --git a/a.txt b/a.txt',
        'index 1111111..2222222 100644',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,4 +1,4 @@',
        ' one',
        '-two',
        '-three',
        '+TWO',
        '+THREE',
        ' four',
        '',
      ].join('\n'),
    );

    const sliced = slicePatch(raw, lines([2], [2]), false);
    assert.strictEqual(
      sliced?.toString('utf8'),
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,4 +1,4 @@',
        ' one',
        '-two',
        '+TWO',
        ' three',
        ' four',
        '',
      ].join('\n'),
    );
  });

  test('unstages a subset of lines in reverse, keeping unselected additions as context and omitting unselected removals', () => {
    const raw = buf(
      [
        'diff --git a/a.txt b/a.txt',
        'index 1111111..2222222 100644',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,3 +1,4 @@',
        ' A',
        '-B',
        '+X',
        '+Y',
        ' C',
        '',
      ].join('\n'),
    );

    const sliced = slicePatch(raw, lines([], [2]), true);
    assert.strictEqual(
      sliced?.toString('utf8'),
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,3 +1,4 @@',
        ' A',
        '+X',
        ' Y',
        ' C',
        '',
      ].join('\n'),
    );
  });

  test('tracks cumulative line-number shifts across multiple hunks when staging and unstaging', () => {
    const raw = buf(
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,3 +1,5 @@',
        ' a',
        '+x1',
        '+x2',
        ' b',
        ' c',
        '@@ -15,3 +17,4 @@',
        ' m',
        '+z',
        ' n',
        ' o',
        '',
      ].join('\n'),
    );

    const unstageSecondOnly = slicePatch(raw, lines([], [18]), true);
    assert.strictEqual(
      unstageSecondOnly?.toString('utf8'),
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -17,3 +17,4 @@',
        ' m',
        '+z',
        ' n',
        ' o',
        '',
      ].join('\n'),
    );

    const unstageOneInEach = slicePatch(raw, lines([], [2, 18]), true);
    assert.strictEqual(
      unstageOneInEach?.toString('utf8'),
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,4 +1,5 @@',
        ' a',
        '+x1',
        ' x2',
        ' b',
        ' c',
        '@@ -16,3 +17,4 @@',
        ' m',
        '+z',
        ' n',
        ' o',
        '',
      ].join('\n'),
    );
  });

  test('rewrites deleted file headers when only some deletions are staged, and new file headers when only some additions are unstaged', () => {
    const deleted = buf(
      [
        'diff --git a/gone.txt b/gone.txt',
        'deleted file mode 100644',
        '--- a/gone.txt',
        '+++ /dev/null',
        '@@ -1,3 +0,0 @@',
        '-a',
        '-b',
        '-c',
        '',
      ].join('\n'),
    );

    assert.strictEqual(
      slicePatch(deleted, lines([2], []), false)?.toString('utf8'),
      [
        'diff --git a/gone.txt b/gone.txt',
        '--- a/gone.txt',
        '+++ b/gone.txt',
        '@@ -1,3 +1,2 @@',
        ' a',
        '-b',
        ' c',
        '',
      ].join('\n'),
    );

    assert.strictEqual(
      slicePatch(deleted, lines([1, 2, 3], []), false)?.toString('utf8'),
      [
        'diff --git a/gone.txt b/gone.txt',
        'deleted file mode 100644',
        '--- a/gone.txt',
        '+++ /dev/null',
        '@@ -1,3 +0,0 @@',
        '-a',
        '-b',
        '-c',
        '',
      ].join('\n'),
    );

    const added = buf(
      [
        'diff --git a/new.txt b/new.txt',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/new.txt',
        '@@ -0,0 +1,3 @@',
        '+a',
        '+b',
        '+c',
        '',
      ].join('\n'),
    );

    assert.strictEqual(
      slicePatch(added, lines([], [2]), true)?.toString('utf8'),
      [
        'diff --git a/new.txt b/new.txt',
        '--- a/new.txt',
        '+++ b/new.txt',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );

    assert.strictEqual(
      slicePatch(added, lines([], [1, 2, 3]), true)?.toString('utf8'),
      [
        'diff --git a/new.txt b/new.txt',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/new.txt',
        '@@ -0,0 +1,3 @@',
        '+a',
        '+b',
        '+c',
        '',
      ].join('\n'),
    );
  });

  test('splits a no-newline line turned context when an added line follows it during staging', () => {
    const raw = buf(
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1 +1,2 @@',
        '-foo',
        '\\ No newline at end of file',
        '+foo',
        '+bar',
        '',
      ].join('\n'),
    );

    assert.strictEqual(
      slicePatch(raw, lines([], [2]), false)?.toString('utf8'),
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,1 +1,2 @@',
        '-foo',
        '\\ No newline at end of file',
        '+foo',
        '+bar',
        '',
      ].join('\n'),
    );
  });

  test('flattens rename headers when partially unstaging content of a renamed file and strips mode-only changes', () => {
    const raw = buf(
      [
        'diff --git a/old.ts b/new.ts',
        'old mode 100644',
        'new mode 100755',
        'similarity index 80%',
        'rename from old.ts',
        'rename to new.ts',
        '--- a/old.ts',
        '+++ b/new.ts',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );

    assert.strictEqual(
      slicePatch(raw, lines([], [2]), true)?.toString('utf8'),
      [
        'diff --git a/new.ts b/new.ts',
        '--- a/new.ts',
        '+++ b/new.ts',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );
  });

  test('preserves CRLF and arbitrary non-UTF-8 bytes byte-for-byte', () => {
    const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9, 0x0d]);
    const raw = Buffer.concat([
      buf(
        'diff --git a/a.txt b/a.txt\n--- a/a.txt\n+++ b/a.txt\n@@ -1,1 +1,2 @@\n ',
      ),
      latin,
      buf('\n+'),
      latin,
      buf('\n'),
    ]);
    const sliced = slicePatch(raw, lines([], [2]), false);
    assert.ok(sliced !== undefined);
    assert.ok(sliced.includes(latin));
  });

  test('rejects symlink and submodule patches', () => {
    const symlink = buf(
      [
        'diff --git a/link b/link',
        'index 1111111..2222222 120000',
        '--- a/link',
        '+++ b/link',
        '@@ -1 +1 @@',
        '-old',
        '+new',
        '',
      ].join('\n'),
    );
    const submodule = buf(
      [
        'diff --git a/sub b/sub',
        'index 1111111..2222222 160000',
        '--- a/sub',
        '+++ b/sub',
        '@@ -1 +1 @@',
        '-Subproject commit 1111111',
        '+Subproject commit 2222222',
        '',
      ].join('\n'),
    );
    assert.strictEqual(slicePatch(symlink, lines([1], [1]), false), undefined);
    assert.strictEqual(
      slicePatch(submodule, lines([1], [1]), false),
      undefined,
    );
  });

  test('rejects multi-section and typechange patches and selections containing lines absent from the raw patch', () => {
    const typechange = buf(
      [
        'diff --git a/item b/item',
        'deleted file mode 100644',
        'index 1111111..0000000',
        '--- a/item',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-old',
        'diff --git a/item b/item',
        'new file mode 120000',
        'index 0000000..2222222',
        '--- /dev/null',
        '+++ b/item',
        '@@ -0,0 +1 @@',
        '+target',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(typechange, lines([1], []), false),
      undefined,
    );

    const multiFile = buf(
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1 +1 @@',
        '-a',
        '+A',
        'diff --git a/b.txt b/b.txt',
        '--- a/b.txt',
        '+++ b/b.txt',
        '@@ -1 +1 @@',
        '-b',
        '+B',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(multiFile, lines([1], [1]), false),
      undefined,
    );

    const single = buf(
      [
        'diff --git a/a.txt b/a.txt',
        '--- a/a.txt',
        '+++ b/a.txt',
        '@@ -1,2 +1,2 @@',
        ' same',
        '-old',
        '+new',
        '',
      ].join('\n'),
    );
    assert.strictEqual(slicePatch(single, lines([1], []), false), undefined);
    assert.strictEqual(slicePatch(single, lines([2], [1]), false), undefined);
  });

  test('handles space-containing and C-quoted filenames when rewriting headers', () => {
    const spacedRename = buf(
      [
        'diff --git a/old file.txt b/new file.txt',
        'similarity index 80%',
        'rename from old file.txt',
        'rename to new file.txt',
        '--- a/old file.txt\t',
        '+++ b/new file.txt\t',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(spacedRename, lines([], [2]), true)?.toString('utf8'),
      [
        'diff --git a/new file.txt b/new file.txt',
        '--- a/new file.txt',
        '+++ b/new file.txt\t',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );

    const quotedRename = buf(
      [
        'diff --git "a/old \\"q\\".txt" "b/new \\"q\\".txt"',
        'similarity index 80%',
        'rename from "old \\"q\\".txt"',
        'rename to "new \\"q\\".txt"',
        '--- "a/old \\"q\\".txt"',
        '+++ "b/new \\"q\\".txt"',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(quotedRename, lines([], [2]), true)?.toString('utf8'),
      [
        'diff --git "a/new \\"q\\".txt" "b/new \\"q\\".txt"',
        '--- "a/new \\"q\\".txt"',
        '+++ "b/new \\"q\\".txt"',
        '@@ -1,2 +1,3 @@',
        ' a',
        '+b',
        ' c',
        '',
      ].join('\n'),
    );

    const quotedNew = buf(
      [
        'diff --git "a/say \\"hi\\".md" "b/say \\"hi\\".md"',
        'new file mode 100644',
        '--- /dev/null',
        '+++ "b/say \\"hi\\".md"',
        '@@ -0,0 +1,2 @@',
        '+a',
        '+b',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(quotedNew, lines([], [2]), true)?.toString('utf8'),
      [
        'diff --git "a/say \\"hi\\".md" "b/say \\"hi\\".md"',
        '--- "a/say \\"hi\\".md"',
        '+++ "b/say \\"hi\\".md"',
        '@@ -1,1 +1,2 @@',
        ' a',
        '+b',
        '',
      ].join('\n'),
    );
  });

  test('preserves CRLF endings when normalizing no-newline lines during stage and discard', () => {
    const stageRaw = buf(
      [
        'diff --git a/crlf.txt b/crlf.txt',
        '--- a/crlf.txt',
        '+++ b/crlf.txt',
        '@@ -1,2 +1,3 @@',
        ' a\r',
        '-b',
        '\\ No newline at end of file',
        '+b\r',
        '+c\r',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(stageRaw, lines([], [3]), false)?.toString('utf8'),
      [
        'diff --git a/crlf.txt b/crlf.txt',
        '--- a/crlf.txt',
        '+++ b/crlf.txt',
        '@@ -1,2 +1,3 @@',
        ' a\r',
        '-b',
        '\\ No newline at end of file',
        '+b\r',
        '+c\r',
        '',
      ].join('\n'),
    );

    const discardRaw = buf(
      [
        'diff --git a/crlf.txt b/crlf.txt',
        '--- a/crlf.txt',
        '+++ b/crlf.txt',
        '@@ -1,3 +1,2 @@',
        ' a\r',
        '-b\r',
        '-c\r',
        '+b',
        '\\ No newline at end of file',
        '',
      ].join('\n'),
    );
    assert.strictEqual(
      slicePatch(discardRaw, lines([3], []), true)?.toString('utf8'),
      [
        'diff --git a/crlf.txt b/crlf.txt',
        '--- a/crlf.txt',
        '+++ b/crlf.txt',
        '@@ -1,3 +1,2 @@',
        ' a\r',
        '-b\r',
        '+b',
        '\\ No newline at end of file',
        '-c\r',
        '',
      ].join('\n'),
    );
  });
});
