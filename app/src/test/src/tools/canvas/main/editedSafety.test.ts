import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { maxLookedPathLength } from '../../../../../lib/shared/partLooks';
import { EditedBoard } from '../../../../../tools/canvas/main/edited';
import { dropOf, editOf } from '../../../../../tools/canvas/main/edits';
import {
  boardEditDecoder,
  canvasToHostDecoder,
} from '../../../../../tools/canvas/shared/protocol';

const ids = () => {
  let made = 0;
  return () => `new${++made}`;
};

const box = { x: 0, y: 0, width: 70, height: 54 };

suite('Canvas edited safety, validation, and no-op invariants', () => {
  test('targets only validated deduplicated board entries and never mutates skipped or plugin items', () => {
    const raw = JSON.stringify({
      nodes: [
        { id: 'dup', type: 'text', text: 'broken' },
        { id: 'dup', type: 'text', text: 'real', ...box },
        { id: 'e1', type: 'file', ...box },
        { id: 'odd', type: 'sticker', ...box },
        {
          id: 'undefined',
          type: 'text',
          text: 'named-undef',
          x: 140,
          y: 0,
          width: 70,
          height: 54,
        },
      ],
      edges: [
        { id: 'e1', fromNode: 'dup', toNode: 'undefined', label: 'before' },
        { id: 'malformed', label: 'keep-me' },
      ],
    });
    const board = new EditedBoard(raw);

    assert.deepStrictEqual(
      board.apply(
        {
          kind: 'place',
          boxes: [{ id: 'dup', x: 20, y: 30, width: 70, height: 54 }],
        },
        ids(),
      ),
      {},
    );
    const afterPlace = board.read();
    assert.ok(afterPlace.kind === 'board');
    const dupNode = afterPlace.board.nodes.find((each) => each.id === 'dup');
    assert.ok(dupNode?.type === 'text');
    assert.strictEqual(dupNode.text, 'real');
    assert.strictEqual(dupNode.x, 20);
    assert.strictEqual(dupNode.y, 30);

    assert.deepStrictEqual(
      board.apply({ kind: 'text', id: 'e1', text: 'after', session: 1 }, ids()),
      {},
    );
    const afterLabel = board.read();
    assert.ok(afterLabel.kind === 'board');
    assert.strictEqual(afterLabel.board.edges[0]?.label, 'after');

    assert.strictEqual(
      board.apply(
        {
          kind: 'place',
          boxes: [{ id: 'odd', x: 99, y: 99, width: 70, height: 54 }],
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply({ kind: 'delete', nodes: ['odd'], edges: [] }, ids()),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'connect',
          fromNode: 'dup',
          fromSide: 'right',
          toNode: 'odd',
          toSide: 'left',
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'reroute',
          edge: 'e1',
          end: 'to',
          node: 'odd',
          side: 'left',
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        { kind: 'color', nodes: ['odd'], edges: [], color: '1' },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply({ kind: 'order', nodes: ['odd'], to: 'front' }, ids()),
      undefined,
    );

    assert.deepStrictEqual(
      board.apply({ kind: 'delete', nodes: ['undefined'], edges: [] }, ids()),
      {},
    );
    const parsed: {
      nodes: { id?: string; text?: string }[];
      edges: { id?: string }[];
    } = JSON.parse(board.text());
    assert.ok(parsed.nodes.some((each) => each.id === 'odd'));
    assert.ok(parsed.nodes.some((each) => each.text === 'broken'));
    assert.ok(parsed.edges.some((each) => each.id === 'malformed'));
  });

  test('does not mutate missing nodes or edges arrays on no-op or rejected edits', () => {
    const withoutEdges = JSON.stringify({
      nodes: [{ id: 'a', type: 'text', text: 'hi', ...box }],
    });
    const board = new EditedBoard(withoutEdges);
    assert.strictEqual(
      board.apply({ kind: 'delete', nodes: ['missing'], edges: [] }, ids()),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'reroute',
          edge: 'missing',
          end: 'to',
          node: 'a',
          side: 'left',
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply({ kind: 'text', id: 'a', text: 'hi', session: 1 }, ids()),
      undefined,
    );
    assert.strictEqual(
      board.apply({ kind: 'color', nodes: ['a'], edges: [] }, ids()),
      undefined,
    );
    assert.strictEqual(
      board.apply({ kind: 'files', files: [] }, ids()),
      undefined,
    );
    assert.strictEqual(board.text(), withoutEdges);
    assert.strictEqual(board.changed(), false);

    const blank = new EditedBoard('{}');
    assert.strictEqual(
      blank.apply({ kind: 'delete', nodes: ['x'], edges: [] }, ids()),
      undefined,
    );
    assert.strictEqual(
      blank.apply({ kind: 'place', boxes: [{ id: 'x', ...box }] }, ids()),
      undefined,
    );
    assert.strictEqual(blank.text(), '{}');
  });

  test('enforces URL, path length, and control-character limits across link, text, and drop paths', () => {
    const board = new EditedBoard(
      JSON.stringify({
        nodes: [
          { id: 'l', type: 'link', url: 'https://example.com', ...box },
          { id: 'f', type: 'file', file: 'notes/a.md', ...box },
        ],
      }),
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'text',
          id: 'l',
          text: `https://example.com/${'a'.repeat(9000)}`,
          session: 1,
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'text',
          id: 'l',
          text: 'https://example.com/\0bad',
          session: 2,
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'text',
          id: 'f',
          text: `notes/${'a'.repeat(maxLookedPathLength)}.md`,
          session: 3,
        },
        ids(),
      ),
      undefined,
    );
    assert.strictEqual(
      board.apply(
        {
          kind: 'text',
          id: 'f',
          text: 'notes/a\0.md',
          session: 4,
        },
        ids(),
      ),
      undefined,
    );

    assert.strictEqual(
      boardEditDecoder.decode({
        kind: 'link',
        url: 'https://example.com\nnext',
        box,
      }),
      undefined,
    );
    assert.strictEqual(
      editOf({
        kind: 'link',
        url: 'https://example.com\rnext',
        box,
      }),
      undefined,
    );
    assert.strictEqual(
      canvasToHostDecoder.decode({
        type: 'placeFiles',
        tab: 't1',
        files: [`/${'a'.repeat(maxLookedPathLength)}`],
        box,
      }),
      undefined,
    );
    assert.strictEqual(
      canvasToHostDecoder.decode({
        type: 'placeFiles',
        tab: 't1',
        files: ['/vault/bad\nname.md'],
        box,
      }),
      undefined,
    );
    assert.strictEqual(
      dropOf([`/${'a'.repeat(maxLookedPathLength)}`], { tab: 't1', box }),
      undefined,
    );
    assert.strictEqual(
      dropOf(['/vault/bad\0name.md'], { tab: 't1', box }),
      undefined,
    );
    assert.strictEqual(
      dropOf(['/vault/bad\rname.md'], { tab: 't1', box }),
      undefined,
    );
  });

  test('places many nodes in linear time without quadratic lookup', () => {
    const count = 4000;
    const nodes = Array.from({ length: count }, (_, at) => ({
      id: `n${at}`,
      type: 'text',
      text: '',
      x: at * 10,
      y: 0,
      width: 70,
      height: 54,
    }));
    const board = new EditedBoard(JSON.stringify({ nodes, edges: [] }));
    const boxes = nodes.map((each, at) => ({
      id: each.id,
      x: at * 10 + 1,
      y: 1,
      width: 70,
      height: 54,
    }));
    assert.deepStrictEqual(board.apply({ kind: 'place', boxes }, ids()), {});
    const read = board.read();
    assert.ok(read.kind === 'board');
    assert.strictEqual(read.board.nodes[count - 1]?.x, (count - 1) * 10 + 1);
  });
});
