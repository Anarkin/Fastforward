import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  parsePatch,
  unquotePath,
} from '../../../../../components/diff/page/diff';

const lacking = (header: readonly string[], ...lines: string[]) =>
  parsePatch(
    [
      'diff --git a/a.md b/a.md',
      ...header,
      '--- a/a.md',
      '+++ b/a.md',
      '@@ -1,2 +1,2 @@',
      ' first',
      ...lines,
      '',
    ].join('\n'),
  )[0].noNewlineAtEnd;

suite('Patch parser', () => {
  test('numbers context, removed and added lines', () => {
    const files = parsePatch(
      [
        'diff --git a/src/a.ts b/src/a.ts',
        'index 1111111..2222222 100644',
        '--- a/src/a.ts',
        '+++ b/src/a.ts',
        '@@ -10,3 +10,3 @@ function a() {',
        ' keep',
        '-old',
        '+new',
        ' keep',
        '',
      ].join('\n'),
    );
    assert.strictEqual(files.length, 1);
    assert.strictEqual(files[0].path, 'src/a.ts');
    assert.deepStrictEqual(
      files[0].hunks[0].lines.map((line) => [
        line.kind,
        line.oldNumber,
        line.newNumber,
        line.text,
      ]),
      [
        ['context', 10, 10, 'keep'],
        ['removed', 11, undefined, 'old'],
        ['added', undefined, 11, 'new'],
        ['context', 12, 12, 'keep'],
      ],
    );
  });

  test('keeps the ids of both sides of a file, but not of a side it lacks', () => {
    const files = parsePatch(
      [
        'diff --git a/a.ts b/a.ts',
        'index 1111111..2222222 100644',
        'diff --git a/b.ts b/b.ts',
        'deleted file mode 100644',
        'index 3333333..0000000',
        'diff --git a/c.ts b/c.ts',
        'old mode 100644',
        'new mode 100755',
        '',
      ].join('\n'),
    );
    assert.deepStrictEqual(
      files.map((file) => file.blobs),
      [
        { old: '1111111', new: '2222222' },
        { old: '3333333', new: undefined },
        undefined,
      ],
    );
  });

  test('tells which side of a changed file alone lacks the newline at its end, leaving out a file added or deleted', () => {
    const modified = ['index 1111111..2222222 100644'];
    const noNewline = '\\ No newline at end of file';
    assert.strictEqual(lacking(modified, '-last', noNewline, '+last'), 'old');
    assert.strictEqual(
      lacking(modified, '-last', '+last', noNewline, '+more'),
      'new',
    );
    assert.strictEqual(lacking(modified, ' last', noNewline), undefined);
    assert.strictEqual(
      lacking(modified, '-last', noNewline, '+next', noNewline),
      undefined,
    );
    assert.strictEqual(lacking(modified, '-last', '+next'), undefined);
    assert.strictEqual(
      lacking(
        ['new file mode 100644', 'index 0000000..2222222'],
        '+last',
        noNewline,
      ),
      undefined,
    );
    assert.strictEqual(
      lacking(
        ['deleted file mode 120000', 'index 1111111..0000000'],
        '-target',
        noNewline,
      ),
      undefined,
    );
  });

  test('marks the very line a line break does not follow, on its side, so whitespace shown signs the line feed of every other line', () => {
    const [file] = parsePatch(
      [
        'diff --git a/n.txt b/n.txt',
        'index 1111111..2222222 100644',
        '--- a/n.txt',
        '+++ b/n.txt',
        '@@ -1,2 +1,2 @@',
        ' first',
        '-last',
        '\\ No newline at end of file',
        '+last',
      ].join('\n'),
    );
    assert.deepStrictEqual(
      file?.hunks.flatMap(({ lines }) =>
        lines.map(({ text, noLineFeed }) => [text, noLineFeed === true]),
      ),
      [
        ['first', false],
        ['last', true],
        ['last', false],
      ],
    );
  });

  test('breaks a line of a patch at a carriage return alone, as the editor and the viewer break it, the carriage return kept in its line with no line feed after it, numbering the lines after it on its side, in the hunks after it too, and keeps the carriage return of the last line without a line feed in it', () => {
    const [file] = parsePatch(
      [
        'diff --git a/m.txt b/m.txt',
        'index 1111111..2222222 100644',
        '--- a/m.txt',
        '+++ b/m.txt',
        '@@ -1,2 +1,2 @@',
        ' one\rtwo',
        '-old',
        '+new\rmore',
        '@@ -5 +5 @@',
        '-five',
        '+FIVE\r',
        '\\ No newline at end of file',
      ].join('\n'),
    );
    assert.deepStrictEqual(
      file?.hunks.map(({ lines }) =>
        lines.map(({ kind, oldNumber, newNumber, text, noLineFeed }) => [
          kind,
          oldNumber,
          newNumber,
          text,
          noLineFeed === true,
        ]),
      ),
      [
        [
          ['context', 1, 1, 'one\r', true],
          ['context', 2, 2, 'two', false],
          ['removed', 3, undefined, 'old', false],
          ['added', undefined, 3, 'new\r', true],
          ['added', undefined, 4, 'more', false],
        ],
        [
          ['removed', 6, undefined, 'five', false],
          ['added', undefined, 7, 'FIVE\r', true],
        ],
      ],
    );
  });

  test('takes paths with " b/" in them from the diff exactly', () => {
    const paths = parsePatch(
      [
        'diff --git a/x b/y.txt b/x b/y.txt',
        '--- a/x b/y.txt\t',
        '+++ b/x b/y.txt\t',
        '@@ -1 +1 @@',
        '-a',
        '+b',
        'diff --git a/docs/a b/old.md b/docs/a b/new.md',
        'similarity index 90%',
        'rename from docs/a b/old.md',
        'rename to docs/a b/new.md',
        'diff --git a/gone.txt b/gone.txt',
        'deleted file mode 100644',
        '--- a/gone.txt',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-bye',
        'diff --git a/x b/y.png b/x b/y.png',
        'Binary files a/x b/y.png and b/x b/y.png differ',
      ].join('\n'),
    ).map((file) => file.path);
    assert.deepStrictEqual(paths, [
      'x b/y.txt',
      'docs/a b/new.md',
      'gone.txt',
      'x b/y.png',
    ]);
  });

  test('takes the source and target of a copy or a rename, quoted or not', () => {
    const paths = parsePatch(
      [
        'diff --git a/x b/y b/z',
        'similarity index 100%',
        'copy from x',
        'copy to y b/z',
        'diff --git a/plain "b/tab\\there"',
        'similarity index 100%',
        'rename from plain',
        'rename to "tab\\there"',
        'diff --git "a/tab\\there" b/plain',
        'similarity index 100%',
        'rename from "tab\\there"',
        'rename to plain',
      ].join('\n'),
    ).map((file) => [file.oldPath, file.path]);
    assert.deepStrictEqual(paths, [
      ['x', 'y b/z'],
      ['plain', 'tab\there'],
      ['tab\there', 'plain'],
    ]);
  });

  test('takes the old and new mode of a file whose mode changed, and tells a copy from a rename', () => {
    const files = parsePatch(
      [
        'diff --git a/tool.sh b/tool.sh',
        'old mode 100644',
        'new mode 100755',
        'diff --git a/x b/y',
        'similarity index 100%',
        'copy from x',
        'copy to y',
        'diff --git a/p b/q',
        'similarity index 100%',
        'rename from p',
        'rename to q',
      ].join('\n'),
    );
    assert.deepStrictEqual(
      files.map((file) => [file.modeChange, file.copied]),
      [
        [{ old: '100644', new: '100755' }, undefined],
        [undefined, true],
        [undefined, undefined],
      ],
    );
  });

  test('unquotes paths git quotes', () => {
    assert.strictEqual(unquotePath('"back\\\\slash"'), 'back\\slash');
    assert.strictEqual(unquotePath('"a\\tb"'), 'a\tb');
    assert.strictEqual(unquotePath('"\\303\\251t\\303\\251.md"'), 'été.md');
    assert.strictEqual(unquotePath('plain.md'), 'plain.md');
    assert.strictEqual(unquotePath('"say \\"hi\\" 😀.md"'), 'say "hi" 😀.md');
    assert.strictEqual(unquotePath('"'), '"');
    assert.strictEqual(unquotePath('"foo\\"'), 'foo\\');
    assert.strictEqual(unquotePath('"\\1a"'), '\x01a');
    assert.strictEqual(unquotePath('"\\é\\😀"'), 'é😀');
    assert.strictEqual(unquotePath('"\\x"'), 'x');
    const [file] = parsePatch(
      [
        'diff --git "a/say \\"hi\\".md" "b/say \\"hi\\".md"',
        '--- "a/say \\"hi\\".md"',
        '+++ "b/say \\"hi\\".md"',
        '@@ -1 +1 @@',
        '-a',
        '+b',
      ].join('\n'),
    );
    assert.strictEqual(file.path, 'say "hi".md');
  });

  test('marks binary files and splits multiple files', () => {
    const files = parsePatch(
      [
        'diff --git a/image.png b/image.png',
        'Binary files a/image.png and b/image.png differ',
        'diff --git a/b.txt b/b.txt',
        '@@ -0,0 +1 @@',
        '+hello',
      ].join('\n'),
    );
    assert.deepStrictEqual(
      files.map((file) => [file.path, file.binary, file.hunks.length]),
      [
        ['image.png', true, 0],
        ['b.txt', false, 1],
      ],
    );
  });

  test('takes the text of each side that is a symbolic link for its target, as git stores a link as the path it points to, keeping the lines of a side that is a file', () => {
    const files = parsePatch(
      [
        'diff --git a/AGENTS.md b/AGENTS.md',
        'new file mode 120000',
        'index 0000000..100b938',
        '--- /dev/null',
        '+++ b/AGENTS.md',
        '@@ -0,0 +1 @@',
        '+docs/guides/agents/README.md',
        '\\ No newline at end of file',
        'diff --git a/gone b/gone',
        'deleted file mode 120000',
        'index 1111111..0000000',
        '--- a/gone',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-../../../README',
        '\\ No newline at end of file',
        'diff --git a/moved b/moved',
        'index 1111111..2222222 120000',
        '--- a/moved',
        '+++ b/moved',
        '@@ -1 +1 @@',
        '-README',
        '\\ No newline at end of file',
        '+docs/README',
        '\\ No newline at end of file',
        'diff --git a/f b/f',
        'deleted file mode 100644',
        'index ce01362..0000000',
        '--- a/f',
        '+++ /dev/null',
        '@@ -1 +0,0 @@',
        '-hello',
        'diff --git a/f b/f',
        'new file mode 120000',
        'index 0000000..eb4e8a8',
        '--- /dev/null',
        '+++ b/f',
        '@@ -0,0 +1 @@',
        '+target',
        '\\ No newline at end of file',
        'diff --git a/a.ts b/a.ts',
        'index 1111111..2222222 100644',
        '--- a/a.ts',
        '+++ b/a.ts',
        '@@ -1 +1 @@',
        '-old',
        '+new',
      ].join('\n'),
    );
    assert.deepStrictEqual(
      files.map((file) => [
        file.path,
        file.link,
        file.hunks.flatMap((hunk) => hunk.lines.map((line) => line.text)),
        file.noNewlineAtEnd,
      ]),
      [
        ['AGENTS.md', { new: 'docs/guides/agents/README.md' }, [], undefined],
        ['gone', { old: '../../../README' }, [], undefined],
        ['moved', { old: 'README', new: 'docs/README' }, [], undefined],
        ['f', { new: 'target' }, ['hello'], undefined],
        ['a.ts', undefined, ['old', 'new'], undefined],
      ],
    );
    assert.ok(!('link' in files[4]));
  });
});
