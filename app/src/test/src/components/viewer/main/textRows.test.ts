import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  lineStartsIn,
  readBudgetBytes,
  rowStartAt,
  rowsBefore,
  rowsFrom,
} from '../../../../../components/viewer/main/textRows';
import { codingOf } from '../../../../../components/encodings/main/textCodings';
import { blockBytes, type ReadBytes } from '../../../../../lib/main/fileBlocks';
import {
  rowBytes,
  wholeLineBytes,
} from '../../../../../components/viewer/shared/protocol';

function inMemory(text: string | Buffer): {
  readonly read: ReadBytes;
  readonly size: number;
  readonly reads: number[];
} {
  const bytes = typeof text === 'string' ? Buffer.from(text) : text;
  const reads: number[] = [];
  return {
    read: (position, length) => {
      reads.push(length);
      return Promise.resolve(
        bytes.subarray(position, Math.min(bytes.length, position + length)),
      );
    },
    size: bytes.length,
    reads,
  };
}

const texts = (rows: readonly { readonly text: string }[]) =>
  rows.map((row) => row.text);

const cuts = (rows: readonly { readonly cut?: true }[]) =>
  rows.map((row) => row.cut === true);

const spans = (rows: readonly { start: number; end: number }[]) =>
  rows.map((row) => [row.start, row.end]);

suite('Rows of text of a file', () => {
  test('splits at line ends, keeping the carriage return of Windows line ends as the diff does, so whitespace shown marks it, signing the line feed of each line that has one, the last line of a file without one left unsigned, read forwards and backwards alike, and gives each row its bytes', async () => {
    const { read, size } = inMemory('one\r\ntwo\n\nthree');
    const rows = [
      { start: 0, end: 5, text: 'one\r', ending: '␊' },
      { start: 5, end: 9, text: 'two', ending: '␊' },
      { start: 9, end: 10, text: '', ending: '␊' },
      { start: 10, end: 15, text: 'three' },
    ];

    assert.deepStrictEqual(await rowsFrom(read, size, 0, 10), rows);
    assert.deepStrictEqual(await rowsBefore(read, size, size, 10), rows);
    assert.deepStrictEqual(texts(await rowsFrom(read, size, 5, 2)), [
      'two',
      '',
    ]);
  });

  test('ends a line at a carriage return no line feed follows too, as the editor does, the carriage return kept in its row and no line feed signed after it, read forwards and backwards alike, in UTF-16 too, rather than running on into the next line', async () => {
    const text = 'one\rtwo\r\nthree\n\rfour\r';
    const rows = [
      { start: 0, end: 4, text: 'one\r' },
      { start: 4, end: 9, text: 'two\r', ending: '␊' },
      { start: 9, end: 15, text: 'three', ending: '␊' },
      { start: 15, end: 16, text: '\r' },
      { start: 16, end: 21, text: 'four\r' },
    ];
    const { read, size } = inMemory(text);

    assert.deepStrictEqual(await rowsFrom(read, size, 0, 10), rows);
    assert.deepStrictEqual(await rowsBefore(read, size, size, 10), rows);
    assert.deepStrictEqual(texts(await rowsFrom(read, size, 4, 1)), ['two\r']);
    assert.deepStrictEqual(texts(await rowsBefore(read, size, 9, 1)), [
      'two\r',
    ]);
    assert.deepStrictEqual(
      await Promise.all([2, 4, 8, 15, 17].map((at) => rowStartAt(read, at))),
      [0, 4, 4, 15, 16],
    );

    const wide = inMemory(Buffer.from(text, 'utf16le'));
    const coding = codingOf('utf-16le');
    const doubled = rows.map(({ start, end, ...row }) => ({
      ...row,
      start: start * 2,
      end: end * 2,
    }));
    assert.deepStrictEqual(
      await rowsFrom(wide.read, wide.size, 0, 10, coding),
      doubled,
    );
    assert.deepStrictEqual(
      await rowsBefore(wide.read, wide.size, wide.size, 10, coding),
      doubled,
    );
  });

  test('takes a carriage return and the line feed after it for one line end where a read of a block of the file falls between them', async () => {
    const before = blockBytes - 1 - 'abc'.length;
    const filler = `${'y'.repeat(99)}\n`;
    const head = filler.repeat(Math.floor(before / filler.length) - 1);
    const last = 'z'.repeat(before - head.length - 1);
    const { read, size } = inMemory(`${head}${last}\nabc\r\nnext\n`);

    const rows = await rowsFrom(read, size, 0, 10_000);

    assert.strictEqual(`${head}${last}\nabc`.length, blockBytes - 1);
    assert.deepStrictEqual(rows.slice(-3), [
      {
        start: before - last.length - 1,
        end: before,
        text: last,
        ending: '␊',
      },
      { start: before, end: before + 5, text: 'abc\r', ending: '␊' },
      { start: before + 5, end: size, text: 'next', ending: '␊' },
    ]);
  });

  test('starts the first row of a file of UTF-8 after its byte order mark, which the encoding button names, read forwards and backwards alike, as the text of the row held it as a character drawn as an invisible one, marking it as the row the text opens with, as the page took a row starting past byte 0 for one with more above it and never put the thumb at the top', async () => {
    const { read, size } = inMemory(
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('ab\ncd')]),
    );
    const rows = [
      { start: 3, end: 6, text: 'ab', ending: '␊', opensText: true },
      { start: 6, end: 8, text: 'cd' },
    ];

    assert.deepStrictEqual(await rowsFrom(read, size, 0, 10), rows);
    assert.deepStrictEqual(await rowsBefore(read, size, size, 10), rows);
    assert.deepStrictEqual(
      await Promise.all([0, 1, 4, 7].map((at) => rowStartAt(read, at))),
      [3, 3, 3, 6],
    );
  });

  test('breaks a line longer than it keeps whole into rows, never inside a character', async () => {
    const line = `${'a'.repeat(rowBytes - 1)}é${'b'.repeat(wholeLineBytes)}`;
    const { read, size } = inMemory(`${line}\nnext`);

    const rows = await rowsFrom(read, size, 0, 100);

    assert.deepStrictEqual(texts(rows).slice(0, 2), [
      'a'.repeat(rowBytes - 1),
      `é${'b'.repeat(rowBytes - 1)}`,
    ]);
    assert.strictEqual(rows[1]?.start, rowBytes - 1);
    assert.strictEqual(texts(rows).join(''), `${line}next`);
  });

  test('keeps a line of up to 64 KiB whole, as the diff shows it, read forwards or backwards, from its start or from within it', async () => {
    const long = `${'x'.repeat(wholeLineBytes - 6)} last`;
    const { read, size } = inMemory(`one\n${long}\ntwo\n`);
    const end = 4 + long.length + 1;

    assert.strictEqual(
      new TextEncoder().encode(long).length,
      wholeLineBytes - 1,
    );
    assert.deepStrictEqual(texts(await rowsFrom(read, size, 0, 10)), [
      'one',
      long,
      'two',
    ]);
    for (const within of [4, 4 + rowBytes + 7, end - 2]) {
      assert.strictEqual(await rowStartAt(read, within), 4, String(within));
    }
    assert.deepStrictEqual(texts(await rowsBefore(read, size, end, 10)), [
      'one',
      long,
    ]);
    assert.deepStrictEqual(spans(await rowsBefore(read, size, end, 1)), [
      [4, end],
    ]);
  });

  test('stops reading rows once those read hold the bytes asked for, after the rows asked for at least, forwards and backwards', async () => {
    const line = 'x'.repeat(9999);
    const { read, size } = inMemory(`${line}\n`.repeat(100));
    const budget = { least: 3, bytes: 25_000 };

    assert.strictEqual(
      (await rowsFrom(read, size, 0, 100, undefined, budget)).length,
      3,
    );
    assert.strictEqual(
      (await rowsBefore(read, size, size, 100, undefined, budget)).length,
      3,
    );
    assert.strictEqual(
      (await rowsFrom(read, size, 0, 100, undefined, { ...budget, least: 5 }))
        .length,
      5,
    );
    assert.strictEqual(
      (await rowsFrom(read, size, 0, 2, undefined, budget)).length,
      2,
    );
  });

  test('reads backwards the rows ending where a row starts, long lines too', async () => {
    const long = 'x'.repeat(wholeLineBytes + rowBytes * 2 + 5);
    const { read, size } = inMemory(`one\ntwo\n${long}\nlast`);
    const forward = await rowsFrom(read, size, 0, 10);
    const lastStart = forward.at(-1)?.start ?? 0;

    const backward = await rowsBefore(read, size, lastStart, 10);

    assert.deepStrictEqual(texts(backward), texts(forward.slice(0, -1)));
    assert.deepStrictEqual(
      backward.map((row) => [row.start, row.end]),
      forward.slice(0, -1).map((row) => [row.start, row.end]),
    );
  });

  test('finds the row any byte is in from a few bytes around it, at the start, the end and within a line', async () => {
    const { read, size } = inMemory('one\ntwo\nthree\n');

    assert.strictEqual(await rowStartAt(read, 0), 0);
    assert.strictEqual(await rowStartAt(read, 2), 0);
    assert.strictEqual(await rowStartAt(read, 4), 4);
    assert.strictEqual(await rowStartAt(read, 6), 4);
    assert.strictEqual(await rowStartAt(read, size), size);
  });

  test('reads only around the place asked for, whatever the size of the file', async () => {
    const lines = Array.from(
      { length: 200_000 },
      (_, index) => `line ${index}`,
    ).join('\n');
    const { read, size, reads } = inMemory(lines);

    const start = await rowStartAt(read, Math.floor(size / 2));
    const rows = await rowsFrom(read, size, start, 40);
    const before = await rowsBefore(read, size, start, 40);

    assert.strictEqual(rows.length, 40);
    assert.strictEqual(before.length, 40);
    assert.ok(
      reads.reduce((sum, length) => sum + length, 0) < 1_000_000,
      String(reads.length),
    );
    assert.strictEqual(before.at(-1)?.end, rows[0]?.start);
  });

  test('reads UTF-16 of either byte order, a line ending only where a whole unit is one, and its carriage returns kept', async () => {
    for (const encoding of ['utf-16le', 'utf-16be'] as const) {
      const little = Buffer.from('one\r\n਀two\né\n', 'utf16le');
      const bytes = encoding === 'utf-16le' ? little : little.swap16();
      const { read, size } = inMemory(bytes);
      const coding = codingOf(encoding);

      const rows = await rowsFrom(read, size, 0, 10, coding);

      assert.deepStrictEqual(texts(rows), ['one\r', '਀two', 'é'], encoding);
      assert.deepStrictEqual(
        rows.map((row) => [row.start, row.end]),
        [
          [0, 10],
          [10, 20],
          [20, 24],
        ],
        encoding,
      );
      assert.deepStrictEqual(
        texts(await rowsBefore(read, size, 20, 10, coding)),
        ['one\r', '਀two'],
        encoding,
      );
      assert.strictEqual(await rowStartAt(read, 15, coding), 10, encoding);
    }
  });

  test('breaks a long line of UTF-16 between characters, never inside a pair of surrogates', async () => {
    const line = `${'a'.repeat(rowBytes / 2 - 1)}\u{1f600}${'b'.repeat(wholeLineBytes)}`;
    const { read, size } = inMemory(Buffer.from(line, 'utf16le'));

    const rows = await rowsFrom(read, size, 0, 100, codingOf('utf-16le'));

    assert.deepStrictEqual(texts(rows).slice(0, 2), [
      'a'.repeat(rowBytes / 2 - 1),
      `\u{1f600}${'b'.repeat(rowBytes / 2 - 1)}`,
    ]);
  });

  test('reads a single byte encoding, every byte a character', async () => {
    const { read, size } = inMemory(Buffer.from([0x8a, 0x61, 0x0a, 0xe8]));

    assert.deepStrictEqual(
      texts(await rowsFrom(read, size, 0, 10, codingOf('windows-1250'))),
      ['Ša', 'č'],
    );
  });

  test('cuts a line longer than it keeps whole at the same places wherever it is read from, at each multiple of the bytes of a row in the file, so its rows stay as they are while more of them are read', async () => {
    const long = 'x'.repeat(wholeLineBytes + rowBytes * 3 + 100);
    const { read, size } = inMemory(`one\n${long}\nlast`);
    const forward = await rowsFrom(read, size, 0, 100);
    const multiples = Array.from(
      { length: Math.floor((long.length + 4) / rowBytes) },
      (_, index) => (index + 1) * rowBytes,
    );

    assert.deepStrictEqual(spans(forward), [
      [0, 4],
      ...[4, ...multiples].map((start, index) => [
        start,
        multiples[index] ?? long.length + 5,
      ]),
      [long.length + 5, size],
    ]);
    for (const byte of [
      5,
      rowBytes - 1,
      rowBytes + 7,
      wholeLineBytes + rowBytes * 3 + 50,
    ]) {
      const start = await rowStartAt(read, byte);
      const index = forward.findIndex((row) => row.start === start);
      assert.ok(
        index !== -1 && (forward[index]?.end ?? 0) > byte,
        String(byte),
      );
      assert.deepStrictEqual(
        spans(await rowsFrom(read, size, start, 100)),
        spans(forward.slice(index)),
      );
      assert.deepStrictEqual(
        spans(await rowsBefore(read, size, start, 100)),
        spans(forward.slice(0, index)),
      );
    }
  });

  test('keeps a short line whole where it crosses a multiple of the bytes of a row', async () => {
    const first = 'x'.repeat(rowBytes - 10);
    const { read, size } = inMemory(`${first}\na line across the multiple\n`);

    const rows = await rowsFrom(read, size, 0, 10);

    assert.deepStrictEqual(texts(rows), [first, 'a line across the multiple']);
    assert.strictEqual(await rowStartAt(read, rowBytes + 2), first.length + 1);
  });

  test('marks each row a line longer than it keeps whole is cut into short of its end, read forwards or backwards, from a line start or within the line', async () => {
    const long = 'x'.repeat(wholeLineBytes + rowBytes * 2 + 5);
    const { read, size } = inMemory(`one
${long}
last`);

    const forward = await rowsFrom(read, size, 0, 100);
    const pieces = forward.length - 2;

    assert.deepStrictEqual(cuts(forward), [
      false,
      ...Array.from({ length: pieces - 1 }, () => true),
      false,
      false,
    ]);
    assert.deepStrictEqual(
      cuts(await rowsBefore(read, size, forward.at(-1)?.start ?? 0, 100)),
      [false, ...Array.from({ length: pieces - 1 }, () => true), false],
    );
    assert.deepStrictEqual(
      cuts(await rowsBefore(read, size, 4 + rowBytes, 10)),
      [false, true, true],
    );
    assert.deepStrictEqual(cuts(await rowsBefore(read, size, size, 1)), [
      false,
    ]);
  });

  test('marks the row read backwards from within a line longer than it searches back as cut short of its end', async () => {
    const long = 'x'.repeat(2 * 1024 * 1024);
    const { read, size } = inMemory(`${long}
next`);

    const [row] = await rowsBefore(read, size, long.length - 100, 1);

    assert.strictEqual(row?.cut, true);
  });

  test('leaves the line end out of a row read backwards from the end of a line longer than it searches back', async () => {
    const long = 'x'.repeat(2 * 1024 * 1024);
    const { read, size } = inMemory(`${long}\nnext`);

    const [row] = await rowsBefore(read, size, long.length + 1, 1);

    assert.ok(row !== undefined && !row.text.includes('\n'));
    assert.strictEqual(row.end, long.length + 1);
  });

  test('finds where every line of a file starts, at a line feed, a carriage return and a line feed, or a carriage return alone, after its byte order mark, and none after a last line break, as the rows read start their lines', () => {
    const utf8 = codingOf('utf-8');
    assert.deepStrictEqual(
      lineStartsIn(Buffer.from('a\r\nbb\ncc\rd'), utf8),
      [0, 3, 6, 9],
    );
    assert.deepStrictEqual(lineStartsIn(Buffer.from('a\n'), utf8), [0]);
    assert.deepStrictEqual(lineStartsIn(Buffer.from('a\r'), utf8), [0]);
    assert.deepStrictEqual(lineStartsIn(Buffer.from(''), utf8), [0]);
    assert.deepStrictEqual(lineStartsIn(Buffer.from('﻿a\nb'), utf8), [3, 5]);
    const little = Buffer.from('one\r\n਀two\né\n', 'utf16le');
    assert.deepStrictEqual(
      lineStartsIn(little, codingOf('utf-16le')),
      [0, 10, 20],
    );
    assert.deepStrictEqual(
      lineStartsIn(Buffer.from(little).swap16(), codingOf('utf-16be')),
      [0, 10, 20],
    );
  });

  test('finds the same line starts as the rows read from the start of the file, every line of up to 64 KiB a row of its own', async () => {
    const lines = Array.from({ length: 400 }, (_, index) =>
      'x'.repeat((index * 37) % 120),
    );
    const endings = ['\n', '\r\n', '\r'];
    const text = lines
      .map((line, index) => line + (endings[index % 3] ?? ''))
      .join('');
    const { read, size } = inMemory(text);
    const rows = await rowsFrom(read, size, 0, 1000);
    assert.deepStrictEqual(
      lineStartsIn(Buffer.from(text), codingOf('utf-8')),
      rows.map((row) => row.start),
    );
  });

  test('skips a UTF-16 file byte order mark on row 0 while preserving U+FEFF at the start of later rows', async () => {
    for (const encoding of ['utf-16le', 'utf-16be'] as const) {
      const little = Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('one\n\uFEFFtwo\n', 'utf16le'),
      ]);
      const bytes =
        encoding === 'utf-16le' ? little : Buffer.from(little).swap16();
      const coding = codingOf(encoding);
      const { read, size } = inMemory(bytes);
      const expected = [
        { start: 2, end: 10, text: 'one', ending: '␊', opensText: true },
        { start: 10, end: 20, text: '\uFEFFtwo', ending: '␊' },
      ];
      assert.deepStrictEqual(
        await rowsFrom(read, size, 0, 10, coding),
        expected,
        encoding,
      );
      assert.deepStrictEqual(
        await rowsBefore(read, size, size, 10, coding),
        expected,
        encoding,
      );
      assert.deepStrictEqual(lineStartsIn(bytes, coding), [2, 10], encoding);
    }
  });

  test('agrees forwards, backwards, and at rowStartAt on 64 KiB CRLF/CR lines, BOM-prefixed 64 KiB lines, and CRLF split across a block boundary', async () => {
    for (const [label, bytes, encoding, probe] of [
      [
        '64 KiB CRLF',
        Buffer.from(`${'a'.repeat(wholeLineBytes)}\r\nhello\n`),
        'utf-8' as const,
        5000,
      ],
      [
        '64 KiB lone CR',
        Buffer.from(`${'a'.repeat(wholeLineBytes)}\rhello\n`),
        'utf-8' as const,
        5000,
      ],
      [
        'UTF-8 BOM + 65535-byte first line',
        Buffer.concat([
          Buffer.from([0xef, 0xbb, 0xbf]),
          Buffer.from(`${'a'.repeat(wholeLineBytes - 1)}\nhi\n`),
        ]),
        'utf-8' as const,
        5000,
      ],
      [
        'UTF-8 BOM + 65536-byte first line',
        Buffer.concat([
          Buffer.from([0xef, 0xbb, 0xbf]),
          Buffer.from(`${'a'.repeat(wholeLineBytes)}\nhi\n`),
        ]),
        'utf-8' as const,
        5000,
      ],
      [
        'UTF-16LE BOM + 65534-byte first line',
        Buffer.concat([
          Buffer.from([0xff, 0xfe]),
          Buffer.from(`${'a'.repeat(wholeLineBytes / 2 - 1)}\nhi\n`, 'utf16le'),
        ]),
        'utf-16le' as const,
        5000,
      ],
      [
        'block boundary splitting CRLF on >64 KiB line',
        Buffer.from(
          `\n${'a'.repeat(blockBytes + wholeLineBytes - 1)}\r\nend\n`,
        ),
        'utf-8' as const,
        blockBytes + wholeLineBytes - 10,
      ],
    ] as const) {
      const coding = codingOf(encoding);
      const { read, size } = inMemory(bytes);
      const forward = await rowsFrom(read, size, 0, 200, coding);
      const backward = await rowsBefore(read, size, size, 200, coding);
      assert.deepStrictEqual(spans(backward), spans(forward), label);
      assert.deepStrictEqual(cuts(backward), cuts(forward), label);
      assert.deepStrictEqual(texts(backward), texts(forward), label);
      const at = await rowStartAt(read, probe, coding);
      const expected = forward.find(
        (row) => row.start <= probe && probe < row.end,
      )?.start;
      assert.strictEqual(at, expected, `${label} rowStartAt(${probe})`);
    }
  });

  test('keeps odd-length UTF-16 trailing byte consistent across rowsFrom, rowsBefore, and EOF anchors without emitting ghost rows', async () => {
    const coding = codingOf('utf-16le');
    for (const [label, bytes] of [
      ['single line odd tail', Buffer.from([0x61, 0x00, 0x62, 0x00, 0x63])],
      ['newline then odd tail', Buffer.from([0x61, 0x00, 0x0a, 0x00, 0x63])],
      ['single byte', Buffer.from([0x63])],
      ['BOM plus odd byte', Buffer.from([0xff, 0xfe, 0x63])],
    ] as const) {
      const { read, size } = inMemory(bytes);
      const forward = await rowsFrom(read, size, 0, 10, coding);
      const backward = await rowsBefore(read, size, size, 10, coding);
      assert.deepStrictEqual(backward, forward, label);
      assert.deepStrictEqual(
        await rowsFrom(read, size, size, 10, coding),
        [],
        label,
      );
    }
  });

  test('does not cap long whole lines below the visible row floor in ReadBudget while still capping excess prefetch above 4 MiB', async () => {
    const line = `${'x'.repeat(63_999)}\n`;
    const { read, size } = inMemory(line.repeat(120));
    const tallBudget = { least: 240, bytes: readBudgetBytes, floor: 80 };

    const forward = await rowsFrom(read, size, 0, 240, undefined, tallBudget);
    const backward = await rowsBefore(
      read,
      size,
      size,
      240,
      undefined,
      tallBudget,
    );
    assert.strictEqual(forward.length, 80);
    assert.strictEqual(backward.length, 80);

    const shortBudget = { least: 120, bytes: readBudgetBytes, floor: 40 };
    const capped = await rowsFrom(read, size, 0, 120, undefined, shortBudget);
    assert.ok(capped.length >= 40 && capped.length < 120);
  });
});
