import * as assert from 'node:assert';
import { beforeAll, suite, test } from 'vitest';
import { layoutOf, written } from '../../../../../tools/canvas/main/layout';
import { EditedBoard } from '../../../../../tools/canvas/main/edited';
import {
  obsidianCanvasesLoaded,
  type ObsidianCanvases,
} from '../../../../helpers/playgroundCanvases';

const byteOrderMark = String.fromCharCode(0xfeff);

const parsed = (text: string): Record<string, unknown> => {
  const value: unknown = JSON.parse(
    text.startsWith(byteOrderMark) ? text.slice(1) : text,
  );
  assert.ok(
    typeof value === 'object' && value !== null && !Array.isArray(value),
  );
  return { ...value };
};

const again = (text: string) => written(parsed(text), layoutOf(text));

suite('Canvas layout', () => {
  let corpus: ObsidianCanvases;

  beforeAll(async () => {
    corpus = await obsidianCanvasesLoaded();
  });

  test('writes a canvas as Obsidian writes it back byte for byte, a tab an indent and an object a line', () => {
    for (const [name, text] of Object.entries(corpus.obsidianCanvases)) {
      assert.strictEqual(again(text), text, name);
    }
  });

  test('writes a canvas indented by tabs or spaces, on one line, with CRLF, a byte order mark or a last line break back byte for byte', () => {
    const board = {
      nodes: [
        {
          id: 'a',
          type: 'text',
          text: 'é 😀',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        },
      ],
      edges: [],
      metadata: { by: 'x' },
    };
    for (const text of [
      JSON.stringify(board, null, '\t'),
      JSON.stringify(board, null, 2),
      `${JSON.stringify(board, null, 4)}\n`,
      JSON.stringify(board),
      JSON.stringify(board, null, '\t').replaceAll('\n', '\r\n'),
      `${byteOrderMark}${JSON.stringify(board, null, '\t').replaceAll('\n', '\r\n')}\r\n`,
    ]) {
      assert.strictEqual(again(text), text, JSON.stringify(text.slice(0, 12)));
    }
  });

  test('changes the line of the node moved alone in a canvas as Obsidian writes it, keeping every field of every other node and of the file', () => {
    const text = corpus.everyAttribute;
    const board = new EditedBoard(text);
    const read = board.read();
    assert.ok(read.kind === 'board');
    const [moved] = read.board.nodes.filter((node) => node.type === 'text');
    assert.ok(moved !== undefined);
    board.apply(
      { kind: 'place', boxes: [{ ...moved, x: moved.x + 7 }] },
      () => 'new',
    );
    const before = text.split('\n');
    const after = board.text().split('\n');
    assert.strictEqual(after.length, before.length);
    assert.deepStrictEqual(
      after.flatMap((line, at) => (line === before[at] ? [] : [at])),
      [before.findIndex((line) => line.includes(moved.id))],
    );
  });

  test('changes the line of the node moved alone though the lines of the others hold what JSON writes otherwise, escapes, numbers written longer, integers past what a double holds and keys like numbers, and saves a canvas unchanged byte for byte', () => {
    const moved =
      '\t\t{"id":"b","type":"text","text":"b","x":0,"y":0,"width":10,"height":10}';
    for (const other of [
      '"text":"caf\\u00e9"',
      '"text":"a\\/b"',
      '"text":"x","weight":10.0',
      '"text":"x","weight":1e3',
      '"text":"x","big":12345678901234567890',
      '"text":"x","2":"two","1":"one"',
    ]) {
      const node = `\t\t{"id":"a","type":"text",${other},"x":0,"y":0,"width":10,"height":10}`;
      const text = `{\n\t"nodes":[\n${node},\n${moved}\n\t],\n\t"edges":[]\n}`;
      const unchanged = new EditedBoard(text);
      assert.strictEqual(unchanged.text(), text, other);
      const board = new EditedBoard(text);
      board.apply(
        {
          kind: 'place',
          boxes: [{ id: 'b', x: 7, y: 0, width: 10, height: 10 }],
        },
        () => 'new',
      );
      assert.deepStrictEqual(
        board.text().split('\n'),
        text
          .split('\n')
          .map((line) =>
            line === moved ? line.replace('"x":0', '"x":7') : line,
          ),
        other,
      );
    }
  });

  test('writes a canvas made in an empty file as Obsidian writes a new one', () => {
    const board = new EditedBoard('');
    board.apply(
      {
        kind: 'add',
        node: { type: 'text', x: 0, y: 0, width: 140, height: 54 },
      },
      () => 'abc',
    );
    assert.strictEqual(
      board.text(),
      '{\n\t"nodes":[\n\t\t{"id":"abc","type":"text","text":"","x":0,"y":0,"width":140,"height":54}\n\t],\n\t"edges":[]\n}',
    );
  });

  test('writes a new canvas as Obsidian does, as the first one saved stood on one line for good', () => {
    for (const empty of ['{}', '', '{ }\n']) {
      const board = new EditedBoard(empty);
      const add = (id: string, x: number) =>
        board.apply(
          {
            kind: 'add',
            node: { type: 'text', x, y: 0, width: 70, height: 36 },
          },
          () => id,
        );
      add('a', 0);
      add('b', 100);
      assert.strictEqual(
        board.text().trimEnd(),
        [
          '{',
          '\t"nodes":[',
          '\t\t{"id":"a","type":"text","text":"","x":0,"y":0,"width":70,"height":36},',
          '\t\t{"id":"b","type":"text","text":"","x":100,"y":0,"width":70,"height":36}',
          '\t],',
          '\t"edges":[]',
          '}',
        ].join('\n'),
        JSON.stringify(empty),
      );
    }
  });
});
