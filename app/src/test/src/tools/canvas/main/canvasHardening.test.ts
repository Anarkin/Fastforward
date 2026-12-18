import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
  readingFile,
  readWithinLimit,
} from '../../../../../lib/main/fileBlocks';
import { isDevicePath } from '../../../../../lib/main/paths';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { strings } from '../../../../../lib/shared/strings';
import { EditedBoard } from '../../../../../tools/canvas/main/edited';
import { nodeFilesOf } from '../../../../../tools/canvas/main/nodeFiles';
import {
  readTitle,
  titleIn,
} from '../../../../../tools/canvas/main/pageTitles';
import { boardOf } from '../../../../../tools/canvas/main/reading';
import {
  keepBoardCopy,
  recoveryKey,
  saveBoardCheckpoint,
  type HeldBoard,
} from '../../../../../tools/canvas/main/recovery';
import { foundOnBoard } from '../../../../../tools/canvas/page/finds';
import { placedBox } from '../../../../../tools/canvas/page/placing';
import {
  farthestPlace,
  maxBoardBytes,
} from '../../../../../tools/canvas/shared/board';
import { fakeRecovery } from '../../../../helpers/fakeRecovery';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { board, canvas, file, node, tab } from './canvasToolFixtures';

suite('Canvas hardening regressions', () => {
  let folder: string;

  beforeAll(() => {
    folder = tempFolder('canvas-hardening');
    fs.mkdirSync(path.join(folder, 'subdir'), { recursive: true });
    fs.writeFileSync(path.join(folder, 'sample.txt'), 'hello', 'utf8');
  });

  afterAll(() => {
    removeFolder(folder);
  });

  test('enforces maxItems and maxBytes in EditedBoard and rolls back capped edits', () => {
    const edited = new EditedBoard('{}', 1024 * 1024, 300, 2);
    let seq = 1;
    const nextId = () => `n${seq++}`;
    assert.ok(
      edited.apply(
        {
          kind: 'add',
          node: { type: 'text', x: 0, y: 0, width: 100, height: 50 },
        },
        nextId,
      ),
    );
    assert.strictEqual(edited.wasCapped(), false);
    assert.ok(
      edited.apply(
        {
          kind: 'add',
          node: { type: 'text', x: 10, y: 10, width: 100, height: 50 },
        },
        nextId,
      ),
    );
    assert.strictEqual(
      edited.apply(
        {
          kind: 'add',
          node: { type: 'text', x: 20, y: 20, width: 100, height: 50 },
        },
        nextId,
      ),
      undefined,
    );
    assert.strictEqual(edited.wasCapped(), true);
    const read = edited.read();
    assert.strictEqual(read.kind, 'board');
    assert.strictEqual(read.board.nodes.length, 2);

    const beforeText = edited.text();
    assert.strictEqual(
      edited.apply(
        { kind: 'text', id: 'n1', text: 'x'.repeat(500), session: 1 },
        nextId,
      ),
      undefined,
    );
    assert.strictEqual(edited.wasCapped(), true);
    assert.strictEqual(edited.text(), beforeText);

    assert.strictEqual(
      edited.recover(
        JSON.stringify({
          nodes: [
            {
              id: 'a',
              type: 'text',
              text: 'x'.repeat(400),
              x: 0,
              y: 0,
              width: 10,
              height: 10,
            },
          ],
        }),
      ),
      false,
    );
  });

  test('bounds redo history bytes alongside undo history bytes', () => {
    const edited = new EditedBoard(
      JSON.stringify({
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: '',
            x: 0,
            y: 0,
            width: 10,
            height: 10,
          },
        ],
      }),
      600,
    );
    for (let i = 1; i <= 6; i += 1) {
      assert.ok(
        edited.apply(
          {
            kind: 'text',
            id: 'a',
            text: `v${i}-${'x'.repeat(120)}`,
            session: i,
          },
          () => `id${i}`,
        ),
      );
    }
    let undos = 0;
    while (edited.undo()) {
      undos += 1;
    }
    assert.ok(undos >= 1 && undos < 6);
    let redos = 0;
    while (edited.redo()) {
      redos += 1;
    }
    assert.ok(redos >= 1 && redos <= undos);
  });

  test('notifies tooLarge when a CanvasTool edit hits the board cap and guards recovery and checkpoint saves', async () => {
    const first = 'a'.repeat(40_000_000);
    const second = 'a'.repeat(maxBoardBytes - 40_000_000 - 300);
    const { tool, page, notices } = canvas({
      [file]: JSON.stringify({
        nodes: [
          { ...node, id: 'n0', text: first },
          { ...node, id: 'n1', text: second },
        ],
      }),
    });
    await tool.show(page, tab);
    await tool.receive(page, {
      type: 'edit',
      tab: '7',
      edit: {
        kind: 'text',
        id: 'n1',
        text: 'b'.repeat(second.length + 1000),
        session: 1,
      },
    });
    assert.deepStrictEqual(notices.at(-1), {
      level: 'error',
      message: strings.canvas.tooLarge(file),
    });
    assert.strictEqual(board(page).board?.nodes.length, 2);

    const recovery = fakeRecovery();
    const oversized = new EditedBoard(
      JSON.stringify({
        nodes: [{ ...node, text: 'a'.repeat(500) }],
      }),
      1024 * 1024,
      1000,
    );
    oversized.apply(
      { kind: 'text', id: node.id, text: 'b'.repeat(500), session: 1 },
      () => 'x',
    );
    const held: HeldBoard = {
      file,
      board: oversized,
      made: false,
      stamp: undefined,
      outside: false,
    };
    const saveResult = await saveBoardCheckpoint(
      { saveFile: () => Promise.resolve() },
      held,
      100,
    );
    assert.strictEqual(saveResult.ok, false);
    assert.deepStrictEqual(saveResult.message, strings.canvas.tooLarge(file));

    const giant = new EditedBoard(
      JSON.stringify({
        nodes: [{ ...node, text: 'q'.repeat(maxBoardBytes + 10) }],
      }),
      1024 * 1024,
      maxBoardBytes * 2,
    );
    giant.apply({ kind: 'place', boxes: [{ ...node, x: 5 }] }, () => 'x');
    keepBoardCopy(recovery.recovery, '7', {
      file,
      board: giant,
      made: false,
      stamp: undefined,
      outside: false,
    });
    assert.strictEqual(recoveryKey('7') in recovery.copies(), false);
  });

  test('rejects Windows device paths across segments and refuses directories and device paths in fileBlocks and nodeFilesOf', async () => {
    assert.strictEqual(isDevicePath('\\\\.\\COM1', 'win32'), true);
    assert.strictEqual(isDevicePath('\\\\?\\C:\\file.txt', 'win32'), true);
    assert.strictEqual(isDevicePath('\\\\./PhysicalDrive0', 'win32'), true);
    assert.strictEqual(isDevicePath('\\\\?/C:/file.txt', 'win32'), true);
    assert.strictEqual(isDevicePath('//.\\pipe\\foo', 'win32'), true);
    assert.strictEqual(isDevicePath('//./nul', 'win32'), true);
    assert.strictEqual(isDevicePath('C:\\vault\\con\\note.md', 'win32'), true);
    assert.strictEqual(isDevicePath('C:\\vault\\aux .txt', 'win32'), true);
    assert.strictEqual(isDevicePath('C:\\vault\\lpt1:stream', 'win32'), true);
    assert.strictEqual(isDevicePath('C:\\vault\\console.md', 'win32'), false);
    assert.strictEqual(isDevicePath('/tmp/con/note.md', 'linux'), false);

    const subdir = path.join(folder, 'subdir');
    await assert.rejects(readingFile(subdir, async () => undefined));
    await assert.rejects(readWithinLimit(subdir, 1024));
    if (process.platform === 'win32') {
      await assert.rejects(readingFile('\\\\.\\NUL', async () => undefined));
      await assert.rejects(readWithinLimit('C:\\dir\\con.txt', 1024));
    }

    const valid = await readWithinLimit(path.join(folder, 'sample.txt'), 1024);
    assert.strictEqual(valid.bytes?.toString('utf8'), 'hello');

    if (process.platform === 'win32') {
      let readCalls = 0;
      let realPathCalls = 0;
      const files = await nodeFilesOf(
        path.join(folder, 'board.canvas'),
        {
          nodes: [
            {
              id: 'f1',
              type: 'file',
              file: 'con.txt',
              x: 0,
              y: 0,
              width: 100,
              height: 50,
            },
          ],
          edges: [],
        },
        {
          realPath: (target) => {
            if (target !== folder) {
              realPathCalls += 1;
            }
            return Promise.resolve(target);
          },
          isFolder: () => Promise.resolve(false),
          readHead: () => {
            readCalls += 1;
            return Promise.resolve(Buffer.from('should not read'));
          },
          codePage: () => Promise.resolve('utf-8'),
        },
      );
      assert.strictEqual(realPathCalls, 0);
      assert.strictEqual(readCalls, 0);
      assert.strictEqual(files['con.txt']?.text, undefined);
    }
  });

  test('normalizes multiline group and edge labels, restricts single-line search, and rejects negative node sizes while allowing zero', () => {
    const edited = new EditedBoard(
      JSON.stringify({
        nodes: [
          {
            id: 'g1',
            type: 'group',
            label: 'old',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
          },
          {
            id: 'n1',
            type: 'text',
            text: 'a',
            x: 0,
            y: 0,
            width: 10,
            height: 10,
          },
          {
            id: 'n2',
            type: 'text',
            text: 'b',
            x: 50,
            y: 0,
            width: 10,
            height: 10,
          },
        ],
        edges: [{ id: 'e1', fromNode: 'n1', toNode: 'n2', label: 'edge' }],
      }),
    );
    edited.apply(
      { kind: 'text', id: 'g1', text: 'line1\r\nline2\nline3', session: 1 },
      () => 'x',
    );
    edited.apply(
      { kind: 'text', id: 'e1', text: 'first\nsecond', session: 2 },
      () => 'y',
    );
    const read = edited.read();
    assert.strictEqual(read.kind, 'board');
    assert.strictEqual(
      read.board.nodes[0]?.type === 'group'
        ? read.board.nodes[0].label
        : undefined,
      'line1 line2 line3',
    );
    assert.strictEqual(read.board.edges[0]?.label, 'first second');

    const matches = foundOnBoard(
      {
        nodes: [
          {
            id: 'g1',
            type: 'group',
            label: 'visible\nhidden',
            x: 0,
            y: 0,
            width: 100,
            height: 100,
          },
        ],
        edges: [],
      },
      { query: 'hidden', options: plainSearch },
    );
    assert.strictEqual(matches.matches.length, 0);

    const parsed = boardOf(
      JSON.stringify({
        nodes: [
          {
            id: 'negW',
            type: 'text',
            text: 'a',
            x: 0,
            y: 0,
            width: -10,
            height: 20,
          },
          {
            id: 'negH',
            type: 'text',
            text: 'b',
            x: 0,
            y: 0,
            width: 10,
            height: -5,
          },
          {
            id: 'zero',
            type: 'text',
            text: 'c',
            x: 0,
            y: 0,
            width: 0,
            height: 0,
          },
        ],
      }),
    );
    assert.strictEqual(parsed.kind, 'board');
    assert.deepStrictEqual(
      parsed.board.nodes.map((each) => each.id),
      ['zero'],
    );
    assert.strictEqual(parsed.skipped, 2);
  });

  test('clamps placedBox geometry and skips comments, scripts, styles, svg, and self-closing title tags across chunks', async () => {
    const clamped = placedBox(
      { column: 500_000, row: -500_000, columns: 500_000, rows: 0 },
      { width: 10, height: 20 },
    );
    assert.deepStrictEqual(clamped, {
      x: farthestPlace,
      y: -farthestPlace,
      width: farthestPlace,
      height: 1,
    });

    assert.strictEqual(
      titleIn(
        '<!-- <title>comment</title> --><svg><title>icon</title></svg><script>const x = "<title>js</title>";</script><style>/*<title>css</title>*/</style><title/><title data-expr="a > b">Real Title</title>',
      ),
      'Real Title',
    );

    const chunked = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          new TextEncoder().encode(
            '<html><head><!-- <title>Ignored</title> -->',
          ),
        );
        controller.enqueue(
          new TextEncoder().encode(
            '<title>Chunked Actual</title></head></html>',
          ),
        );
        controller.close();
      },
    });
    const title = await readTitle('https://example.com/page', {
      fetchPage: () =>
        Promise.resolve(
          new Response(chunked, {
            status: 200,
            headers: { 'content-type': 'text/html; charset=utf-8' },
          }),
        ),
      lookup: () => Promise.resolve(['93.184.215.14']),
    });
    assert.strictEqual(title, 'Chunked Actual');
  });
});
