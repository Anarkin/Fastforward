import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import {
  coloredText,
  rowSegments,
  wholeText,
  withPart,
} from '../../../../../components/viewer/page/textColors';
import type { TextEncoding } from '../../../../../components/encodings/shared/textEncodings';
import { bytesOf } from '../../../../../components/viewer/page/encodedBytes';
import { packedPart } from '../../../../../components/syntax/page/parts';
import type { LineRanges } from '../../../../../components/syntax/page/engine';

const row = (start: number, end: number, text: string) => ({
  start,
  end,
  text,
});

const colored = (
  text: string,
  lines: LineRanges,
  encoding: TextEncoding = 'utf-8',
  marked = false,
) => withPart(coloredText(text, encoding, marked), packedPart(lines, 0, true));

const keyword = [{ start: 0, end: 3, kind: 'keyword' as const }];

suite('Colors of the rows of a file viewed', () => {
  test('colors a row by the ranges of its line, found by its byte position', () => {
    const text = colored('let a = 1;\nconst b = "x";\n', [
      [{ start: 0, end: 3, kind: 'keyword' }],
      [
        { start: 0, end: 5, kind: 'keyword' },
        { start: 10, end: 13, kind: 'string' },
      ],
    ]);

    assert.deepStrictEqual(rowSegments(text, row(11, 26, 'const b = "x";')), [
      { text: 'const', kind: 'keyword' },
      { text: ' b = ' },
      { text: '"x"', kind: 'string' },
      { text: ';' },
    ]);
  });

  test('counts the bytes of characters beyond ASCII, and the carriage returns of Windows line ends, coloring a row that keeps its carriage return too', () => {
    const text = colored('// é\r\nlet x;\r\n', [
      [{ start: 0, end: 5, kind: 'comment' }],
      [{ start: 0, end: 3, kind: 'keyword' }],
    ]);

    assert.deepStrictEqual(rowSegments(text, row(0, 7, '// é')), [
      { text: '// é', kind: 'comment' },
    ]);
    assert.deepStrictEqual(rowSegments(text, row(7, 15, 'let x;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' x;' },
    ]);
    assert.deepStrictEqual(rowSegments(text, row(7, 15, 'let x;\r')), [
      { text: 'let', kind: 'keyword' },
      { text: ' x;\r' },
    ]);
  });

  test('colors the line after a carriage return alone as a line of its own, giving the colorer the text broken where the viewer breaks its rows, as the editor colors it, and the text as it is while it has no such carriage return', () => {
    const text = colored('// a\rlet x;\n', [
      [{ start: 0, end: 5, kind: 'comment' }],
      [{ start: 0, end: 3, kind: 'keyword' }],
    ]);

    assert.strictEqual(text.code, '// a\r\nlet x;');
    assert.deepStrictEqual(rowSegments(text, row(0, 5, '// a\r')), [
      { text: '// a\r', kind: 'comment' },
    ]);
    assert.deepStrictEqual(rowSegments(text, row(5, 12, 'let x;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' x;' },
    ]);
    const plain = 'let x;\r\nlet y;\n';
    assert.strictEqual(coloredText(plain, 'utf-8', false).code, plain);
  });

  test('counts a byte a character in a code page of one byte a character', () => {
    const text = colored(
      '// é\r\nlet x;\r\n',
      [[{ start: 0, end: 4, kind: 'comment' }], keyword],
      'windows-1252',
    );

    assert.deepStrictEqual(rowSegments(text, row(6, 14, 'let x;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' x;' },
    ]);
  });

  test('counts two bytes a unit of UTF-16, for characters beyond ASCII and line ends too', () => {
    const text = colored(
      '// é\r\nlet x;\r\n',
      [[{ start: 0, end: 4, kind: 'comment' }], keyword],
      'utf-16le',
    );

    assert.deepStrictEqual(rowSegments(text, row(0, 12, '// é')), [
      { text: '// é', kind: 'comment' },
    ]);
    assert.deepStrictEqual(rowSegments(text, row(12, 28, 'let x;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' x;' },
    ]);
  });

  test('starts each line where bytesOf counts it, a surrogate pair four bytes of UTF-8 and a lone surrogate three, in UTF-8, UTF-16 and a code page alike', () => {
    const lines = ['a😀b', '\ud800x', 'y\udc00', 'é€'];
    const startsIn = (encoding: TextEncoding) =>
      lines.map((_, index) =>
        lines
          .slice(0, index)
          .reduce(
            (at, line) =>
              at +
              bytesOf(line, 0, line.length, encoding) +
              bytesOf('\n', 0, 1, encoding),
            0,
          ),
      );

    assert.deepStrictEqual(startsIn('utf-8'), [0, 7, 12, 17]);
    assert.deepStrictEqual(startsIn('utf-16le'), [0, 10, 16, 22]);
    assert.deepStrictEqual(startsIn('windows-1252'), [0, 5, 8, 11]);
    for (const encoding of ['utf-8', 'utf-16le', 'windows-1252'] as const) {
      assert.deepStrictEqual(
        coloredText(lines.join('\n'), encoding, false).lineStarts,
        startsIn(encoding),
      );
    }
  });

  test('colors a row that starts after a surrogate pair or a lone surrogate of its line, where bytesOf counts it', () => {
    for (const before of ['x😀', '\ud800', '\udc00x']) {
      const line = `${before}let a;`;
      const text = colored(line, [
        [{ start: before.length, end: before.length + 3, kind: 'keyword' }],
      ]);
      const start = bytesOf(line, 0, before.length, 'utf-8');

      assert.deepStrictEqual(
        rowSegments(text, row(start, start + 6, 'let a;')),
        [{ text: 'let', kind: 'keyword' }, { text: ' a;' }],
      );
    }
  });

  test('counts the byte order mark of UTF-8 before the first line, leaving it plain on the first row, which has it', () => {
    const text = colored('let a;\nlet b;\n', [keyword, keyword], 'utf-8', true);

    assert.deepStrictEqual(rowSegments(text, row(0, 10, '﻿let a;')), [
      { text: '﻿' },
      { text: 'let', kind: 'keyword' },
      { text: ' a;' },
    ]);
    assert.deepStrictEqual(rowSegments(text, row(10, 17, 'let b;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' b;' },
    ]);
  });

  test('counts the byte order mark of UTF-16 before the first line, which the first row leaves out though it starts at the start of the file', () => {
    const text = colored(
      'let a;\nlet b;\n',
      [keyword, keyword],
      'utf-16be',
      true,
    );

    assert.deepStrictEqual(rowSegments(text, row(0, 16, 'let a;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' a;' },
    ]);
    assert.deepStrictEqual(rowSegments(text, row(16, 30, 'let b;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' b;' },
    ]);
  });

  test('takes the byte order mark off the whole text, noting it was there, as the rows count its bytes', () => {
    assert.deepStrictEqual(wholeText('﻿let a;'), {
      text: 'let a;',
      marked: true,
    });
    assert.deepStrictEqual(wholeText('let a;'), {
      text: 'let a;',
      marked: false,
    });
  });

  test('colors a row that is a later part of a long line from where it starts in the line', () => {
    const line = `${'é'.repeat(3)}"tail"`;
    const text = colored(line, [[{ start: 3, end: 9, kind: 'string' }]]);

    assert.deepStrictEqual(rowSegments(text, row(6, 12, '"tail"')), [
      { text: '"tail"', kind: 'string' },
    ]);
  });

  test('leaves a row plain when the text colored no longer has it, as when the file changed since', () => {
    const text = colored('let a;\n', [[{ start: 0, end: 3, kind: 'keyword' }]]);

    assert.strictEqual(rowSegments(text, row(0, 7, 'var a;')), undefined);
    assert.strictEqual(rowSegments(text, row(40, 47, 'let a;')), undefined);
  });

  test('leaves the rows of lines not colored yet plain, coloring each once its part comes, and starts over on a part from the first line again', () => {
    const first = withPart(
      coloredText('let a;\nlet b;\n', 'utf-8', false),
      packedPart([keyword], 0, false),
    );
    const second = row(7, 14, 'let b;');

    assert.strictEqual(rowSegments(first, second), undefined);
    const both = withPart(first, packedPart([keyword], 1, true));
    assert.deepStrictEqual(rowSegments(both, second), [
      { text: 'let', kind: 'keyword' },
      { text: ' b;' },
    ]);
    const again = withPart(both, packedPart([keyword], 0, false));
    assert.strictEqual(rowSegments(again, second), undefined);
    assert.deepStrictEqual(rowSegments(again, row(0, 7, 'let a;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' a;' },
    ]);
  });

  test('leaves the rows of a line too long to color plain at once, rather than counting the bytes of the line up to each, as a line of megabytes made every row shown take long', () => {
    const line = '"x":1,'.repeat(400_000);
    const text = colored(`let a;\n${line}\n`, [
      [{ start: 0, end: 3, kind: 'keyword' }],
      [],
    ]);
    const walk = vi.spyOn(String.prototype, Symbol.iterator);
    try {
      for (let index = 0; index < 100; index++) {
        const start = 7 + 2_000_000 + index * 4096;
        assert.strictEqual(
          rowSegments(text, {
            start,
            end: start + 4096,
            text: line.slice(start - 7, start - 7 + 4096),
          }),
          undefined,
        );
      }
      assert.strictEqual(
        walk.mock.contexts.filter((walked) => String(walked) === line).length,
        0,
      );
    } finally {
      walk.mockRestore();
    }
  });

  test('colors the rows of a long line of many tokens from the ranges of each row, rather than the ranges and characters of the whole line for every row', () => {
    const line = 'a+b;'.repeat(5000);
    const ranges = Array.from({ length: 10_000 }, (_, index) => ({
      start: index * 2,
      end: index * 2 + 1,
      kind: 'keyword' as const,
    }));
    const part = packedPart([ranges], 0, true);
    let reads = 0;
    const counted = new Proxy(part.ranges, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) {
          reads += 1;
        }
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
    const text = withPart(coloredText(`${line}\n`, 'utf-8', false), {
      ...part,
      ranges: counted,
    });
    const rows = Array.from({ length: 200 }, (_, index) =>
      row(
        index * 100,
        index * 100 + 100,
        line.slice(index * 100, index * 100 + 100),
      ),
    );
    for (let pass = 0; pass < 10; pass++) {
      for (const each of rows) {
        assert.strictEqual(rowSegments(text, each)?.length, 100);
      }
    }

    assert.ok(reads < 10 * 200 * 150, `${reads} ranges read`);
    assert.deepStrictEqual(rowSegments(text, rows[199])?.slice(0, 2), [
      { text: 'a', kind: 'keyword' },
      { text: '+' },
    ]);
  });

  test('keeps syntax highlighting aligned after invalid UTF-8 bytes when authoritative lineStarts are provided, including on cut rows containing replacement characters', () => {
    const base = coloredText('// \ufffd\nlet x = 1;\n', 'utf-8', false, [0, 5]);
    const text = withPart(
      base,
      packedPart(
        [
          [{ start: 0, end: 4, kind: 'comment' }],
          [{ start: 0, end: 3, kind: 'keyword' }],
        ],
        0,
        true,
      ),
    );
    assert.deepStrictEqual(rowSegments(text, row(5, 16, 'let x = 1;')), [
      { text: 'let', kind: 'keyword' },
      { text: ' x = 1;' },
    ]);

    const cutLine = withPart(
      coloredText('\ufffd\ufffdabcd let tail;', 'utf-8', false, [0]),
      packedPart([[{ start: 7, end: 10, kind: 'keyword' }]], 0, true),
    );
    assert.deepStrictEqual(rowSegments(cutLine, row(6, 16, ' let tail;')), [
      { text: ' ' },
      { text: 'let', kind: 'keyword' },
      { text: ' tail;' },
    ]);
  });
});
