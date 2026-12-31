import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test, vi } from 'vitest';
import { EditedBoard } from '../../../../../tools/canvas/main/edited';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { fakeTimer } from '../../../../helpers/fakeTimer';
import {
  board,
  canvas,
  CanvasPage,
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

  test('does not resurrect recovery copies or post notices/boards when a canvas tab closes during saveFile', async () => {
    const { recovery, copies } = fakeRecovery();
    const gates: Gates = { saves: 0 };
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const { tool, page, notices, tabsPosted } = canvas(
      files,
      {},
      [],
      gates,
      recovery,
    );
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    const savingGate = gate();
    gates.saving = savingGate.closed;
    const saving = tool.unsaved.save(page, tab);
    await tick();
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 36 }] },
    });
    const postsBeforeClose = tabsPosted.length;
    tool.closed(page, tab);
    const messagesAfterClose = page.messages.length;
    assert.deepStrictEqual(copies(), {});
    savingGate.open();
    assert.strictEqual(await saving, false);
    assert.deepStrictEqual(copies(), {});
    assert.strictEqual(tabsPosted.length, postsBeforeClose);
    assert.strictEqual(page.messages.length, messagesAfterClose);
    assert.deepStrictEqual(notices, []);

    const failGates: Gates = { saves: 0 };
    const failCase = canvas(
      { [file]: JSON.stringify({ nodes: [node], edges: [] }) },
      {},
      [file],
      failGates,
    );
    await failCase.tool.show(failCase.page, tab);
    await failCase.tool.receive(failCase.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    const failGate = gate();
    failGates.saving = failGate.closed;
    const failSaving = failCase.tool.unsaved.save(failCase.page, tab);
    await tick();
    failCase.tool.closed(failCase.page, tab);
    const failMessagesAfterClose = failCase.page.messages.length;
    failGate.open();
    assert.strictEqual(await failSaving, false);
    assert.strictEqual(failCase.page.messages.length, failMessagesAfterClose);
    assert.deepStrictEqual(failCase.notices, []);
  });

  test('detaches tabs on discard and discardAll so mid-save, mid-drop, and recovery reads cannot resurrect recovery or post messages', async () => {
    const { recovery, copies } = fakeRecovery();
    const gates: Gates = { saves: 0 };
    const made = canvas(
      { [file]: JSON.stringify({ nodes: [node], edges: [] }) },
      {},
      [],
      gates,
      recovery,
    );
    await made.tool.show(made.page, tab);
    await made.tool.receive(made.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    const savingGate = gate();
    gates.saving = savingGate.closed;
    const saving = made.tool.unsaved.save(made.page, tab);
    await tick();
    await made.tool.receive(made.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 36 }] },
    });
    made.tool.unsaved.discard(tab);
    assert.strictEqual(made.tool.unsaved.has(tab), false);
    assert.deepStrictEqual(copies(), {});
    const messagesAfterDiscard = made.page.messages.length;
    savingGate.open();
    assert.strictEqual(await saving, false);
    assert.deepStrictEqual(copies(), {});
    assert.strictEqual(made.page.messages.length, messagesAfterDiscard);

    const allRecovery = fakeRecovery({
      'canvas 7': {
        file,
        text: JSON.stringify({ nodes: [{ ...node, y: 99 }], edges: [] }),
      },
    });
    const readGate = gate();
    const allGates: Gates = { saves: 0, reading: readGate.closed };
    const allCase = canvas(
      { [file]: JSON.stringify({ nodes: [node], edges: [] }) },
      {},
      [],
      allGates,
      allRecovery.recovery,
    );
    allCase.tabs.push(tab);
    const loadingSave = allCase.tool.unsaved.save(allCase.page, tab);
    await tick();
    allCase.tool.unsaved.discardAll();
    assert.strictEqual(allCase.tool.unsaved.has(tab), false);
    readGate.open();
    assert.strictEqual(await loadingSave, false);
    assert.deepStrictEqual(allRecovery.copies(), {});
    assert.deepStrictEqual(allCase.notices, []);
  });

  test('drops pending and in-flight placeFiles drops when a canvas tab closes', async () => {
    const { recovery, copies } = fakeRecovery();
    const vaultGate = gate();
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const made = canvas(files, {}, [], { saves: 0 }, recovery);
    const isFolderSpy = vi.fn(() => vaultGate.closed.then(() => false));
    const access = Reflect.get(made.tool, 'access');
    assert.ok(typeof access === 'object' && access !== null);
    Reflect.set(access.files, 'isFolder', isFolderSpy);
    await made.tool.show(made.page, tab);
    const outside = path.resolve('/outside/escape.md');
    const inside = path.resolve('/boards/note.md');
    const dropping = made.tool.receive(made.page, {
      type: 'placeFiles',
      tab: '7',
      files: [outside, inside],
      box: { x: 10, y: 10, width: 70, height: 36 },
    });
    await tick();
    made.tool.closed(made.page, tab);
    vaultGate.open();
    await dropping;
    assert.deepStrictEqual(made.notices, []);
    assert.deepStrictEqual(copies(), {});

    const saveGate = gate();
    const queuedGates: Gates = { saves: 0, saving: saveGate.closed };
    const queued = canvas(
      { [file]: JSON.stringify({ nodes: [node], edges: [] }) },
      {},
      [],
      queuedGates,
    );
    const queuedIsFolder = vi.fn(() => Promise.resolve(false));
    const queuedAccess = Reflect.get(queued.tool, 'access');
    assert.ok(typeof queuedAccess === 'object' && queuedAccess !== null);
    Reflect.set(queuedAccess.files, 'isFolder', queuedIsFolder);
    await queued.tool.show(queued.page, tab);
    await queued.tool.receive(queued.page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    const pendingSave = queued.tool.unsaved.save(queued.page, tab);
    await tick();
    const queuedDrop = queued.tool.receive(queued.page, {
      type: 'placeFiles',
      tab: '7',
      files: [inside],
      box: { x: 10, y: 10, width: 70, height: 36 },
    });
    queued.tool.closed(queued.page, tab);
    saveGate.open();
    await Promise.all([pendingSave, queuedDrop]);
    assert.strictEqual(queuedIsFolder.mock.calls.length, 0);
  });

  test('resolves target pages after reading disk in changedOutside when a tab moves windows or hides mid-read', async () => {
    const readGate = gate();
    const gates: Gates = { saves: 0 };
    const files = { [file]: JSON.stringify({ nodes: [node], edges: [] }) };
    const made = canvas(files, {}, [], gates);
    const otherPage = new CanvasPage();
    await made.tool.show(made.page, tab);
    const initialBoards = made.page.messages.filter(
      (each) => each.type === 'board',
    ).length;

    files[file] = JSON.stringify({
      nodes: [{ ...node, text: 'Updated on disk' }],
      edges: [],
    });
    gates.reading = readGate.closed;
    const reloading = made.changed(file);
    await tick();
    const showing = made.tool.show(otherPage, tab);
    gates.reading = undefined;
    readGate.open();
    await Promise.all([reloading, showing]);

    assert.strictEqual(
      made.page.messages.filter((each) => each.type === 'board').length,
      initialBoards,
    );
    const otherBoard = otherPage.messages.find(
      (each) => each.type === 'board' && 'reloaded' in each && each.reloaded,
    );
    assert.ok(otherBoard?.type === 'board' && 'board' in otherBoard);
    assert.deepStrictEqual(otherBoard.board?.nodes[0], {
      ...node,
      text: 'Updated on disk',
    });

    await made.tool.receive(otherPage, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 54 }] },
    });
    files[file] = JSON.stringify({
      nodes: [{ ...node, text: 'Changed while dirty' }],
      edges: [],
    });
    const dirtyGate = gate();
    gates.reading = dirtyGate.closed;
    const dirtyReload = made.changed(file);
    await tick();
    made.tool.hide(otherPage);
    gates.reading = undefined;
    dirtyGate.open();
    await dirtyReload;
    assert.deepStrictEqual(made.notices, []);
    await made.tool.show(otherPage, tab);
    assert.strictEqual(made.notices.length, 1);
  });

  test('cancels pending typedNodes debounce timers on quit', async () => {
    const { timer, waiting } = fakeTimer();
    const files = {
      [file]: JSON.stringify({
        nodes: [
          {
            id: 'a',
            type: 'link',
            url: 'https://example.com',
            x: 0,
            y: 0,
            width: 70,
            height: 36,
          },
        ],
        edges: [],
      }),
    };
    const { tool, page } = canvas(files, {}, [], undefined, undefined, timer);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'text',
        id: 'a',
        text: 'https://example.com/updated',
        session: 1,
      },
    });
    assert.strictEqual(waiting().length, 1);

    tool.quit();
    assert.strictEqual(waiting().length, 0);
  });

  test('posts board with rejectedText when a text edit is capped by maxBoardBytes or rejected by pointedAt', async () => {
    const files = {
      [file]: JSON.stringify({
        nodes: [
          textNode('t1'),
          { ...textNode('pad', 280), text: 'b'.repeat(3_000_000) },
          fileNode('f1', 'note.md'),
          {
            id: 'l1',
            type: 'link',
            url: 'https://example.com',
            x: 140,
            y: 0,
            width: 70,
            height: 36,
          },
        ],
        edges: [],
      }),
    };
    const { tool, page, notices } = canvas(files);
    await tool.show(page, tab);

    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'text', id: 'f1', text: 'bad\0path.md', session: 1 },
    });
    const fileRejected = page.messages.findLast(
      (each) => each.type === 'board' && 'board' in each,
    );
    assert.ok(fileRejected?.type === 'board' && 'board' in fileRejected);
    assert.deepStrictEqual(fileRejected.rejectedText, { id: 'f1', session: 1 });

    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'text',
        id: 'l1',
        text: `https://example.com/${'a'.repeat(9000)}`,
        session: 2,
      },
    });
    const linkRejected = page.messages.findLast(
      (each) => each.type === 'board' && 'board' in each,
    );
    assert.ok(linkRejected?.type === 'board' && 'board' in linkRejected);
    assert.deepStrictEqual(linkRejected.rejectedText, { id: 'l1', session: 2 });

    const boardsBefore = page.messages.filter(
      (each) => each.type === 'board',
    ).length;
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'text',
        id: 't1',
        text: 'a'.repeat(50_000_000),
        session: 3,
      },
    });
    assert.strictEqual(
      page.messages.filter((each) => each.type === 'board').length,
      boardsBefore + 1,
    );
    const capped = page.messages.findLast(
      (each) => each.type === 'board' && 'board' in each,
    );
    assert.ok(capped?.type === 'board' && 'board' in capped);
    assert.deepStrictEqual(capped.rejectedText, { id: 't1', session: 3 });
    assert.strictEqual(notices.length, 1);
  });
});
