import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { EditedBoard } from '../../../../../tools/canvas/main/edited';
import {
  board,
  canvas,
  file,
  gate,
  type Gates,
  node,
  tab,
  tick,
} from './canvasToolFixtures';

const fileNode = (id: string, name: string) => ({
  id,
  type: 'file',
  file: name,
  x: 0,
  y: 0,
  width: 70,
  height: 36,
});

const textNode = (id: string, x = 0) => ({
  id,
  type: 'text',
  text: id,
  x,
  y: 0,
  width: 70,
  height: 54,
});

const fixedId = (value: string) => () => value;

const sequentialIds = () => {
  let made = 0;
  return () => `new${++made}`;
};

suite('Canvas tool reloads and rejected placement edits', () => {
  test('marks external disk reloads with reloaded: true', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, changed } = canvas(files);
    await tool.show(page, tab);
    files[file] = JSON.stringify({ nodes: [{ ...node, text: 'Disk' }] });

    await changed(file);

    const latest = board(page);
    assert.strictEqual(latest.reloaded, true);
    assert.deepStrictEqual(latest.board?.nodes[0], { ...node, text: 'Disk' });
  });

  test('posts the authoritative board back when a well-formed place or reroute edit is rejected or a no-op', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const { tool, page } = canvas(files);
    await tool.show(page, tab);
    const before = page.messages.filter((each) => each.type === 'board').length;

    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [node] },
    });
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'reroute',
        edge: 'missing',
        end: 'to',
        node: 'a',
        side: 'left',
      },
    });

    const after = page.messages.filter((each) => each.type === 'board').length;
    assert.strictEqual(after, before + 2);
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('drops stale async node file reads and clears posted files when file nodes are deleted', async () => {
    const firstNote = path.resolve('/boards/first.md');
    const secondNote = path.resolve('/boards/second.md');
    const firstGate = gate();
    const gates: Gates = {
      saves: 0,
      readNodeFile: (name) =>
        name === firstNote ? firstGate.closed : undefined,
    };
    const { tool, page } = canvas(
      {
        [file]: JSON.stringify({ nodes: [fileNode('f1', 'first.md')] }),
        [firstNote]: 'First\n',
        [secondNote]: 'Second\n',
      },
      {},
      [],
      gates,
    );
    await tool.show(page, tab);
    await tick();
    assert.deepStrictEqual(
      page.messages.filter((each) => each.type === 'files'),
      [],
    );

    await tool.receive(page, {
      type: 'placeFiles',
      tab: '7',
      files: [secondNote],
      box: { x: 100, y: 0, width: 70, height: 36 },
    });
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'delete', nodes: ['f1'], edges: [] },
    });
    await tick();
    firstGate.open();
    await tick();
    assert.deepStrictEqual(
      page.messages.filter((each) => each.type === 'files').at(-1),
      {
        type: 'files',
        tab: '7',
        files: { 'second.md': { path: secondNote, text: 'Second\n' } },
      },
    );

    const secondId = board(page).board?.nodes[0]?.id;
    assert.ok(secondId !== undefined);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'delete', nodes: [secondId], edges: [] },
    });
    await tick();
    assert.deepStrictEqual(
      page.messages.filter((each) => each.type === 'files').at(-1),
      { type: 'files', tab: '7', files: {} },
    );
  });

  test('avoids node and edge ID collisions when newId repeats an existing ID', () => {
    const edited = new EditedBoard(
      JSON.stringify({
        nodes: [
          textNode('a'),
          textNode('b', 140),
          { id: 'odd', type: 'sticker', x: 0, y: 0, width: 1, height: 1 },
        ],
        edges: [{ id: 'ab', fromNode: 'a', toNode: 'b' }],
      }),
    );
    const added = edited.apply(
      {
        kind: 'add',
        node: { type: 'text', x: 7, y: 18, width: 70, height: 54 },
      },
      fixedId('a'),
    );
    assert.ok(added?.made !== undefined && added.made !== 'a');

    const linked = edited.apply(
      {
        kind: 'link',
        url: 'https://example.com/',
        box: { x: 14, y: 18, width: 70, height: 54 },
      },
      fixedId('ab'),
    );
    assert.ok(linked?.made !== undefined && linked.made !== 'ab');

    const dropped = edited.apply(
      {
        kind: 'files',
        files: [
          { file: 'one.md', box: { x: 0, y: 18, width: 70, height: 54 } },
          { file: 'two.md', box: { x: 0, y: 72, width: 70, height: 54 } },
        ],
      },
      fixedId('odd'),
    );
    assert.ok(dropped?.made !== undefined && dropped.made !== 'odd');

    const connected = edited.apply(
      {
        kind: 'connect',
        fromNode: 'a',
        fromSide: 'right',
        toNode: 'b',
        toSide: 'left',
      },
      fixedId('a'),
    );
    assert.ok(connected?.made !== undefined && connected.made !== 'a');

    const read = edited.read();
    assert.ok(read.kind === 'board');
    const allIds = [
      ...read.board.nodes.map((each) => each.id),
      ...read.board.edges.map((each) => each.id),
    ];
    assert.strictEqual(new Set(allIds).size, allIds.length);
  });

  test('does not dirty a bare group or edge on an empty label and deletes the label property when cleared', () => {
    const box = { x: 0, y: 0, width: 140, height: 90 };
    const edited = new EditedBoard(
      JSON.stringify({
        nodes: [
          textNode('a'),
          textNode('b', 140),
          { id: 'bareGroup', type: 'group', ...box },
          { id: 'namedGroup', type: 'group', label: 'Plan', ...box },
        ],
        edges: [
          { id: 'bareEdge', fromNode: 'a', toNode: 'b' },
          { id: 'namedEdge', fromNode: 'b', toNode: 'a', label: 'uses' },
        ],
      }),
    );

    assert.strictEqual(
      edited.apply(
        { kind: 'text', id: 'bareGroup', text: '', session: 1 },
        sequentialIds(),
      ),
      undefined,
    );
    assert.strictEqual(
      edited.apply(
        { kind: 'text', id: 'bareEdge', text: '', session: 2 },
        sequentialIds(),
      ),
      undefined,
    );
    assert.strictEqual(edited.changed(), false);
    assert.strictEqual(edited.undo(), false);

    assert.deepStrictEqual(
      edited.apply(
        { kind: 'text', id: 'namedGroup', text: '', session: 3 },
        sequentialIds(),
      ),
      {},
    );
    assert.deepStrictEqual(
      edited.apply(
        { kind: 'text', id: 'namedEdge', text: '', session: 4 },
        sequentialIds(),
      ),
      {},
    );
    const parsed: unknown = JSON.parse(edited.text());
    assert.ok(typeof parsed === 'object' && parsed !== null);
    const nodes: unknown = Reflect.get(parsed, 'nodes');
    const edges: unknown = Reflect.get(parsed, 'edges');
    assert.ok(Array.isArray(nodes) && Array.isArray(edges));
    const clearedGroup: unknown = nodes.find(
      (each: unknown) =>
        typeof each === 'object' &&
        each !== null &&
        Reflect.get(each, 'id') === 'namedGroup',
    );
    const clearedEdge: unknown = edges.find(
      (each: unknown) =>
        typeof each === 'object' &&
        each !== null &&
        Reflect.get(each, 'id') === 'namedEdge',
    );
    assert.ok(typeof clearedGroup === 'object' && clearedGroup !== null);
    assert.ok(typeof clearedEdge === 'object' && clearedEdge !== null);
    assert.strictEqual('label' in clearedGroup, false);
    assert.strictEqual('label' in clearedEdge, false);
  });
});
