import * as assert from 'node:assert';
import { ChangeSet } from '@codemirror/state';
import { suite, test } from 'vitest';
import { EditedText } from '../../../../../tools/editor/main/editedText';
import { decodedText } from '../../../../../tools/editor/main/textCodec';

const read = (text: string) =>
  new EditedText(decodedText(Buffer.from(text, 'latin1'), 'utf-8'));

function change(
  edited: EditedText,
  spec: Parameters<typeof ChangeSet.of>[0],
): { readonly version: number; readonly changes: unknown } {
  return {
    version: edited.version,
    changes: ChangeSet.of(spec, edited.shown().text.length).toJSON(),
  };
}

function bytesOf(edited: EditedText): string {
  const written = edited.encoded();
  if (!('bytes' in written)) {
    throw new Error(JSON.stringify(written.unencodable));
  }
  return Buffer.from(written.bytes).toString('latin1');
}

suite('Text being edited', () => {
  test('applies the changes the page sends, one version after another, and writes the text it makes', () => {
    const edited = read('one\r\ntwo\r\n');
    assert.ok(edited.edit(change(edited, { from: 3, insert: '!' })));
    assert.ok(edited.edit(change(edited, { from: 0, to: 1, insert: 'O' })));
    assert.strictEqual(edited.version, 2);
    assert.strictEqual(edited.shown().text, 'One!\ntwo\n');
    assert.strictEqual(bytesOf(edited), 'One!\r\ntwo\r\n');
  });

  test('turns away a change made against another version, one of another length of text and anything that is not a change, keeping the text as it was', () => {
    const edited = read('text\n');
    const stale = change(edited, { from: 0, insert: 'a' });
    assert.ok(edited.edit(change(edited, { from: 0, insert: 'b' })));
    for (const wrong of [
      stale,
      {
        version: 1,
        changes: ChangeSet.of({ from: 0, insert: 'c' }, 2).toJSON(),
      },
      { version: 1, changes: [[0, 'x'], 'no'] },
      { version: 1 },
      'change',
      null,
    ]) {
      assert.strictEqual(edited.edit(wrong), false, JSON.stringify(wrong));
    }
    assert.strictEqual(edited.shown().text, 'btext\n');
    assert.strictEqual(edited.version, 1);
  });

  test('moves the line endings that are not those of the file and the bytes kept along with the edits, forgetting one whose character is deleted or typed over', () => {
    const edited = read('a\nb\rc\xe9d\ne\xe9\n');
    assert.deepStrictEqual(edited.shown().strayEndings, [
      { at: 3, ending: 'cr' },
    ]);
    assert.ok(edited.edit(change(edited, { from: 0, insert: '>>' })));
    assert.deepStrictEqual(edited.shown().strayEndings, [
      { at: 5, ending: 'cr' },
    ]);
    assert.deepStrictEqual(edited.shown().keptBytes, [
      { at: 7, bytes: [0xe9] },
      { at: 11, bytes: [0xe9] },
    ]);
    assert.strictEqual(bytesOf(edited), '>>a\nb\rc\xe9d\ne\xe9\n');
    assert.ok(
      edited.edit(
        change(edited, [
          { from: 5, to: 6 },
          { from: 11, to: 12, insert: 'é' },
        ]),
      ),
    );
    assert.deepStrictEqual(edited.shown().strayEndings, []);
    assert.deepStrictEqual(edited.shown().keptBytes, [
      { at: 6, bytes: [0xe9] },
    ]);
    assert.strictEqual(bytesOf(edited), '>>a\nbc\xe9d\ne\xc3\xa9\n');
  });

  test('keeps the bytes again that the page tells once the deletion of their character is undone, but only bytes the file was read with, as the page is not trusted', () => {
    const edited = read('a\xe9b\xe8c');
    const kept = [
      { at: 1, bytes: [0xe9] },
      { at: 3, bytes: [0xe8] },
    ];
    assert.deepStrictEqual(edited.shown().keptBytes, kept);
    const undone = (sent: unknown) => {
      const again = read('a\xe9b\xe8c');
      assert.ok(again.edit(change(again, { from: 1, to: 4 })));
      assert.ok(again.changed());
      assert.ok(
        again.edit({
          ...change(again, { from: 1, insert: '�b�' }),
          kept: sent,
        }),
      );
      return again;
    };

    const whole = undone(kept);
    assert.deepStrictEqual(whole.shown().keptBytes, kept);
    assert.strictEqual(bytesOf(whole), 'a\xe9b\xe8c');
    assert.ok(!whole.changed());

    const forged = undone([
      { at: 1, bytes: [0xe9] },
      { at: 3, bytes: [0x41] },
    ]);
    assert.deepStrictEqual(forged.shown().keptBytes, [
      { at: 1, bytes: [0xe9] },
    ]);

    assert.ok(
      !edited.edit({ version: edited.version, kept: [{ at: 1, bytes: 'x' }] }),
    );
    assert.deepStrictEqual(edited.shown().keptBytes, kept);
  });

  test('is changed once edited and unchanged again once edited back to the text saved or saved, a line ending changed too', () => {
    const edited = read('a\r\nb\n');
    assert.strictEqual(edited.changed(), false);
    assert.ok(edited.edit(change(edited, { from: 1, insert: 'x' })));
    assert.strictEqual(edited.changed(), true);
    assert.ok(edited.edit(change(edited, { from: 1, to: 2 })));
    assert.strictEqual(edited.changed(), false);
    assert.ok(edited.edit(change(edited, { from: 3, to: 4 })));
    assert.ok(edited.edit(change(edited, { from: 3, insert: '\n' })));
    assert.strictEqual(edited.shown().text, 'a\nb\n');
    assert.strictEqual(edited.changed(), true);
    edited.saved();
    assert.strictEqual(edited.changed(), false);
  });

  test('writes every line break in the line ending asked for, and again as they were once asked for them back', () => {
    const edited = read('a\r\nb\nc\r\n');
    const { ending, strayEndings } = edited.shown();
    assert.ok(
      edited.edit({
        version: edited.version,
        endings: { ending: 'lf', strayEndings: [] },
      }),
    );
    assert.strictEqual(bytesOf(edited), 'a\nb\nc\n');
    assert.strictEqual(edited.changed(), true);
    assert.ok(
      edited.edit({
        version: edited.version,
        endings: { ending, strayEndings },
      }),
    );
    assert.strictEqual(bytesOf(edited), 'a\r\nb\nc\r\n');
    assert.strictEqual(edited.changed(), false);
    assert.strictEqual(
      edited.edit({
        version: edited.version,
        endings: { ending: 'unix', strayEndings: [] },
      }),
      false,
    );
  });

  test('saves bytes kept as they were only in the encoding they were read in, refusing another while it holds any, and takes it once they are deleted', () => {
    const edited = read('a\xe9b\n');
    assert.deepStrictEqual(edited.saveIn('utf-16le', false), {
      keptIn: 'utf-8',
    });
    assert.deepStrictEqual(edited.saveIn('windows-1252', false), {
      keptIn: 'utf-8',
    });
    assert.deepStrictEqual(edited.target(), { encoding: 'utf-8', bom: false });
    assert.ok('bytes' in edited.saveIn('utf-8', true));
    assert.strictEqual(bytesOf(edited), '\xef\xbb\xbfa\xe9b\n');
    assert.ok(edited.edit(change(edited, { from: 1, to: 2 })));
    assert.ok('bytes' in edited.saveIn('utf-16le', false));
    assert.strictEqual(bytesOf(edited), 'a\0b\0\n\0');
  });

  test('tells the byte of the file on disk a place of its text starts at, its byte order mark, line endings and multibyte characters counted', () => {
    const utf8 = new EditedText(
      decodedText(
        Buffer.concat([
          Buffer.from([0xef, 0xbb, 0xbf]),
          Buffer.from('é\r\nb\nc', 'utf8'),
        ]),
        'utf-8',
      ),
    );
    assert.deepStrictEqual(
      [0, 1, 2, 3, 4, 5].map((at) => utf8.byteAt(at)),
      [3, 5, 7, 8, 9, 10],
    );
    const utf16 = new EditedText(
      decodedText(
        Buffer.from([0xff, 0xfe, 0x61, 0, 0x0a, 0, 0x62, 0]),
        'utf-16le',
      ),
    );
    assert.deepStrictEqual(
      [0, 2, 3].map((at) => utf16.byteAt(at)),
      [2, 6, 8],
    );
  });

  test('turns away a change that would make the text longer than 64 MB, as the page is not trusted to grow the text of the main process without end', () => {
    const edited = read('text\n');
    const past = 64 * 1024 * 1024 - 'text\n'.length + 1;
    assert.strictEqual(
      edited.edit(change(edited, { from: 0, insert: 'a'.repeat(past) })),
      false,
    );
    assert.strictEqual(edited.shown().text, 'text\n');
    assert.ok(
      edited.edit(change(edited, { from: 0, insert: 'a'.repeat(past - 1) })),
    );
  });

  test('does not restore undecoded raw bytes after target encoding changed away from the read encoding', () => {
    const edited = read('a\xe9b\n');
    const kept = edited.shown().keptBytes;
    assert.strictEqual(kept.length, 1);
    assert.ok(edited.edit(change(edited, { from: 1, to: 2 })));
    assert.ok('bytes' in edited.saveIn('utf-16le', false));
    assert.ok(
      edited.edit({
        ...change(edited, { from: 1, insert: '\ufffd' }),
        kept,
      }),
    );
    assert.deepStrictEqual(edited.shown().keptBytes, []);
    const encoded = edited.encoded();
    assert.ok('bytes' in encoded);
    assert.deepStrictEqual(
      Buffer.from(encoded.bytes),
      Buffer.from('a\ufffdb\n', 'utf16le'),
    );
  });

  test('prepares and commits saving fixes without mutating before commit, and preserves concurrent edits or encoding changes', () => {
    const edited = read('one\n');
    assert.ok(edited.edit(change(edited, { from: 4, insert: 'two  ' })));
    const prepared = edited.prepareSave({
      trimTrailingWhitespace: true,
      insertFinalNewline: true,
    });
    assert.strictEqual(prepared.hasFixes, true);
    assert.ok('bytes' in prepared.encoded);
    assert.strictEqual(
      Buffer.from(prepared.encoded.bytes).toString('utf8'),
      'one\ntwo\n',
    );
    assert.strictEqual(edited.shown().text, 'one\ntwo  ');
    assert.strictEqual(edited.version, 1);

    assert.deepStrictEqual(edited.commitSave(prepared), {
      appliedFixes: true,
      savedVersion: 2,
      changes: ChangeSet.of(
        [
          { from: 7, to: 9 },
          { from: 9, insert: '\n' },
        ],
        9,
      ).toJSON(),
    });
    assert.strictEqual(edited.shown().text, 'one\ntwo\n');
    assert.strictEqual(edited.changed(), false);

    assert.ok(edited.edit(change(edited, { from: 8, insert: 'three  ' })));
    const concurrentPrepared = edited.prepareSave({
      trimTrailingWhitespace: true,
      insertFinalNewline: false,
    });
    assert.ok(edited.edit(change(edited, { from: 0, insert: 'X' })));
    assert.deepStrictEqual(edited.commitSave(concurrentPrepared), {
      appliedFixes: false,
      savedVersion: undefined,
    });
    assert.strictEqual(edited.shown().text, 'Xone\ntwo\nthree  ');
    assert.strictEqual(edited.changed(), true);

    const switched = read('plain\n');
    assert.ok(switched.edit(change(switched, { from: 0, insert: 'A' })));
    const beforeSwitch = switched.prepareSave({
      trimTrailingWhitespace: false,
      insertFinalNewline: false,
    });
    assert.ok('bytes' in switched.saveIn('utf-16le', true));
    assert.deepStrictEqual(switched.commitSave(beforeSwitch), {
      appliedFixes: false,
      savedVersion: undefined,
    });
    assert.strictEqual(switched.changed(), true);
  });

  test('rejects malformed ChangeSet JSON with negative or non-integer lengths, empty steps, or embedded line breaks before calling ChangeSet.fromJSON, and does not keep bom on non-BOM encodings', () => {
    const edited = read('hello');
    for (const malformed of [
      [-1, 6],
      [6, [-1]],
      [1.5, 3.5],
      [Number.NaN],
      [Number.POSITIVE_INFINITY],
      [[]],
      [5, 0],
      [0, 5],
      [[0], 5],
      [[0, ''], 5],
      [[5, '']],
      [[0, 'a\nb'], 5],
      [[0, 'a\rb'], 5],
      [[0, 'a\r\nb'], 5],
    ]) {
      assert.strictEqual(
        edited.edit({ version: edited.version, changes: malformed }),
        false,
        JSON.stringify(malformed),
      );
    }
    const empty = read('');
    for (const malformedEmpty of [[0], [0, 0], [[0, 'a'], 0]]) {
      assert.strictEqual(
        empty.edit({ version: empty.version, changes: malformedEmpty }),
        false,
        JSON.stringify(malformedEmpty),
      );
    }
    assert.strictEqual(edited.shown().text, 'hello');
    assert.strictEqual(edited.version, 0);

    assert.strictEqual(
      edited.edit({ version: edited.version, changes: [[2], 3] }),
      true,
    );
    assert.strictEqual(edited.shown().text, 'llo');

    assert.ok('bytes' in edited.saveIn('windows-1252', true));
    assert.deepStrictEqual(edited.target(), {
      encoding: 'windows-1252',
      bom: false,
    });
  });

  test('rejects invalid strayEndings and kept byte patches with duplicate offsets, default ending, empty bytes, or out-of-range offsets', () => {
    const edited = read('a\nb\rc\xe9d\n');
    for (const badEndings of [
      {
        ending: 'lf',
        strayEndings: [
          { at: 3, ending: 'cr' },
          { at: 3, ending: 'crlf' },
        ],
      },
      { ending: 'lf', strayEndings: [{ at: 1, ending: 'lf' }] },
      { ending: 'lf', strayEndings: [{ at: 999, ending: 'cr' }] },
    ]) {
      assert.strictEqual(
        edited.edit({ version: edited.version, endings: badEndings }),
        false,
        JSON.stringify(badEndings),
      );
    }
    for (const badKept of [
      [{ at: 5, bytes: [] }],
      [{ at: 5, bytes: [1, 2, 3, 4, 5] }],
      [
        { at: 5, bytes: [0xe9] },
        { at: 5, bytes: [0xe9] },
      ],
      [{ at: 999, bytes: [0xe9] }],
    ]) {
      assert.strictEqual(
        edited.edit({ version: edited.version, kept: badKept }),
        false,
        JSON.stringify(badKept),
      );
    }
  });
});
