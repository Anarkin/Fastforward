import * as assert from 'node:assert';
import {
  marksWithin,
  piecesWithin,
} from '../../../../../components/cells/page/lines';
import { suite, test } from 'vitest';
import type { TextWidths } from '../../../../../lib/page/textWidths';
import type { TextRow } from '../../../../../components/viewer/shared/protocol';
import {
  firstOf,
  partOfRow,
  rowWithByte,
  rowWithChar,
  screenRows,
} from '../../../../../components/viewer/page/screenRows';

const wide = {
  char: 10,
  of: (cluster: string) => (/[中文]/.test(cluster) ? 20 : 10),
};

const spans = (
  row: { start: number; end: number; text: string },
  encoding: Parameters<typeof screenRows>[2],
) =>
  screenRows([row], 6, encoding).map(({ start, end, from, to }) => [
    start,
    end,
    from,
    to,
  ]);

suite('Rows of a file viewed as the screen shows them', () => {
  test('carries the row the text opens with after a byte order mark over to the first row it shows, wrapped or not, so the view knows it is at the top of the file', () => {
    const rows: TextRow[] = [
      { start: 3, end: 16, text: 'abcdefghijklm', opensText: true },
      { start: 16, end: 18, text: 'no' },
    ];
    assert.deepStrictEqual(
      [undefined, 6].map((columns) =>
        screenRows(rows, columns, 'utf-8').map((row) => row.opensText === true),
      ),
      [
        [true, false],
        [true, false, false, false],
      ],
    );
  });

  test('shows each row read as one while lines are not wrapped', () => {
    const rows = [
      { start: 0, end: 4, text: 'one' },
      { start: 4, end: 8, text: 'two' },
    ];

    assert.deepStrictEqual(screenRows(rows, undefined, 'utf-8'), [
      {
        start: 0,
        end: 4,
        row: rows[0],
        index: 0,
        from: 0,
        to: 3,
        indent: 0,
        breakAt: undefined,
        hanging: [],
      },
      {
        start: 4,
        end: 8,
        row: rows[1],
        index: 1,
        from: 0,
        to: 3,
        indent: 0,
        breakAt: undefined,
        hanging: [],
      },
    ]);
  });

  test('wraps each row read onto as many as the columns need, as the diff wraps lines, starting each by the bytes the characters before it take in the encoding read', () => {
    assert.deepStrictEqual(
      spans({ start: 100, end: 114, text: 'héllo wörld' }, 'utf-8'),
      [
        [100, 107, 0, 6],
        [107, 114, 6, 11],
      ],
    );
    assert.deepStrictEqual(
      spans({ start: 100, end: 124, text: 'héllo wörld' }, 'utf-16le'),
      [
        [100, 112, 0, 6],
        [112, 124, 6, 11],
      ],
    );
    assert.deepStrictEqual(
      spans({ start: 100, end: 112, text: 'héllo wörld' }, 'windows-1250'),
      [
        [100, 106, 0, 6],
        [106, 112, 6, 11],
      ],
    );
  });

  test('indents the rows a line wraps onto as far as the line, and marks where each wrapped row ends and the spaces hanging there, one column past the last at most, with room for both kept after the last column, as the diff draws them', () => {
    const indented = { start: 0, end: 17, text: '    one two three' };
    const hanging = { start: 0, end: 13, text: 'abc      def' };

    assert.deepStrictEqual(
      screenRows([indented], 9, 'utf-8').map(({ from, indent, breakAt }) => [
        from,
        indent,
        breakAt,
      ]),
      [
        [0, 0, 8],
        [8, 4, 8],
        [12, 4, undefined],
      ],
    );
    assert.deepStrictEqual(
      screenRows([hanging], 4, 'utf-8').map(({ breakAt }) => breakAt),
      [5, undefined],
    );
    assert.deepStrictEqual(
      screenRows([indented], 9, 'utf-8').map((row) => row.hanging),
      [[{ column: 7, tab: false }], [{ column: 7, tab: false }], []],
    );
    assert.deepStrictEqual(
      screenRows([hanging], 4, 'utf-8').map((row) => row.hanging),
      [
        [
          { column: 3, tab: false },
          { column: 4, tab: false },
        ],
        [],
      ],
    );
  });

  test('marks the end of a row read cut short of its line as wrapped too, and indents none of the rows the row after it wraps onto by its own spaces, as they are not where its line starts', () => {
    const rows = screenRows(
      [
        { start: 0, end: 4, text: 'abcd', cut: true },
        { start: 4, end: 16, text: '    klm nop' },
      ],
      6,
      'utf-8',
    );

    assert.deepStrictEqual(
      rows.map(({ from, indent, breakAt }) => [from, indent, breakAt]),
      [
        [0, 0, 4],
        [0, 0, 4],
        [4, 0, 4],
        [8, 0, undefined],
      ],
    );
    assert.strictEqual(
      screenRows(
        [{ start: 0, end: 4, text: 'abcd', cut: true }],
        undefined,
        'utf-8',
      )[0]?.breakAt,
      undefined,
    );
  });

  test('wraps the rows read once for as many as ask for them in the same columns, encoding and widths, as rows of megabyte lines take long to wrap', () => {
    const rows = [{ start: 0, end: 12, text: 'one two three' }];
    const wrapped = screenRows(rows, 6, 'utf-8');

    assert.strictEqual(screenRows(rows, 6, 'utf-8'), wrapped);
    assert.notStrictEqual(screenRows(rows, 7, 'utf-8'), wrapped);
    assert.notStrictEqual(screenRows(rows, 6, 'windows-1252'), wrapped);
    assert.notStrictEqual(screenRows([...rows], 6, 'utf-8'), wrapped);
    assert.notStrictEqual(screenRows(rows, 6, 'utf-8', wide), wrapped);
  });

  test('wraps a row by how wide its characters are drawn once measured, as the diff does, marking where each row ends and the spaces hanging there by those widths', () => {
    const rows = [{ start: 0, end: 30, text: '中文 中文中文' }];
    assert.deepStrictEqual(
      screenRows(rows, 6, 'utf-8', wide).map(
        ({ from, to, breakAt, hanging }) => [from, to, breakAt, hanging],
      ),
      [
        [0, 3, 5, [{ column: 4, tab: false }]],
        [3, 6, 6, []],
        [6, 7, undefined, []],
      ],
    );
  });

  test('hangs the rows a line wraps onto as far in as its tabs are drawn by the tab size of the file, as the editor and the diff hang them, rather than by the tab size of the settings', () => {
    const tabsOfEight: TextWidths = { char: 1, of: () => 1, tabSize: 8 };
    const rows = screenRows(
      [{ start: 0, end: 30, text: '\tone two three four five' }],
      20,
      'utf-8',
      tabsOfEight,
    );
    assert.deepStrictEqual(
      rows.map(({ indent }) => indent),
      rows.map((_, index) => (index === 0 ? 0 : 8)),
    );
    assert.ok(rows.length > 1);
  });

  test('finds the first row on screen of a row read, and the one that holds a character or a byte of it, never one of the next row read', () => {
    const rows = screenRows(
      [
        { start: 0, end: 18, text: '    one two three' },
        { start: 18, end: 22, text: 'end' },
      ],
      9,
      'utf-8',
    );

    assert.deepStrictEqual(
      [firstOf(rows, 0), firstOf(rows, 1), firstOf(rows, 2)],
      [0, 3, 4],
    );
    assert.deepStrictEqual(
      [0, 7, 8, 11, 12, 99].map((char) => rowWithChar(rows, 0, char)),
      [0, 0, 1, 1, 2, 2],
    );
    assert.deepStrictEqual(
      [0, 11, 12, 17, 18].map((byte) => rowWithByte(rows, 0, byte)),
      [0, 1, 2, 2, 2],
    );
    assert.strictEqual(rowWithByte(rows, 3, 20), 3);
    const [, second, third] = rows;
    assert.ok(second && third);
    assert.deepStrictEqual(
      [
        partOfRow(rows, 1, second.start),
        partOfRow(rows, 1, (second.start + third.start) / 2),
        partOfRow(rows, 1, third.start + 40),
        partOfRow(rows, rows.length - 1, 99),
      ],
      [0, 0.5, 1, 0],
    );
  });

  test('cuts the colored pieces and the marks of a row read to the part of it a row on screen shows', () => {
    assert.deepStrictEqual(
      piecesWithin(
        [
          { text: 'const ' },
          { text: 'name', kind: 'function' },
          { text: ' = 1' },
        ],
        4,
        12,
      ),
      [{ text: 't ' }, { text: 'name', kind: 'function' }, { text: ' =' }],
    );
    assert.deepStrictEqual(
      marksWithin(
        [
          { start: 0, end: 3, current: false },
          { start: 2, end: 8, current: true },
          { start: 12, end: 14, current: false },
        ],
        4,
        12,
      ),
      [{ start: 0, end: 4, current: true }],
    );
  });

  test('keeps how a line wraps, where its rows break and how many bytes each takes, for as long as its text, the columns, the encoding and the widths stay, so the lines that arrive again as a file is dragged through are not worked out again, as every line around the place dragged to was wrapped anew at each step of the scrollbar, a table of long lines stalling for 75 ms at a time', () => {
    let measured = 0;
    const counting: TextWidths = {
      char: 10,
      of: (cluster) => {
        measured += 1;
        return cluster === '中' ? 20 : 10;
      },
    };
    const text = `中 ${'word '.repeat(40)}`;
    const arrived = (start: number): TextRow[] => [
      { start, end: start + 300, text },
      { start: start + 300, end: start + 600, text: `${text}more` },
    ];
    const first = screenRows(arrived(0), 20, 'utf-8', counting);
    const once = measured;
    const again = screenRows(arrived(1000), 20, 'utf-8', counting);
    const twice = measured;
    const narrower = screenRows(arrived(1000), 18, 'utf-8', counting);

    assert.ok(once > 0, String(once));
    assert.strictEqual(twice, once);
    assert.ok(measured > twice, String(measured));
    assert.deepStrictEqual(
      again.map(({ start, end, from, to, breakAt, hanging }) => [
        start - 1000,
        end - 1000,
        from,
        to,
        breakAt,
        hanging,
      ]),
      first.map(({ start, end, from, to, breakAt, hanging }) => [
        start,
        end,
        from,
        to,
        breakAt,
        hanging,
      ]),
    );
    assert.notStrictEqual(narrower.length, first.length);
  });

  test('keeps non-empty monotonic byte spans on wrapped sub-rows when invalid UTF-8 bytes decode to replacement characters', () => {
    const raw = Buffer.concat([
      Buffer.from([0x80, 0x80, 0x80, 0x80, 0x80, 0x80]),
      Buffer.from('abcdef\n', 'utf8'),
    ]);
    const decoded = new TextDecoder('utf-8').decode(raw).slice(0, -1);
    const wrapped = screenRows(
      [{ start: 0, end: raw.length, text: decoded, ending: '␊' }],
      6,
      'utf-8',
    );
    assert.strictEqual(wrapped.length, 2);
    assert.deepStrictEqual(
      wrapped.map(({ start, end }) => [start, end]),
      [
        [0, 6],
        [6, raw.length],
      ],
    );
  });
});
