import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { maxBoardBytes } from '../../../../../tools/canvas/main/tool';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { fakeTimer } from '../../../../helpers/fakeTimer';
import {
  board,
  canvas,
  file,
  gate,
  type Gates,
  link,
  node,
  tab,
  tick,
} from './canvasToolFixtures';

const writtenAt = (y: number) => JSON.stringify({ nodes: [{ ...node, y }] });

suite('Canvas tool', () => {
  test('shows the canvas of the file of its tab, read anew each time the tab shows, as nothing of it is edited yet', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page } = canvas(files);
    await tool.show(page, tab);
    assert.deepStrictEqual(page.messages, [
      { type: 'show', tab: '7', file },
      { type: 'board', tab: '7', file, board: { nodes: [node], edges: [] } },
    ]);
    files[file] = '{}';
    await tool.show(page, tab);
    assert.deepStrictEqual(page.messages.at(-1), {
      type: 'board',
      tab: '7',
      file,
      board: { nodes: [], edges: [] },
    });
  });

  test('says why it draws no canvas of a file too large, of no JSON or of JSON without a canvas', async () => {
    const large = '/boards/large.canvas';
    const text = '/boards/text.canvas';
    const list = '/boards/list.canvas';
    const { tool, page } = canvas(
      { [large]: '{}', [text]: 'nodes', [list]: '[]' },
      { [large]: maxBoardBytes + 1 },
    );
    const errors = [];
    for (const shown of [large, text, list]) {
      await tool.show(page, { id: shown, tool: 'canvas', root: shown });
      errors.push(page.messages.at(-1));
    }
    assert.deepStrictEqual(errors, [
      {
        type: 'board',
        tab: large,
        file: large,
        error: strings.canvas.tooLarge(large),
      },
      {
        type: 'board',
        tab: text,
        file: text,
        error: strings.canvas.notJson(text),
      },
      {
        type: 'board',
        tab: list,
        file: list,
        error: strings.canvas.notBoard(list),
      },
    ]);
  });

  test('tells in a notice how many nodes and edges it leaves out, once while its tab is open', async () => {
    const { tool, page, notices } = canvas({
      [file]: JSON.stringify({
        nodes: [node, { id: 'b' }],
        edges: [{ id: 'e' }],
      }),
    });
    await tool.show(page, tab);
    await tool.show(page, tab);
    assert.deepStrictEqual(notices, [
      { level: 'info', message: strings.canvas.skipped(file, 2) },
    ]);
    tool.closed(page, tab);
    await tool.show(page, tab);
    assert.strictEqual(notices.length, 2);
  });

  test('opens a file in a canvas tab of its own, or the tab drawing it already, named after the file', async () => {
    const { tool, page, tabsOpened } = canvas({});
    await tool.open(page, [file]);
    assert.deepStrictEqual(tabsOpened, [['canvas', [file], true]]);
    assert.deepStrictEqual(
      tool.names([tab]),
      new Map([['7', { name: 'plan.canvas' }]]),
    );
    assert.strictEqual(tool.pathOf(tab), tab.root);
  });

  test('applies the edits the page sends to the canvas it holds, marking the tab unsaved, and takes back and does again each by undo and redo', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }, null, '	') };
    const { tool, page, tabsPosted } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
    });
    assert.deepStrictEqual(
      [board(page).board?.nodes[0]?.x, board(page).changed],
      [14, true],
    );
    assert.deepStrictEqual(tool.names([tab]).get('7'), {
      name: 'plan.canvas',
      unsaved: true,
    });
    assert.strictEqual(tabsPosted.length, 1);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'add',
        node: { type: 'text', x: 0, y: 72, width: 70, height: 54 },
      },
    });
    assert.strictEqual(board(page).made, 'made');
    await tool.receive(page, { type: 'undo', tab: '7' });
    await tool.receive(page, { type: 'undo', tab: '7' });
    assert.deepStrictEqual(
      [board(page).board?.nodes.map((each) => each.x), board(page).changed],
      [[0], undefined],
    );
    assert.strictEqual(tool.unsaved(tab), false);
    await tool.receive(page, { type: 'redo', tab: '7' });
    assert.strictEqual(board(page).board?.nodes[0]?.x, 14);
  });

  test('keeps the edits not saved while its tab is away, reading the file anew only once nothing is unsaved', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
    });
    files[file] = JSON.stringify({ nodes: [{ ...node, x: 700 }] });
    await tool.show(page, tab);
    assert.strictEqual(board(page).board?.nodes[0]?.x, 14);
    await tool.receive(page, { type: 'undo', tab: '7' });
    await tool.show(page, tab);
    assert.strictEqual(board(page).board?.nodes[0]?.x, 700);
  });

  test('keeps its undo and redo once its tab shows again with nothing unsaved and the file as it holds it, as reading the file anew lost the history of a canvas just saved', async () => {
    const files = {
      [file]: JSON.stringify({ nodes: [node] }),
      '/boards/b.canvas': '{}',
    };
    const { tool, page } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
    });
    await tool.receive(page, { type: 'save', tab: '7' });
    await tool.show(page, {
      id: '8',
      tool: 'canvas',
      root: '/boards/b.canvas',
    });
    await tool.show(page, tab);
    await tool.receive(page, { type: 'undo', tab: '7' });
    assert.deepStrictEqual(
      [board(page).board?.nodes[0]?.x, tool.unsaved(tab)],
      [node.x, true],
    );
  });

  test('keeps a copy of a canvas while it has changes not saved, as they lived in memory alone and a shutdown or a crash lost them, and drops it once saved, undone to what was saved or closed', async () => {
    const { recovery, copies } = fakeRecovery();
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page } = canvas(files, {}, [], { saves: 0 }, recovery);
    await tool.show(page, tab);
    const moved = () =>
      tool.receive(page, {
        type: 'edit',
        tab: '7',
        edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
      });

    await moved();
    assert.deepStrictEqual(Object.keys(copies()), ['canvas 7']);
    await tool.receive(page, { type: 'undo', tab: '7' });
    assert.deepStrictEqual(copies(), {});
    await tool.receive(page, { type: 'redo', tab: '7' });
    await tool.receive(page, { type: 'save', tab: '7' });
    assert.deepStrictEqual(copies(), {});
    await moved();
    tool.closed(page, tab);
    assert.deepStrictEqual(copies(), {});
  });

  test('shows the copy a run left of a canvas of its file as its changes not saved, undone back to the file, telling so once, but leaves alone a copy of another file', async () => {
    const recovered = JSON.stringify({ nodes: [{ ...node, x: 700 }] });
    const { recovery } = fakeRecovery({
      'canvas 7': { file, text: recovered },
      'canvas 8': { file: '/boards/other.canvas', text: recovered },
    });
    const files = {
      [file]: JSON.stringify({ nodes: [node] }),
      '/boards/b.canvas': JSON.stringify({ nodes: [node] }),
    };
    const { tool, page, notices } = canvas(
      files,
      {},
      [],
      { saves: 0 },
      recovery,
    );

    await tool.show(page, {
      id: '8',
      tool: 'canvas',
      root: '/boards/b.canvas',
    });
    assert.strictEqual(
      tool.unsaved({ id: '8', tool: 'canvas', root: '/boards/b.canvas' }),
      false,
    );
    await tool.show(page, tab);
    assert.strictEqual(board(page).board?.nodes[0]?.x, 700);
    assert.strictEqual(tool.unsaved(tab), true);
    assert.deepStrictEqual(
      notices.map(({ message }) => message),
      [strings.editor.recovered(file)],
    );
    await tool.show(page, tab);
    assert.strictEqual(notices.length, 1);

    await tool.receive(page, { type: 'undo', tab: '7' });
    assert.strictEqual(board(page).board?.nodes[0]?.x, node.x);
    assert.strictEqual(tool.unsaved(tab), false);
  });

  test('drops a copy a run left that holds the canvas of the file as it is, as one left on disk came back once the file changed outside as changes not saved, and saving them undid the change', async () => {
    const text = JSON.stringify({ nodes: [node] });
    const { recovery, dropped } = fakeRecovery({
      'canvas 7': { file, text },
    });
    const { tool, page } = canvas(
      { [file]: text },
      {},
      [],
      { saves: 0 },
      recovery,
    );
    await tool.show(page, tab);
    assert.strictEqual(tool.unsaved(tab), false);
    assert.deepStrictEqual(dropped, ['canvas 7']);
  });

  test('says once that saving writes over the change of a file changed while its tab was away with edits not saved, as it said so only of a change while the tab showed', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, notices } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
    });
    tool.hide(page);
    await tool.show(page, tab);
    assert.deepStrictEqual(notices, []);

    tool.hide(page);
    files[file] = JSON.stringify({ nodes: [{ ...node, x: 700 }] });
    await tool.show(page, tab);
    await tool.show(page, tab);

    assert.strictEqual(board(page).board?.nodes[0]?.x, 14);
    assert.deepStrictEqual(
      notices.map(({ message }) => message),
      [strings.editor.changedOutside(file)],
    );
  });

  test('reads its file anew once it changes while its tab shows and nothing of it is unsaved, as the editor follows its file, and takes no change for its own save', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, changed } = canvas(files);
    await tool.show(page, tab);
    files[file] = JSON.stringify({ nodes: [{ ...node, x: 700 }] });
    await changed(file);
    assert.strictEqual(board(page).board?.nodes[0]?.x, 700);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
    });
    await tool.receive(page, { type: 'save', tab: '7' });
    const boards = page.messages.filter((each) => each.type === 'board').length;
    await changed(file);
    assert.strictEqual(
      page.messages.filter((each) => each.type === 'board').length,
      boards,
    );
  });

  test('keeps its edits not saved once its file changes while its tab shows, saying that saving writes over the change', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, changed, notices } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, x: 14 }] },
    });
    files[file] = JSON.stringify({ nodes: [{ ...node, x: 700 }] });
    await changed(file);
    assert.strictEqual(board(page).board?.nodes[0]?.x, 14);
    assert.deepStrictEqual(
      notices.map(({ message }) => message),
      [strings.editor.changedOutside(file)],
    );
  });

  test('watches its file only while its tab shows', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, watched } = canvas(files);
    await tool.show(page, tab);
    assert.deepStrictEqual([...watched.keys()], [file]);
    tool.hide(page);
    assert.deepStrictEqual([...watched.keys()], []);
    await tool.show(page, tab);
    tool.closed(page, tab);
    assert.deepStrictEqual([...watched.keys()], []);
  });

  test('draws an empty canvas for a file not there yet, writing it on its first save though nothing was added to it, as the editor makes a new file', async () => {
    const made = '/boards/new.canvas';
    const files: Record<string, string> = {};
    const { tool, page, saved } = canvas(files);
    await tool.show(page, { id: '9', tool: 'canvas', root: made });
    assert.deepStrictEqual(board(page).board, { nodes: [], edges: [] });
    assert.strictEqual(board(page).error, undefined);
    await tool.receive(page, { type: 'save', tab: '9' });
    await tool.receive(page, { type: 'save', tab: '9' });
    assert.deepStrictEqual(saved, [[made, '{}']]);
  });

  test('places the files dropped on a canvas as file nodes from where they fell, one below the other, by their paths from the folder of its vault, as one change, and leaves out a file outside that folder, saying so', async () => {
    const note = path.resolve('/boards/notes/a.md');
    const other = path.resolve('/boards/b.txt');
    const outside = path.resolve('/elsewhere/c.txt');
    const files = { [file]: '{}', [note]: 'A', [other]: 'B' };
    const { tool, page, notices } = canvas(files);
    await tool.show(page, tab);
    const box = { x: 14, y: 36, width: 210, height: 144 };
    await tool.dropped(page, [note, other, outside], { tab: '7', box });
    const shown = page.messages.filter((each) => each.type === 'board').at(-1);
    assert.deepStrictEqual(shown?.type === 'board' && shown.board?.nodes, [
      { id: 'made', type: 'file', file: 'notes/a.md', ...box },
      { id: 'made2', type: 'file', file: 'b.txt', ...box, y: 180 },
    ]);
    assert.deepStrictEqual(shown?.type === 'board' && shown.made, 'made');
    assert.deepStrictEqual(notices, [
      {
        level: 'info',
        message: strings.canvas.outsideVault([outside], path.dirname(file)),
      },
    ]);
    await tool.receive(page, { type: 'undo', tab: '7' });
    const undone = page.messages.filter((each) => each.type === 'board').at(-1);
    assert.deepStrictEqual(undone?.type === 'board' && undone.board?.nodes, []);
  });

  test('places the paths pasted on a canvas as file nodes, as files dropped on it are', async () => {
    const note = path.resolve('/boards/notes/a.md');
    const { tool, page } = canvas({ [file]: '{}', [note]: 'A' });
    await tool.show(page, tab);
    const box = { x: 14, y: 36, width: 210, height: 144 };
    await tool.receive(page, {
      type: 'placeFiles',
      tab: '7',
      files: [note],
      box,
    });
    const shown = page.messages.filter((each) => each.type === 'board').at(-1);
    assert.deepStrictEqual(shown?.type === 'board' && shown.board?.nodes, [
      { id: 'made', type: 'file', file: 'notes/a.md', ...box },
    ]);
  });

  test('saves the files pasted or dropped on a canvas before Mod+S, though placing them reads the folders above it first, as a save that came first wrote the canvas without them', async () => {
    const note = path.resolve('/boards/notes/a.md');
    const { tool, page, saved } = canvas({ [file]: '{}', [note]: 'A' });
    await tool.show(page, tab);
    const box = { x: 14, y: 36, width: 210, height: 144 };
    await Promise.all([
      tool.receive(page, { type: 'placeFiles', tab: '7', files: [note], box }),
      tool.receive(page, { type: 'save', tab: '7' }),
    ]);
    assert.match(saved.at(-1)?.[1] ?? '', /"file":"notes\/a\.md"/);
  });

  test('takes a drop on a canvas only with paths, a tab it holds and a box whole and in bounds, and no drop, edit, undo, redo or save from a page not holding the tab, as the page is not trusted', async () => {
    const note = path.resolve('/boards/a.md');
    const gates: Gates = { saves: 0 };
    const { tool, page } = canvas({ [file]: '{}', [note]: 'A' }, {}, [], gates);
    await tool.show(page, tab);
    const before = page.messages.length;
    const box = { x: 0, y: 0, width: 70, height: 36 };
    for (const [files, message] of [
      [[note], { tab: '7', box: { ...box, width: 'wide' } }],
      [[note], { tab: '8', box }],
      [[7], { tab: '7', box }],
      ['a.md', { tab: '7', box }],
      [[note], undefined],
    ] as const) {
      await tool.dropped(page, files, message);
    }
    gates.refused = true;
    await tool.dropped(page, [note], { tab: '7', box });
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'add', node: { type: 'text', ...box } },
    });
    for (const type of ['undo', 'redo', 'save'] as const) {
      await tool.receive(page, { type, tab: '7' });
    }
    assert.deepStrictEqual(
      [page.messages.length, tool.unsaved(tab), gates.saves],
      [before, false, 0],
    );
  });

  test('tells the page where the file of each file node is and the head of its text, read again each time its tab shows', async () => {
    const note = path.resolve('/boards/note.md');
    const files = {
      [file]: JSON.stringify({
        nodes: [
          {
            id: 'n',
            type: 'file',
            file: 'note.md',
            x: 0,
            y: 0,
            width: 70,
            height: 36,
          },
        ],
      }),
      [note]: 'Hello\n',
    };
    const { tool, page } = canvas(files);
    const told = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      return page.messages.filter((each) => each.type === 'files').at(-1);
    };
    await tool.show(page, tab);
    assert.deepStrictEqual(await told(), {
      type: 'files',
      tab: '7',
      files: { 'note.md': { path: note, text: 'Hello\n' } },
    });
    files[note] = 'Changed\n';
    await tool.show(page, tab);
    assert.deepStrictEqual(await told(), {
      type: 'files',
      tab: '7',
      files: { 'note.md': { path: note, text: 'Changed\n' } },
    });
  });

  test('reads the title of the URL typed into a link node once the typing rests, rather than of every URL on the way to it', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const { tool, page, titled } = canvas(
      { [file]: JSON.stringify({ nodes: [link('l', 'https://a.example/')] }) },
      {},
      [],
      { saves: 0 },
      undefined,
      timer,
    );
    await tool.show(page, tab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    titled.length = 0;
    for (const url of ['https://e', 'https://ex', 'https://example.dev/x']) {
      await tool.receive(page, {
        type: 'edit',
        tab: '7',
        edit: { kind: 'text', id: 'l', text: url, session: 1 },
      });
    }
    assert.deepStrictEqual(titled, []);

    assert.strictEqual(waiting().length, 1);
    await fire();
    assert.deepStrictEqual(titled, ['https://example.dev/x']);
  });

  test('tells the page the title of the page of a link node placed', async () => {
    const { tool, page, titled } = canvas({ [file]: '{}' });
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'link',
        url: 'https://example.com/placed',
        box: { x: 0, y: 0, width: 70, height: 36 },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(titled, ['https://example.com/placed']);
    assert.deepStrictEqual(
      page.messages.filter((each) => each.type === 'titles').at(-1),
      {
        type: 'titles',
        titles: {
          'https://example.com/placed': 'Title of https://example.com/placed',
        },
      },
    );
  });

  test('tells the page the title of the page each link node points to, read once a page while the app runs, and only from the web', async () => {
    const { tool, page, titled } = canvas({
      [file]: JSON.stringify({
        nodes: [
          link('a', 'https://example.com/a'),
          link('b', 'https://example.com/a'),
          link('c', 'https://example.com/nameless'),
          link('d', 'file:///etc/passwd'),
          link('e', 'http://example.com/plain'),
        ],
      }),
    });
    await tool.show(page, tab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tool.show(page, tab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(titled, [
      'https://example.com/a',
      'https://example.com/nameless',
    ]);
    assert.deepStrictEqual(
      page.messages.filter((each) => each.type === 'titles'),
      [
        {
          type: 'titles',
          titles: { 'https://example.com/a': 'Title of https://example.com/a' },
        },
        {
          type: 'titles',
          titles: { 'https://example.com/a': 'Title of https://example.com/a' },
        },
      ],
    );
  });

  test('saves the canvas in the layout of its file, the tab no longer unsaved, and a save asked for with nothing to save writes nothing', async () => {
    const written = JSON.stringify({ nodes: [node], edges: [] }, null, 2);
    const files = { [file]: written };
    const { tool, page, saved } = canvas(files);
    await tool.show(page, tab);
    await tool.receive(page, { type: 'save', tab: '7' });
    assert.deepStrictEqual(saved, []);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    assert.strictEqual(await tool.saveUnsaved(page, tab), true);
    assert.deepStrictEqual(saved, [
      [
        file,
        JSON.stringify({ nodes: [{ ...node, y: 18 }], edges: [] }, null, 2),
      ],
    ]);
    assert.strictEqual(tool.unsaved(tab), false);
    assert.strictEqual(board(page).changed, undefined);
  });

  test('keeps an edit made while the canvas is saved unsaved, writing what it held once the save began, never taking its own save for a change from outside, and saving a tab one save at a time', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const gates: Gates = { saves: 0 };
    const { tool, page, saved, changed, notices } = canvas(
      files,
      {},
      [],
      gates,
    );
    await tool.show(page, tab);
    const placed = (y: number) =>
      tool.receive(page, {
        type: 'edit',
        tab: '7',
        edit: { kind: 'place', boxes: [{ ...node, y }] },
      });
    await placed(18);
    const first = gate();
    gates.saving = first.closed;
    const saving = tool.receive(page, { type: 'save', tab: '7' });
    await tick();
    await placed(36);
    first.open();
    await saving;
    assert.deepStrictEqual(saved, [[file, writtenAt(18)]]);
    assert.strictEqual(tool.unsaved(tab), true);
    assert.strictEqual(board(page).changed, true);
    await changed(file);
    assert.deepStrictEqual(board(page).board?.nodes, [{ ...node, y: 36 }]);
    assert.deepStrictEqual(notices, []);

    const second = gate();
    gates.saving = second.closed;
    gates.saves = 0;
    const both = [
      tool.receive(page, { type: 'save', tab: '7' }),
      tool.saveUnsaved(page, tab),
    ];
    await tick();
    assert.strictEqual(gates.saves, 1);
    second.open();
    await Promise.all(both);
    assert.deepStrictEqual(saved, [
      [file, writtenAt(18)],
      [file, writtenAt(36)],
    ]);
    assert.strictEqual(tool.unsaved(tab), false);
  });

  test('keeps the board it saved when the file read as it changed outside was read before the save wrote it, as the board read from before the save replaced the one saved', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const gates: Gates = { saves: 0 };
    const { tool, page, changed, notices } = canvas(files, {}, [], gates);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    const back = gate();
    gates.readBack = back.closed;
    await changed(file);
    const saving = tool.receive(page, { type: 'save', tab: '7' });
    await tick();
    gates.readBack = undefined;
    back.open();
    await saving;
    await tick();

    assert.deepStrictEqual(board(page).board?.nodes, [{ ...node, y: 18 }]);
    assert.strictEqual(tool.unsaved(tab), false);
    assert.deepStrictEqual(notices, []);
  });

  test('keeps an edit made to a canvas while its file is read again as its tab shows again, rather than the board read over it', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const gates: Gates = { saves: 0 };
    const { tool, page } = canvas(files, {}, [], gates);
    await tool.show(page, tab);
    const reading = gate();
    gates.reading = reading.closed;
    const showing = tool.show(page, tab);
    await tick();
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'place', boxes: [{ ...node, y: 18 }] },
    });
    reading.open();
    await showing;
    assert.deepStrictEqual(board(page).board?.nodes, [{ ...node, y: 18 }]);
    assert.strictEqual(tool.unsaved(tab), true);
  });

  test('says why it saves no canvas that is read-only, keeping its edits unsaved', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page, notices } = canvas(files, {}, [file]);
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: { kind: 'delete', nodes: ['a'], edges: [] },
    });
    assert.strictEqual(await tool.saveUnsaved(page, tab), false);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.canvas.readOnly(file) },
    ]);
    assert.strictEqual(tool.unsaved(tab), true);
  });

  test('takes no edit that is not whole, as the page is not trusted', async () => {
    const files = { [file]: JSON.stringify({ nodes: [node] }) };
    const { tool, page } = canvas(files);
    await tool.show(page, tab);
    const before = page.messages.length;
    await tool.receive(
      page,
      JSON.parse(
        '{"type":"edit","tab":"7","edit":{"kind":"place","boxes":[{"id":"a","x":"1","y":0,"width":70,"height":36}]}}',
      ),
    );
    await tool.receive(page, JSON.parse('{"type":"edit","tab":9,"edit":{}}'));
    assert.strictEqual(page.messages.length, before);
    assert.strictEqual(tool.unsaved(tab), false);
  });

  test('bounds concurrent title fetches, retries rejected fetches, and does not post titles after the tab is hidden', async () => {
    const urls = Array.from(
      { length: 8 },
      (_, index) => `https://example.com/${index}`,
    );
    const files = {
      [file]: JSON.stringify({
        nodes: urls.map((url, index) => link(`n${index}`, url)),
      }),
    };
    let active = 0;
    let peak = 0;
    let failFirst = true;
    const pending: {
      url: string;
      finish: (title: string | undefined) => void;
    }[] = [];
    const { tool, page } = canvas(
      files,
      {},
      [],
      undefined,
      undefined,
      undefined,
      (url) => {
        if (url === urls[0] && failFirst) {
          failFirst = false;
          return Promise.reject(new Error('offline'));
        }
        active += 1;
        peak = Math.max(peak, active);
        return new Promise((resolve) => {
          pending.push({
            url,
            finish: (title) => {
              active -= 1;
              resolve(title);
            },
          });
        });
      },
    );
    await tool.show(page, tab);
    await tick();
    assert.ok(peak <= 4, `peak concurrency was ${peak}`);
    tool.hide(page);
    while (pending.length > 0) {
      const next = pending.shift();
      next?.finish(`Title of ${next.url}`);
      await tick();
    }
    assert.deepStrictEqual(
      page.messages.filter((each) => each.type === 'titles'),
      [],
    );

    await tool.show(page, tab);
    await tick();
    assert.strictEqual(
      pending.some((each) => each.url === urls[0]),
      true,
    );
    while (pending.length > 0) {
      const next = pending.shift();
      next?.finish(`Title of ${next.url}`);
      await tick();
    }
    assert.ok(
      page.messages.some(
        (each) =>
          each.type === 'titles' &&
          each.titles[urls[0]] === `Title of ${urls[0]}`,
      ),
    );
  });
});
